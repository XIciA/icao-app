import Storage from '@/platform/storage';
import { serializeTraining, trainingStorageKey, waitTrainingWrites } from './training-storage';
import { trainingTopics, type TrainingTopic } from './catalog';
import type { TrainingProgress } from './progress';
import { listeningItemsPerLevel } from './round-size';

export const levels = ['基础', '进阶', '挑战'] as const;
export const modes = ['顺序', '随机', '待巩固'] as const;
export type Mode = typeof modes[number];
export type Round = {
  ids: string[];
  index: number;
  mode: Mode;
  level?: number;
  group?: string;
  recall?: boolean;
  answered: Record<string, boolean>;
};

export function makeRound(topic: TrainingTopic, marks: TrainingProgress, mode: Mode, level = 0, group?: string): Round {
  const ids = topic.items.filter((item, i) => {
    if (group && !item.groups?.includes(group)) return false;
    if (mode === '待巩固') return marks[item.id]?.understood === false;
    return topic.kind === 'phrases' || Math.floor(i / listeningItemsPerLevel) === level;
  }).map(item => item.id);
  if (mode === '随机') {
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
  }
  return { ids, index: 0, level, mode, group, answered: {} };
}

// Keep the actual shuffled queue. Rebuilding it after each mark would skip weak items.
const keyFor = (owner: string) => trainingStorageKey(owner) + '.sessions';
type Sessions = Record<string, Round>;


function decode(raw: string | null): Sessions {
  const saved = raw ? JSON.parse(raw) : {};
  const result: Sessions = {};
  for (const topic of trainingTopics) {
    const s: Round | undefined = saved?.[topic.id];
    if (!s || !Array.isArray(s.ids) || !Number.isInteger(s.index) || !s.ids[s.index] ||
      !modes.includes(s.mode) || !levels[s.level ?? 0] || typeof s.answered !== 'object' || !s.answered ||
      new Set(s.ids).size !== s.ids.length || s.ids.some(id => !topic.items.some(i => i.id === id)) ||
      Object.entries(s.answered).some(([id, value]) => !s.ids.includes(id) || typeof value !== 'boolean')) continue;
    result[topic.id] = s;
  }
  return result;
}

export async function readSessions(owner: string) {
  await waitTrainingWrites(owner);
  return decode(await Storage.getItem(keyFor(owner)));
}

export async function saveSession(owner: string, topic: string, session?: Round) {
  await serializeTraining(owner,async () => {
    const current = decode(await Storage.getItem(keyFor(owner)));
    if (session) current[topic] = session;
    else delete current[topic];
    await Storage.setItem(keyFor(owner), JSON.stringify(current));
  });
}
