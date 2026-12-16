/** Marks, resumable rounds, and phrase position share a single account-scoped queue.
 * Clearing an account also cancels continuations of saves that were already in flight. */
const writes = new Map<string, Promise<unknown>>();
const epochs = new Map<string, number>();
const resets = new Set<(owner:string)=>void>();

export const trainingStorageKey = (owner:string) => 'icao.training.v1.' + encodeURIComponent(owner);
export const trainingResetEpoch = (owner:string) => epochs.get(owner) ?? 0;

export function subscribeTrainingReset(listener:(owner:string)=>void) {
  resets.add(listener);
  return () => { resets.delete(listener); };
}

export async function waitTrainingWrites(owner:string) {
  await writes.get(owner)?.catch(() => undefined);
}

export async function serializeTraining<T>(owner:string, fn:()=>Promise<T>, clear = false):Promise<T> {
  const epoch = trainingResetEpoch(owner) + Number(clear);
  if (clear) epochs.set(owner, epoch);
  const check = () => {
    if (!clear && epoch !== trainingResetEpoch(owner)) throw new Error('training_reset');
  };
  const operation = waitTrainingWrites(owner).then(async () => {
    check();
    const result = await fn();
    check();
    return result;
  });
  writes.set(owner, operation);
  try {
    const result = await operation;
    check();
    if (clear) resets.forEach(listener => listener(owner));
    return result;
  } finally {
    if (writes.get(owner) === operation) writes.delete(owner);
  }
}
