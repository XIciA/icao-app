import { useSyncExternalStore } from 'react';
import { playbackSpeeds } from '@/platform/audio/playback-speeds';
import Storage from '@/platform/storage';

const key = 'icao.study.speed.v1';
const listeners = new Set<() => void>();
const defaultIndex = playbackSpeeds.indexOf(1);
let current = defaultIndex;
let initialized = false;
let writes = Promise.resolve();

function publish(index: number) {
  if (current === index) return;
  current = index;
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!initialized) {
    initialized = true;
    void Storage.getItem(key).then(value => {
      const index = playbackSpeeds.indexOf(Number(value));
      // A local choice always wins over a late read, even if it was 1×.
      if (index >= 0 && !hasChosen) publish(index);
    }).catch(() => undefined);
  }
  return () => { listeners.delete(listener); };
}

let hasChosen = false;
function choose(index: number) {
  if (playbackSpeeds[index] === undefined) return;
  hasChosen = true;
  publish(index);
  writes = writes.then(async () => {
    await Storage.setItem(key, String(playbackSpeeds[index]));
  }).catch(() => undefined);
}

export function useStudySpeed() {
  const index = useSyncExternalStore(subscribe, () => current, () => defaultIndex);
  return [index, choose] as const;
}
