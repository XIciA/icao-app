import { useCallback, useEffect, useState } from 'react';

import Storage from '@/platform/storage';

export const VOCABULARY_SPEECH_SETTINGS_KEY = 'icao.vocabulary.v1.speech-settings';

export type VocabularySpeechSettings = {
  auto: boolean;
  enter: boolean;
  repeat: boolean;
  example: boolean;
};

export type VocabularySpeechSettingKey = keyof VocabularySpeechSettings;

export type VocabularySpeechTrigger = 'enter' | 'reveal' | 'manual-word' | 'manual-example';

export type VocabularySpeechPlan = {
  word?: string;
  example?: string;
};

export const DEFAULT_VOCABULARY_SPEECH_SETTINGS: Readonly<VocabularySpeechSettings> = Object.freeze({
  auto: true,
  enter: true,
  repeat: true,
  example: true,
});

export function normalizeVocabularySpeechSettings(value: unknown): VocabularySpeechSettings {
  if (!value || typeof value !== 'object') {
    return { ...DEFAULT_VOCABULARY_SPEECH_SETTINGS };
  }
  const candidate = value as Partial<Record<VocabularySpeechSettingKey, unknown>>;
  const enter = typeof candidate.enter === 'boolean' ? candidate.enter : true;
  const repeat = typeof candidate.repeat === 'boolean' ? candidate.repeat : true;
  const example = typeof candidate.example === 'boolean' ? candidate.example : true;
  const rawAuto = typeof candidate.auto === 'boolean' ? candidate.auto : true;
  const auto = !enter && !repeat && !example ? false : rawAuto;
  return { auto, enter, repeat, example };
}

export function applyVocabularySpeechSetting(
  current: VocabularySpeechSettings,
  key: VocabularySpeechSettingKey,
  value: boolean,
): VocabularySpeechSettings {
  const nextBool = Boolean(value);
  if (key === 'auto') {
    if (!nextBool) {
      return { ...current, auto: false };
    }
    if (!current.enter && !current.repeat && !current.example) {
      return { ...DEFAULT_VOCABULARY_SPEECH_SETTINGS };
    }
    return { ...current, auto: true };
  }

  if (!current.auto) {
    return { ...current };
  }

  const next: VocabularySpeechSettings = { ...current, [key]: nextBool };
  if (!next.enter && !next.repeat && !next.example) {
    next.auto = false;
  }
  return next;
}

export function resolveVocabularySpeechPlan(
  settings: VocabularySpeechSettings,
  trigger: VocabularySpeechTrigger,
  wordText?: string,
  exampleText?: string,
): VocabularySpeechPlan {
  const word = wordText?.trim() || undefined;
  const example = exampleText?.trim() || undefined;

  if (trigger === 'manual-word') {
    return word ? { word } : {};
  }
  if (trigger === 'manual-example') {
    return example ? { example } : {};
  }
  if (!settings.auto) {
    return {};
  }
  if (trigger === 'enter') {
    return settings.enter && word ? { word } : {};
  }

  const playWord = settings.repeat ? word : undefined;
  const playExample = settings.example ? example : undefined;
  return {
    ...(playWord ? { word: playWord } : {}),
    ...(playExample ? { example: playExample } : {}),
  };
}

let cached: VocabularySpeechSettings = { ...DEFAULT_VOCABULARY_SPEECH_SETTINGS };
let hydrated = false;
let mutationVersion = 0;
let readPromise: Promise<VocabularySpeechSettings> | undefined;
let writeQueue: Promise<void> = Promise.resolve();
const listeners = new Set<(settings: VocabularySpeechSettings) => void>();

function notify(next: VocabularySpeechSettings) {
  const snapshot = { ...next };
  listeners.forEach((listener) => listener(snapshot));
}

export function getCachedVocabularySpeechSettings(): VocabularySpeechSettings {
  return { ...cached };
}

export function isVocabularySpeechSettingsHydrated(): boolean {
  return hydrated;
}

export function subscribeVocabularySpeechSettings(
  listener: (settings: VocabularySpeechSettings) => void,
) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function readVocabularySpeechSettings(): Promise<VocabularySpeechSettings> {
  if (hydrated) return { ...cached };
  if (readPromise) return readPromise;
  const versionAtStart = mutationVersion;
  const pending = Storage.getItem(VOCABULARY_SPEECH_SETTINGS_KEY)
    .then((raw) => {
      let parsed: VocabularySpeechSettings = { ...DEFAULT_VOCABULARY_SPEECH_SETTINGS };
      if (raw) {
        try {
          parsed = normalizeVocabularySpeechSettings(JSON.parse(raw));
        } catch {
          parsed = { ...DEFAULT_VOCABULARY_SPEECH_SETTINGS };
        }
      }
      if (mutationVersion === versionAtStart) {
        cached = parsed;
        hydrated = true;
        notify(cached);
      } else {
        hydrated = true;
      }
      return { ...cached };
    })
    .catch(() => {
      hydrated = true;
      return { ...cached };
    })
    .finally(() => {
      if (readPromise === pending) readPromise = undefined;
    });
  readPromise = pending;
  return pending;
}

export async function setVocabularySpeechSetting(
  key: VocabularySpeechSettingKey,
  value: boolean,
): Promise<VocabularySpeechSettings> {
  const next = applyVocabularySpeechSetting(cached, key, value);
  cached = next;
  hydrated = true;
  mutationVersion += 1;
  notify(cached);

  const payload = JSON.stringify(next);
  const queued = writeQueue
    .catch(() => undefined)
    .then(() => Storage.setItem(VOCABULARY_SPEECH_SETTINGS_KEY, payload))
    .catch(() => undefined);
  writeQueue = queued;
  await queued;
  return { ...cached };
}

export function useVocabularySpeechSettings() {
  const [settings, setSettings] = useState<VocabularySpeechSettings>(
    getCachedVocabularySpeechSettings,
  );
  const [ready, setReady] = useState<boolean>(isVocabularySpeechSettingsHydrated);

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeVocabularySpeechSettings((next) => {
      if (!active) return;
      setSettings(next);
      setReady(true);
    });
    if (isVocabularySpeechSettingsHydrated()) {
      setSettings(getCachedVocabularySpeechSettings());
      setReady(true);
    } else {
      void readVocabularySpeechSettings().then((loaded) => {
        if (!active) return;
        setSettings(loaded);
        setReady(true);
      });
    }
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const setSetting = useCallback(
    (key: VocabularySpeechSettingKey, value: boolean) => setVocabularySpeechSetting(key, value),
    [],
  );

  return { settings, ready, setSetting };
}

export function resetVocabularySpeechSettingsForTests() {
  cached = { ...DEFAULT_VOCABULARY_SPEECH_SETTINGS };
  hydrated = false;
  mutationVersion += 1;
  readPromise = undefined;
  writeQueue = Promise.resolve();
  listeners.clear();
}
