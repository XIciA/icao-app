import Storage from '@/platform/storage';
import { trainingItemIds } from './catalog';

type TrainingMark = { understood: boolean; updatedAt: string };
export type TrainingProgress = Record<string, TrainingMark>;
const keyFor = (accountId: string) => `icao.training.v1.${encodeURIComponent(accountId)}`;
const writes = new Map<string, Promise<unknown>>();

function parseProgress(raw: string | null): TrainingProgress {
  if (!raw) return {};
  const parsed = JSON.parse(raw) as { schemaVersion?: number; marks?: TrainingProgress };
  if (parsed.schemaVersion !== 1 || !parsed.marks || typeof parsed.marks !== 'object' || Array.isArray(parsed.marks)) throw new Error('invalid_training_progress');
  return Object.fromEntries(Object.entries(parsed.marks).filter(([id, mark]) => trainingItemIds.has(id)
    && mark && typeof mark.understood === 'boolean' && Number.isFinite(Date.parse(mark.updatedAt))));
}

export async function readTrainingProgress(accountId: string): Promise<TrainingProgress> {
  await writes.get(accountId)?.catch(() => undefined);
  return parseProgress(await Storage.getItem(keyFor(accountId)));
}

export async function saveTrainingMark(accountId: string, itemId: string, understood: boolean) {
  if (!trainingItemIds.has(itemId)) throw new Error('unknown_training_item');
  // Each account has its own queue and key; an in-flight write cannot leak into the next account.
  const operation = (writes.get(accountId) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    const raw = await Storage.getItem(keyFor(accountId));
    const marks = parseProgress(raw);
    const next = { ...marks, [itemId]: { understood, updatedAt: new Date().toISOString() } };
    await Storage.setItem(keyFor(accountId), JSON.stringify({ schemaVersion: 1, marks: next }));
    return next;
  });
  writes.set(accountId, operation);
  try { return await operation; }
  finally { if (writes.get(accountId) === operation) writes.delete(accountId); }
}

export async function clearTrainingProgress(accountId: string) {
  await writes.get(accountId)?.catch(() => undefined);
  await Storage.removeItem(keyFor(accountId));
  await Storage.removeItem(positionKey(accountId));
}

export type PhrasePosition = { id: string; revealed: boolean; expanded: boolean; listening: boolean };
const positionKey = (owner: string) => `${keyFor(owner)}.phrase-position`;
export async function readPhrasePosition(owner: string): Promise<PhrasePosition | undefined> {
  const raw = await Storage.getItem(positionKey(owner));
  if (!raw) return undefined;
  const value = JSON.parse(raw) as PhrasePosition;
  if (!trainingItemIds.has(value.id) || ![value.revealed, value.expanded, value.listening].every(x => typeof x === 'boolean')) return undefined;
  return value;
}
export async function savePhrasePosition(owner: string, position: PhrasePosition) {
  if (!trainingItemIds.has(position.id)) throw new Error('unknown_training_item');
  await Storage.setItem(positionKey(owner), JSON.stringify(position));
}
