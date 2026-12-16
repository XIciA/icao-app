import Storage from '@/platform/storage';
import { trainingItemIds } from './catalog';
import { serializeTraining, trainingStorageKey as keyFor, waitTrainingWrites } from './training-storage';

import type { TeachingTrainingMarks } from '@icao/contracts/learning-collaboration';

export type TrainingProgress = TeachingTrainingMarks;
function parseProgress(raw: string | null): TrainingProgress {
  if (!raw) return {};
  const parsed = JSON.parse(raw) as { schemaVersion?: number; marks?: TrainingProgress };
  if (parsed.schemaVersion !== 1 || !parsed.marks || typeof parsed.marks !== 'object' || Array.isArray(parsed.marks)) throw new Error('invalid_training_progress');
  return Object.fromEntries(Object.entries(parsed.marks).filter(([id, mark]) => trainingItemIds.has(id)
    && mark && typeof mark.understood === 'boolean' && Number.isFinite(Date.parse(mark.updatedAt))));
}

export async function readTrainingProgress(accountId: string): Promise<TrainingProgress> {
  await waitTrainingWrites(accountId);
  return parseProgress(await Storage.getItem(keyFor(accountId)));
}

const changes = new Set<(owner: string) => void>();
export function subscribeTrainingUpdates(handler: (owner: string) => void) {
  changes.add(handler);
  return () => { changes.delete(handler); };
}

export async function pendingTrainingSync(owner:string) {
  await waitTrainingWrites(owner);
  const raw=await Storage.getItem(keyFor(owner));
  return Boolean(raw && JSON.parse(raw).pending !== false);
}

export async function saveTrainingMark(accountId: string, itemId: string, understood: boolean) {
  if (!trainingItemIds.has(itemId)) throw new Error('unknown_training_item');
  const next = await serializeTraining(accountId, async () => {
    const marks = parseProgress(await Storage.getItem(keyFor(accountId)));
    const previous = Date.parse(marks[itemId]?.updatedAt ?? '') || 0;
    marks[itemId] = { understood, updatedAt: new Date(Math.max(Date.now(), previous+1)).toISOString() };
    await Storage.setItem(keyFor(accountId), JSON.stringify({ schemaVersion: 1, marks, pending:true }));
    return marks;
  });
  changes.forEach(handler => handler(accountId));
  return next;
}

export function mergeTrainingProgress(owner:string, server:TrainingProgress, check:()=>void) {
  return serializeTraining(owner, async ()=>{
    const key=keyFor(owner);
    const raw=await Storage.getItem(key);
    const marks=parseProgress(raw);
    let pending=false;
    for(const [id,mark] of Object.entries(marks)){
      if (!server[id] || Date.parse(server[id].updatedAt)<Date.parse(mark.updatedAt)) pending=true;
    }
    for(const [id,mark] of Object.entries(server)){
      if (trainingItemIds.has(id) && (!marks[id] || Date.parse(mark.updatedAt)>=Date.parse(marks[id].updatedAt))) marks[id]=mark;
    }
    check();
    const serialized=JSON.stringify({schemaVersion:1, marks, pending});
    if(serialized!==raw && (raw || Object.keys(marks).length)) await Storage.setItem(key,serialized);
    return marks;
  });
}

export async function clearTrainingProgress(accountId: string) {
  await serializeTraining(accountId, async ()=>{
    await Storage.removeItem(keyFor(accountId));
    await Storage.removeItem(positionKey(accountId));
    await Storage.removeItem(keyFor(accountId)+'.sessions');
  },true);
}

export type PhrasePosition = { id: string; revealed: boolean; expanded: boolean; listening: boolean };
const positionKey = (owner: string) => `${keyFor(owner)}.phrase-position`;
export async function readPhrasePosition(owner: string): Promise<PhrasePosition | undefined> {
  await waitTrainingWrites(owner);
  const raw = await Storage.getItem(positionKey(owner));
  if (!raw) return undefined;
  const value = JSON.parse(raw) as PhrasePosition;
  if (!trainingItemIds.has(value.id) || ![value.revealed, value.expanded, value.listening].every(x => typeof x === 'boolean')) return undefined;
  return value;
}
export async function savePhrasePosition(owner: string, position: PhrasePosition) {
  if (!trainingItemIds.has(position.id)) throw new Error('unknown_training_item');
  await serializeTraining(owner,()=>Storage.setItem(positionKey(owner), JSON.stringify(position)));
}
