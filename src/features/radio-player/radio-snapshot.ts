import { playbackSpeeds } from '@/platform/audio/playback-speeds';
import { clampRadioInterval } from './radio-interval';
import { emptyRadioQueueFilter, type RadioQueueFilter } from './queue-filter';
import type { ShuffleState } from './queue';
import type { RadioBankId, RadioPlaybackMode, RadioSubtitleMode } from './types';

type Point = { trackId: string; position: number };
export type RadioBookmarks = Partial<Record<RadioBankId, Point>>;
export type RadioSnapshot = {
  schemaVersion: 3;
  userId?: string;
  bankId: RadioBankId;
  trackId: string;
  categoryId?: string;
  topicId?: string;
  position: number;
  mode: RadioPlaybackMode;
  subtitleMode: RadioSubtitleMode;
  rate: number;
  intervalSeconds: number;
  bankTrackIds: Partial<Record<RadioBankId, string>>;
  /** Local transport cursors only. No question progress or media content. */
  bookmarks?: RadioBookmarks;
  unavailable?: RadioBookmarks;
  playing: boolean;
  completed?: boolean;
  filter: RadioQueueFilter;
  shuffle: ShuffleState;
};

export function migrateRadioIntervalSeconds(snapshot: unknown) {
  if (!snapshot || typeof snapshot !== 'object' || !('intervalSeconds' in snapshot)) return 0;
  const value = snapshot.intervalSeconds;
  return typeof value === 'number' ? clampRadioInterval(value) : 0;
}

function parseBookmarks(value: unknown): RadioBookmarks | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const result: RadioBookmarks = {};
  for (const [bankId, entry] of Object.entries(value)) {
    if (!/^(?:listening|sentences900|radiotelephony|opi|storytelling|series-[a-z0-9-]{1,64})$/.test(bankId)) continue;
    if (typeof entry?.trackId !== 'string' || !Number.isFinite(entry.position) || entry.position < 0) continue;
    result[bankId as RadioBankId] = { trackId: entry.trackId, position: entry.position };
  }
  return result;
}

/** Upgrade in place; unknown/corrupt data is never interpreted as a play intent. */
export function parseRadioSnapshot(raw: string, userId?: string): RadioSnapshot | undefined {
  let value;
  try { value = JSON.parse(raw); } catch { return; }
  if (!value || ![1, 2, 3].includes(value.schemaVersion)
    || typeof value.bankId !== 'string' || typeof value.trackId !== 'string'
    || (value.userId && value.userId !== userId)) return;
  const strings = (list: unknown): string[] => Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string').slice(-1000) : [];
  const history = strings(value.shuffle?.history);
  const cursor = value.shuffle?.cursor;
  const shuffle = Number.isInteger(cursor) && cursor >= 0 && cursor < history.length && history[cursor] === value.trackId
    ? { history, cursor } : { history: [value.trackId], cursor: 0 };
  const filter = value.filter;
  return {
    schemaVersion: 3, userId, bankId: value.bankId, trackId: value.trackId,
    categoryId: typeof value.categoryId === 'string' ? value.categoryId : undefined,
    topicId: typeof value.topicId === 'string' ? value.topicId : undefined,
    position: Number.isFinite(value.position) ? Math.max(0, value.position) : 0,
    mode: ['order', 'repeatOne', 'shuffle'].includes(value.mode) ? value.mode : 'order',
    subtitleMode: ['english', 'bilingual', 'off'].includes(value.subtitleMode) ? value.subtitleMode : 'off',
    rate: playbackSpeeds.includes(value.rate) ? value.rate : 1,
    intervalSeconds: migrateRadioIntervalSeconds(value),
    bankTrackIds: value.bankTrackIds && typeof value.bankTrackIds === 'object'
      ? Object.fromEntries(Object.entries(value.bankTrackIds).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : {},
    bookmarks: parseBookmarks(value.bookmarks), unavailable: parseBookmarks(value.unavailable),
    playing: value.playing === true, completed: value.completed === true,
    filter: filter ? { tags: filter.tags === true, tagIds: strings(filter.tagIds), highlights: filter.highlights === true,
      highlightIds: strings(filter.highlightIds), notes: filter.notes === true } : emptyRadioQueueFilter,
    shuffle,
  };
}
