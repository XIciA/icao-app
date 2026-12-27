import type { ImageSource } from 'expo-image';

import { artworkSources } from '@/components/visual/artwork-sources';

import type {
  DiscoveryCoverFocal,
  DiscoveryImageSource,
  DiscoveryReaderLine,
  DiscoveryReadingBlock,
  DiscoveryReadingParagraph,
  DiscoveryReadingStructure,
  DiscoverySpeakerRole,
  DiscoveryWordToken,
} from './types';

// Matches English words, contractions (I'm / aircraft’s), hyphenated terms (anti-ice), and runway/callsign codes (36R, A320ceo, UAL805).
const WORD_TOKEN_RE = /([A-Za-z][A-Za-z0-9]*(?:['\u2019-][A-Za-z0-9]+)*|\d+[A-Za-z][A-Za-z0-9]*)/g;

export function normalizeLookupWord(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '')
    .replace(/\u2019/g, "'")
    .toLowerCase();
}

export function tokenizeEnglishText(text: string): DiscoveryWordToken[] {
  if (!text) return [];
  const src = String(text);
  const tokens: DiscoveryWordToken[] = [];
  let lastIdx = 0;
  let wordIndex = 0;
  WORD_TOKEN_RE.lastIndex = 0;
  let match = WORD_TOKEN_RE.exec(src);

  while (match !== null) {
    if (match.index > lastIdx) {
      tokens.push({ kind: 'text', text: src.slice(lastIdx, match.index) });
    }
    const token = match[1];
    tokens.push({
      kind: 'word',
      text: token,
      wordIndex: wordIndex++,
      normalized: normalizeLookupWord(token) || token.toLowerCase(),
    });
    lastIdx = WORD_TOKEN_RE.lastIndex;
    match = WORD_TOKEN_RE.exec(src);
  }

  if (lastIdx < src.length) {
    tokens.push({ kind: 'text', text: src.slice(lastIdx) });
  }
  return tokens;
}

export function isMajorHeadingText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const letters = trimmed.replace(/[^A-Za-z]/g, '');
  if (letters.length >= 4 && letters === letters.toUpperCase()) return true;
  if (trimmed.includes(' \u00b7 ')) return true;
  return false;
}

export function buildDiscoveryReadingBlocks(
  lines: readonly DiscoveryReaderLine[],
): DiscoveryReadingStructure {
  const blocks: DiscoveryReadingBlock[] = [];
  const paragraphs: DiscoveryReadingParagraph[] = [];
  const lineToParagraphIndex = new Array<number>(lines.length);
  let currentPara: DiscoveryReadingParagraph | null = null;
  let paraCounter = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const heading = line.heading?.trim() || '';
    const hasImage = Boolean(line.image);
    const hasBreak = Boolean(heading || hasImage);
    const groupId =
      line.group !== undefined && line.group !== null && String(line.group).trim() !== ''
        ? String(line.group)
        : `__solo_${i}`;

    if (currentPara && (hasBreak || currentPara.groupId !== groupId)) {
      blocks.push(currentPara);
      paragraphs.push(currentPara);
      currentPara = null;
    }

    if (heading) {
      blocks.push({
        type: 'heading',
        text: heading,
        major: isMajorHeadingText(heading),
        key: `heading-${i}`,
      });
    }

    if (hasImage) {
      blocks.push({
        type: 'figure',
        source: line.image,
        caption: line.caption?.trim() || undefined,
        alt: line.caption?.trim() || heading || undefined,
        aspectRatio: line.imageAspectRatio,
        key: `figure-${i}`,
      });
    }

    const safeStart = Number.isFinite(line.start) && line.start >= 0 ? line.start : 0;
    const safeEnd = Number.isFinite(line.end) && line.end > safeStart ? line.end : safeStart + 4;

    if (!currentPara) {
      currentPara = {
        type: 'paragraph',
        paragraphIndex: paraCounter++,
        groupId,
        lines: [],
        start: safeStart,
        end: safeEnd,
        startLineIndex: i,
        endLineIndex: i,
        hasTranslation: false,
      };
    }

    currentPara.lines.push({ ...line, start: safeStart, end: safeEnd, lineIndex: i });
    currentPara.end = Math.max(currentPara.end, safeEnd);
    currentPara.endLineIndex = i;
    if (line.zh && line.zh.trim().length > 0) {
      currentPara.hasTranslation = true;
    }
    lineToParagraphIndex[i] = currentPara.paragraphIndex;
  }

  if (currentPara) {
    blocks.push(currentPara);
    paragraphs.push(currentPara);
  }

  return { blocks, paragraphs, lineToParagraphIndex };
}

export function inferSpeakerRole(who?: string, explicit?: DiscoverySpeakerRole): DiscoverySpeakerRole {
  if (explicit) return explicit;
  const label = (who ?? '').trim();
  if (!label) return 'other';
  if (label === '管制员' || /atc|tower|approach|departure|ground|center|control/i.test(label)) {
    return 'atc';
  }
  if (label === '机组' || /crew|pilot|captain|flight/i.test(label)) {
    return 'crew';
  }
  return 'other';
}

export function formatReaderTime(sec: number): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function formatPlaybackRate(rate: number): string {
  const safe = Number.isFinite(rate) && rate > 0 ? rate : 1;
  let str = safe.toFixed(2).replace(/0$/, '');
  if (!str.includes('.')) str += '.0';
  return `${str}\u00d7`;
}

export function estimateLinesDuration(lines: readonly DiscoveryReaderLine[]): number {
  let maxEnd = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const end = lines[i]?.end;
    if (typeof end === 'number' && Number.isFinite(end) && end > maxEnd) {
      maxEnd = end;
    }
  }
  return maxEnd;
}

/**
 * V4 iron rule for ATC real vs simulated recording classification:
 * NEVER hardcode `key === 'atc'` alone without respecting explicit `isReal`.
 */
export function isRealListenRecording(item?: { key?: string; isReal?: boolean | null } | null): boolean {
  return Boolean(item && (item.isReal === true || (item.isReal !== false && item.key === 'atc')));
}

/**
 * Formats ATC Listening single-line metadata: `地点/情境 · 原声/模拟 · m:ss`.
 * HARD RULE (`ATC 不标来源`): strictly never accepts or prints publisher/source attribution.
 */
export function formatListenMeta(item: {
  key?: string;
  scene?: string;
  subtitle?: string;
  isReal?: boolean | null;
  durationSec?: number;
}): string {
  const isReal = isRealListenRecording(item);
  const rawScene = item.scene?.trim() || item.subtitle?.trim() || (isReal ? '真实录音' : '模拟通话');
  const scene = rawScene.split(' · ')[0]?.trim();
  const parts: string[] = [];
  if (scene) parts.push(scene);
  parts.push(isReal ? '原声' : '模拟');
  if (typeof item.durationSec === 'number' && Number.isFinite(item.durationSec) && item.durationSec > 0) {
    parts.push(formatReaderTime(item.durationSec));
  }
  return parts.join(' · ');
}

/** Formats Aviation Reading single-line metadata (`来源 · 朗读 m:ss`), preserving publication attribution. */
export function formatReadMeta(item: {
  source?: string;
  publisher?: string;
  durationSec?: number;
}): string {
  const pub = (item.source?.trim() || item.publisher?.trim() || '').split(' · ')[0]?.trim();
  const parts: string[] = [];
  if (pub) parts.push(pub);
  if (typeof item.durationSec === 'number' && Number.isFinite(item.durationSec) && item.durationSec > 0) {
    parts.push(`朗读 ${formatReaderTime(item.durationSec)}`);
  }
  return parts.join(' · ') || '航空精读';
}

export function formatVideoMeta(item: {
  number?: number | string;
  subtitle?: string;
  durationSec?: number;
  includeDuration?: boolean;
}): string {
  const parts: string[] = [];
  if (item.number !== undefined && item.number !== null && String(item.number).trim() !== '') {
    parts.push(`第 ${String(item.number).trim()} 句`);
  }
  if (item.subtitle?.trim()) {
    parts.push(item.subtitle.trim());
  }
  if (!parts.length) {
    parts.push(item.includeDuration ? '场景演绎' : '900 句场景演绎');
  }
  if (
    item.includeDuration &&
    typeof item.durationSec === 'number' &&
    Number.isFinite(item.durationSec) &&
    item.durationSec > 0
  ) {
    parts.push(formatReaderTime(item.durationSec));
  }
  return parts.join(' · ');
}

export function formatArticleMeta(minutes: number): string {
  const safe = Number.isFinite(minutes) ? Math.max(1, Math.round(minutes)) : 1;
  return `约 ${safe} 分钟阅读`;
}

export function formatOpiDate(date: string): string {
  const raw = (date || '').trim();
  if (!raw) return '近期更新';
  return raw.replace(/^(\d{4})-0?(\d+)-0?(\d+)$/, '$1年$2月$3日');
}

export function formatOpiCentersSummary(centers: readonly string[]): string {
  const list = centers.map((c) => c.trim()).filter(Boolean);
  if (!list.length) return '多考点汇总';
  if (list.length === 1) return list[0];
  if (list.length === 2) {
    return `${list[0].replace(/考点$/, '')}、${list[1].replace(/考点$/, '')}考点`;
  }
  return `${list[0].replace(/考点$/, '')}等 ${list.length} 个考点`;
}

/** Reads `cardSummary` first, falling back to `summary`; returns `undefined` if both are blank. */
export function resolveCardSummary(
  cardSummary?: string | null,
  summary?: string | null,
): string | undefined {
  const primary = cardSummary?.trim();
  if (primary) return primary;
  const fallback = summary?.trim();
  if (fallback) return fallback;
  return undefined;
}

export function isHudsonCover(cover: DiscoveryImageSource, focal?: DiscoveryCoverFocal): boolean {
  if (focal === 'hudson') return true;
  if (typeof cover === 'string') return /hudson/i.test(cover);
  if (cover && typeof cover === 'object' && 'uri' in cover && typeof cover.uri === 'string') {
    return /hudson/i.test(cover.uri);
  }
  return false;
}

export function resolveImageSource(
  source: DiscoveryImageSource,
): ImageSource | number | undefined {
  if (source === null || source === undefined) return undefined;
  if (typeof source === 'number') return source;
  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (!trimmed) return undefined;
    const bundled = artworkSources[trimmed];
    if (bundled) return bundled;
    return { uri: trimmed };
  }
  if (typeof source === 'object' && 'uri' in source && typeof source.uri === 'string') {
    return source.uri.trim() ? source : undefined;
  }
  return source;
}
