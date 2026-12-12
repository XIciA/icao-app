import { createVoiceAudio } from '../voice-audio';
const mockEvents = new Map<
  string,
  (event: { audio?: string; code?: string }) => void
>();
const mockNative = {
  requestPermission: jest.fn(async () => true),
  start: jest.fn(async () => undefined),
  stop: jest.fn(async () => undefined),
  play: jest.fn(async () => undefined),
  clearOutput: jest.fn(async () => undefined),
  setMuted: jest.fn(),
  addListener: jest.fn(
    (name: string, fn: (event: { audio?: string; code?: string }) => void) => {
      mockEvents.set(name, fn);
      return {
        remove: () => {
          if (mockEvents.get(name) === fn) mockEvents.delete(name);
        },
      };
    },
  ),
};
jest.mock('../../../../modules/icao-voice-audio/src', () => ({
  get nativeVoiceAudio() {
    return mockNative;
  },
}));
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockEvents.clear();
});
afterEach(() => jest.useRealTimers());
async function flush() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}
it('waits for microphone PCM before marking the engine ready and preserves early teacher output', async () => {
  const audio = createVoiceAudio(),
    pcm = jest.fn();
  let ready = false;
  await audio.play('teacher');
  const started = audio.start(pcm).then(() => {
    ready = true;
  });
  await flush();
  expect(ready).toBe(false);
  expect(mockNative.play).not.toHaveBeenCalled();
  mockEvents.get('onPcm')!({ audio: 'AAAA' });
  await started;
  expect(pcm).toHaveBeenCalledWith('AAAA');
  expect(mockNative.play).toHaveBeenCalledWith('teacher');
  await audio.stop();
});
it('turns silent startup into a recoverable error and removes listeners', async () => {
  const audio = createVoiceAudio();
  const started = audio.start(jest.fn());
  const rejected = expect(started).rejects.toThrow(
    'voice_microphone_no_frames',
  );
  await flush();
  await jest.advanceTimersByTimeAsync(5000);
  await rejected;
  expect(mockEvents.size).toBe(0);
  expect(mockNative.stop).toHaveBeenCalled();
});
it('cancellation cannot mark a late microphone frame as ready', async () => {
  const audio = createVoiceAudio(),
    pcm = jest.fn();
  const started = audio.start(pcm);
  const rejected = expect(started).rejects.toThrow('voice_capture_cancelled');
  await flush();
  const stale = mockEvents.get('onPcm')!;
  await audio.stop();
  stale({ audio: 'AAAA' });
  await rejected;
  expect(pcm).not.toHaveBeenCalled();
});
it('surfaces conversion errors after startup instead of silently dropping the mic', async () => {
  const audio = createVoiceAudio(),
    error = jest.fn();
  const started = audio.start(jest.fn(), error);
  await flush();
  mockEvents.get('onPcm')!({ audio: 'AAAA' });
  await started;
  mockEvents.get('onError')!({ code: 'voice_pcm_conversion_failed' });
  expect(error).toHaveBeenCalledWith(new Error('voice_pcm_conversion_failed'));
  await audio.stop();
});
it('resolves microphone permission as a separate preflight and reports denial', async () => {
  const audio = createVoiceAudio();
  await expect(audio.requestCapturePermission!()).resolves.toBeUndefined();
  mockNative.requestPermission.mockResolvedValueOnce(false);
  await expect(audio.requestCapturePermission!()).rejects.toThrow('voice_microphone_denied');
  expect(mockNative.start).not.toHaveBeenCalled();
});
it('a native engine failure before the first frame rejects start with its stage code', async () => {
  const audio = createVoiceAudio();
  const started = audio.start(jest.fn());
  const rejected = expect(started).rejects.toThrow('voice_engine_configuration_unstable');
  await flush();
  mockEvents.get('onError')!({ code: 'voice_engine_configuration_unstable' });
  await rejected;
  expect(mockEvents.size).toBe(0);
  expect(mockNative.stop).toHaveBeenCalled();
});
it('silent startup captures native stage diagnostics before reporting no frames', async () => {
  const diagnostics = jest.fn(async () => ({ tapCallbacks: 0 }));
  Object.assign(mockNative, { diagnostics });
  const audio = createVoiceAudio();
  const started = audio.start(jest.fn());
  const rejected = expect(started).rejects.toThrow('voice_microphone_no_frames');
  await flush();
  await jest.advanceTimersByTimeAsync(5000);
  await rejected;
  expect(diagnostics).toHaveBeenCalledTimes(1);
  delete (mockNative as { diagnostics?: unknown }).diagnostics;
});
