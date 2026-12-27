import Storage from '@/platform/storage';

export const RADIO_PLAYER_STORAGE_KEY = 'icao.radio-player.v1';

let activeSession = false;
let resetRuntime: (() => Promise<void>) | undefined;
let lifecycleEpoch = 0;
let lifecycleQueue = Promise.resolve();
let persistedSnapshot: { epoch: number; value: string } | undefined;
let inFlightSnapshot: { epoch: number; value: string; promise: Promise<void> } | undefined;
let writeCounter = 0;
let persistedWriteCounter = 0;

export async function activateRadioPlayerSession() {
  const activationEpoch = lifecycleEpoch += 1;
  persistedSnapshot = undefined;
  inFlightSnapshot = undefined;
  try {
    await lifecycleQueue;
  } catch {
    return false;
  }
  if (activationEpoch !== lifecycleEpoch) return false;
  activeSession = true;
  return true;
}

export function registerRadioPlayerRuntimeReset(handler: () => Promise<void>) {
  resetRuntime = handler;
  return () => {
    if (resetRuntime === handler) resetRuntime = undefined;
  };
}

export function readRadioPlayerSnapshot() {
  if (!activeSession) return Promise.resolve(null);
  return Storage.getItem(RADIO_PLAYER_STORAGE_KEY);
}

export function saveRadioPlayerSnapshot(snapshot: string) {
  if (!activeSession) return Promise.resolve();
  const sessionEpoch = lifecycleEpoch;
  if (persistedSnapshot?.epoch === sessionEpoch && persistedSnapshot.value === snapshot) {
    return Promise.resolve();
  }
  if (inFlightSnapshot?.epoch === sessionEpoch && inFlightSnapshot.value === snapshot) {
    return inFlightSnapshot.promise;
  }
  const writeId = ++writeCounter;
  const promise = Storage.setItem(RADIO_PLAYER_STORAGE_KEY, snapshot).then(() => {
    if (sessionEpoch === lifecycleEpoch && activeSession && writeId >= persistedWriteCounter) {
      persistedWriteCounter = writeId;
      persistedSnapshot = { epoch: sessionEpoch, value: snapshot };
    }
  }).finally(() => {
    if (inFlightSnapshot?.promise === promise) inFlightSnapshot = undefined;
  });
  inFlightSnapshot = { epoch: sessionEpoch, value: snapshot, promise };
  return promise;
}

export function clearRadioPlayerAccountData() {
  lifecycleEpoch += 1;
  activeSession = false;
  persistedSnapshot = undefined;
  inFlightSnapshot = undefined;
  const operation = lifecycleQueue.catch(() => undefined).then(async () => {
    await resetRuntime?.();
    await Storage.removeItem(RADIO_PLAYER_STORAGE_KEY);
  });
  lifecycleQueue = operation;
  return operation;
}
