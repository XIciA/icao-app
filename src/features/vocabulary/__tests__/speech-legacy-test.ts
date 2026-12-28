import * as Speech from 'expo-speech';
import { speakVocabulary, stopVocabularySpeech } from '../speech';

// Exercise the browser adapter without native audio bindings.
const mockResolve = jest.fn(), mockAcquire = jest.fn(), mockRelease = jest.fn();
jest.mock('@/platform/audio/audio-session-orchestrator', () => ({ audioSessionOrchestrator: {
  register: jest.fn(), acquire: (...a: unknown[]) => mockAcquire(...a), release: (...a: unknown[]) => mockRelease(...a),
} }));
jest.mock('@/features/question-bank/platform/resource-service.web', () => ({
  resolveRemoteQuestionBankAsset: (...a: unknown[]) => mockResolve(...a),
}));
jest.mock('../natural-voice', () => ({ naturalVoiceFile: () => ({publicPath: '/pronunciation-assets/recorded.mp3'}) }));
jest.mock('expo-crypto', () => ({ CryptoDigestAlgorithm: { SHA256: 'sha' }, digestStringAsync: async () => 'hash' }));
jest.mock('../speech', () => jest.requireActual('../speech.ts'));
jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn(async () => undefined), maxSpeechInputLength: 4000 }));
const speak = jest.mocked(Speech.speak);
const stop = jest.mocked(Speech.stop);
const flush = async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };
beforeEach(() => { jest.clearAllMocks(); stop.mockResolvedValue(undefined); });

test('lookup uses the existing vocabulary word voice', async () => {
  const result = speakVocabulary('aircraft', undefined, new AbortController().signal);
  await flush();
  expect(speak).toHaveBeenCalledWith('aircraft', expect.objectContaining({ language: 'en-US', pitch: 0.98, rate: 0.82 }));
  speak.mock.calls[0][1]?.onDone?.();
  await expect(result).resolves.toBe(true);
});
test('closing lookup while the previous speech is stopping cannot start a late word', async () => {
  let finishStop!: () => void;
  stop.mockImplementationOnce(() => new Promise<void>((resolve) => { finishStop = resolve; }));
  const controller = new AbortController();
  const result = speakVocabulary('aircraft', undefined, controller.signal);
  controller.abort(); finishStop();
  await expect(result).resolves.toBe(false);
  expect(speak).not.toHaveBeenCalled();
});
test('closing lookup stops active speech and ignores late callbacks', async () => {
  const controller = new AbortController();
  const result = speakVocabulary('aircraft', undefined, controller.signal);
  await flush(); controller.abort();
  await expect(result).resolves.toBe(false);
  expect(stop).toHaveBeenCalledTimes(2);
  speak.mock.calls[0][1]?.onDone?.();
});
test('synthesis failure is reported for retry', async () => {
  const result = speakVocabulary('aircraft');
  await flush(); speak.mock.calls[0][1]?.onError?.(new Error('unavailable'));
  await expect(result).resolves.toBe(false);
});

test('suppresses role labels in local fallback speech', async () => {
  const result = speakVocabulary('11C: Hold position. P2: Roger.');
  await flush();
  expect(speak).toHaveBeenCalledWith('Hold position. Roger.', expect.anything());
  speak.mock.calls[0][1]?.onDone?.();
  await expect(result).resolves.toBe(true);
});

test('Web uses the same recorded file and cancels stale lookups before they start', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  const play = jest.fn(async () => undefined);
  class FakeAudio {
    play = play;
    src = '';
    pause() {}
    load() {}
    addEventListener() {}
    removeEventListener() {}
    removeAttribute() {}
  }
  Object.defineProperty(globalThis, 'Audio', { configurable: true, value: FakeAudio });
  try {
    mockAcquire.mockResolvedValue({owner: 'wordSpeech', token: 1});
    mockRelease.mockResolvedValue(undefined);
    let resolve!: (url: string) => void;
    mockResolve.mockReturnValueOnce(new Promise(done => { resolve = done; })).mockResolvedValue('https://example.test/voice.mp3');
    const slow = speakVocabulary('runway');
    await flush(); await flush();
    const next = speakVocabulary('hold position');
    await flush(); await flush(); await flush();
    resolve('https://example.test/obsolete.mp3');
    await expect(slow).resolves.toBe(false);
    expect(play).toHaveBeenCalledTimes(1);
    expect(mockResolve).toHaveBeenCalledWith('/pronunciation-assets/recorded.mp3');
    expect(speak).not.toHaveBeenCalled();
    await stopVocabularySpeech();
    await expect(next).resolves.toBe(false);
    expect(mockRelease).toHaveBeenCalledTimes(1);
  } finally {
    if (original) Object.defineProperty(globalThis, 'Audio', original);
    else Reflect.deleteProperty(globalThis, 'Audio');
  }
});
