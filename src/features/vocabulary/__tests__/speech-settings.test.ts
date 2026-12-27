import Storage from '@/platform/storage';

import { VOCABULARY_STORAGE_KEY } from '../persistence';
import {
  applyVocabularySpeechSetting,
  DEFAULT_VOCABULARY_SPEECH_SETTINGS,
  getCachedVocabularySpeechSettings,
  normalizeVocabularySpeechSettings,
  readVocabularySpeechSettings,
  resetVocabularySpeechSettingsForTests,
  resolveVocabularySpeechPlan,
  setVocabularySpeechSetting,
  VOCABULARY_SPEECH_SETTINGS_KEY,
  type VocabularySpeechSettings,
} from '../speech-settings';

describe('vocabulary speech settings persistence & state machine', () => {
  beforeEach(async () => {
    resetVocabularySpeechSettingsForTests();
    await Storage.clear();
  });

  it('defaults to all switches enabled and persists under an independent storage key without touching learning progress', async () => {
    const sentinel = JSON.stringify({ schemaVersion: 1, words: { 'icao4-1': { status: 'known', favorite: true, updatedAt: '2026-12-27T00:00:00.000Z' } }, updatedAt: '2026-12-27T00:00:00.000Z' });
    await Storage.setItem(VOCABULARY_STORAGE_KEY, sentinel);

    const initial = await readVocabularySpeechSettings();
    expect(initial).toEqual(DEFAULT_VOCABULARY_SPEECH_SETTINGS);

    const updated = await setVocabularySpeechSetting('repeat', false);
    expect(updated).toEqual({ auto: true, enter: true, repeat: false, example: true });

    const persistedRaw = await Storage.getItem(VOCABULARY_SPEECH_SETTINGS_KEY);
    expect(persistedRaw).toBeTruthy();
    expect(JSON.parse(persistedRaw!)).toEqual({ auto: true, enter: true, repeat: false, example: true });

    // Existing vocabulary progress storage is completely untouched.
    expect(await Storage.getItem(VOCABULARY_STORAGE_KEY)).toBe(sentinel);

    // Cold reload restores the shared cross-book preference.
    resetVocabularySpeechSettingsForTests();
    const reloaded = await readVocabularySpeechSettings();
    expect(reloaded).toEqual({ auto: true, enter: true, repeat: false, example: true });
  });

  it('recovers safely from corrupted or partial storage values', async () => {
    await Storage.setItem(VOCABULARY_SPEECH_SETTINGS_KEY, '{bad-json');
    expect(await readVocabularySpeechSettings()).toEqual(DEFAULT_VOCABULARY_SPEECH_SETTINGS);

    expect(normalizeVocabularySpeechSettings({ auto: true, enter: false, repeat: false, example: false }))
      .toEqual({ auto: false, enter: false, repeat: false, example: false });
    expect(normalizeVocabularySpeechSettings({ repeat: false }))
      .toEqual({ auto: true, enter: true, repeat: false, example: true });
    expect(normalizeVocabularySpeechSettings(null)).toEqual(DEFAULT_VOCABULARY_SPEECH_SETTINGS);
  });

  it('automatically turns master auto OFF when the last enabled sub-item is turned OFF', async () => {
    await readVocabularySpeechSettings();
    expect(await setVocabularySpeechSetting('enter', false)).toEqual({
      auto: true,
      enter: false,
      repeat: true,
      example: true,
    });
    expect(await setVocabularySpeechSetting('repeat', false)).toEqual({
      auto: true,
      enter: false,
      repeat: false,
      example: true,
    });
    // Turning off the last remaining sub-item auto-mutes master.
    const muted = await setVocabularySpeechSetting('example', false);
    expect(muted).toEqual({
      auto: false,
      enter: false,
      repeat: false,
      example: false,
    });
    expect(getCachedVocabularySpeechSettings()).toEqual(muted);
  });

  it('restores initial all-ON defaults when re-enabling auto after all 3 sub-items were turned OFF', async () => {
    const allOff: VocabularySpeechSettings = { auto: false, enter: false, repeat: false, example: false };
    expect(applyVocabularySpeechSetting(allOff, 'auto', true)).toEqual(DEFAULT_VOCABULARY_SPEECH_SETTINGS);

    await readVocabularySpeechSettings();
    await setVocabularySpeechSetting('enter', false);
    await setVocabularySpeechSetting('repeat', false);
    await setVocabularySpeechSetting('example', false);
    expect(await setVocabularySpeechSetting('auto', true)).toEqual({
      auto: true,
      enter: true,
      repeat: true,
      example: true,
    });
  });

  it('remembers each sub-item preference across master auto OFF -> ON and ignores sub-toggles while muted', async () => {
    await readVocabularySpeechSettings();
    await setVocabularySpeechSetting('repeat', false);
    const muted = await setVocabularySpeechSetting('auto', false);
    expect(muted).toEqual({ auto: false, enter: true, repeat: false, example: true });

    // Disabled sub-items cannot mutate while auto is OFF.
    const unchanged = await setVocabularySpeechSetting('enter', false);
    expect(unchanged).toEqual({ auto: false, enter: true, repeat: false, example: true });

    // Re-enabling master restores remembered sub-items.
    const restored = await setVocabularySpeechSetting('auto', true);
    expect(restored).toEqual({ auto: true, enter: true, repeat: false, example: true });
  });

  describe('3-stage speech trigger matrix', () => {
    const word = 'food poisoning';
    const example = 'Several passengers reported food poisoning symptoms.';

    it('Stage 1 (enter): reads word only when auto && enter are enabled', () => {
      expect(resolveVocabularySpeechPlan({ auto: true, enter: true, repeat: false, example: false }, 'enter', word, example))
        .toEqual({ word });
      expect(resolveVocabularySpeechPlan({ auto: true, enter: false, repeat: true, example: true }, 'enter', word, example))
        .toEqual({});
      expect(resolveVocabularySpeechPlan({ auto: false, enter: true, repeat: true, example: true }, 'enter', word, example))
        .toEqual({});
    });

    it('Stage 2 & 3 (reveal): supports word+example, word-only, example-only, no-example fallback, and muted silence', () => {
      // Both ON + example exists -> sequential word then example
      expect(resolveVocabularySpeechPlan({ auto: true, enter: false, repeat: true, example: true }, 'reveal', word, example))
        .toEqual({ word, example });

      // Both ON + no example -> word only
      expect(resolveVocabularySpeechPlan({ auto: true, enter: false, repeat: true, example: true }, 'reveal', word, undefined))
        .toEqual({ word });

      // Repeat ON, example OFF -> word only
      expect(resolveVocabularySpeechPlan({ auto: true, enter: false, repeat: true, example: false }, 'reveal', word, example))
        .toEqual({ word });

      // Repeat OFF, example ON + example exists -> example only
      expect(resolveVocabularySpeechPlan({ auto: true, enter: false, repeat: false, example: true }, 'reveal', word, example))
        .toEqual({ example });

      // Repeat OFF, example ON + no example -> silent
      expect(resolveVocabularySpeechPlan({ auto: true, enter: false, repeat: false, example: true }, 'reveal', word, '   '))
        .toEqual({});

      // Repeat OFF, example OFF -> silent
      expect(resolveVocabularySpeechPlan({ auto: true, enter: true, repeat: false, example: false }, 'reveal', word, example))
        .toEqual({});

      // Master OFF -> always silent
      expect(resolveVocabularySpeechPlan({ auto: false, enter: true, repeat: true, example: true }, 'reveal', word, example))
        .toEqual({});
    });

    it('Manual triggers always play word or example even when auto is OFF', () => {
      const muted: VocabularySpeechSettings = { auto: false, enter: false, repeat: false, example: false };
      expect(resolveVocabularySpeechPlan(muted, 'manual-word', word, example)).toEqual({ word });
      expect(resolveVocabularySpeechPlan(muted, 'manual-example', word, example)).toEqual({ example });
    });
  });
});
