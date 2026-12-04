import { recordingMediaProbe } from '../recording-media-probe.web';
let duration = 3;
const decode = jest.fn();
class ProbeAudio extends EventTarget {
  duration = duration;
  preload = ''; src = '';
  load() { if (this.src) queueMicrotask(() => this.dispatchEvent(new Event('canplay'))); }
  removeAttribute() { this.src = ''; }
}
const originalAudio = globalThis.Audio;
const originalDecoder = globalThis.OfflineAudioContext;
beforeEach(() => {
  duration = 3; decode.mockReset();
  Object.assign(globalThis, { Audio: ProbeAudio, OfflineAudioContext: class { decodeAudioData = decode; } });
});
afterEach(() => { Object.assign(globalThis, { Audio: originalAudio, OfflineAudioContext: originalDecoder }); });
const raw = () => ({ kind: 'web-blob' as const, format: 'webm' as const, mimeType: 'audio/webm', blob: { arrayBuffer: async () => new ArrayBuffer(8) } as Blob, recorderDurationMs: 3000 });
it('accepts matching playable metadata without decoding a second time', async () => {
  expect(await recordingMediaProbe.probe(raw(), 'blob:test')).toMatchObject({durationMs: 3000});
  expect(decode).not.toHaveBeenCalled();
});
it('verifies the complete recording when streaming metadata has an interim duration', async () => {
  duration = 0.25; decode.mockResolvedValue({duration: 3, numberOfChannels: 1});
  expect(await recordingMediaProbe.probe(raw(), 'blob:test')).toMatchObject({durationMs: 3000});
  expect(decode).toHaveBeenCalledTimes(1);
});
it('does not substitute wall-clock time for a genuinely truncated recording', async () => {
  duration = 0.25; decode.mockResolvedValue({duration: 0.25, numberOfChannels: 1});
  expect(await recordingMediaProbe.probe(raw(), 'blob:test')).toMatchObject({durationMs: 250});
});
it('rejects undecodable bytes instead of bypassing validation', async () => {
  duration = 0.25; decode.mockRejectedValue(new Error('invalid bytes'));
  await expect(recordingMediaProbe.probe(raw(), 'blob:test')).rejects.toThrow('invalid bytes');
});

it('obtains real duration from decoded bytes when Safari reports NaN metadata', async () => {
  duration = NaN; decode.mockResolvedValue({duration: 2.5275, numberOfChannels: 1});
  expect(await recordingMediaProbe.probe(raw(), 'blob:test')).toMatchObject({durationMs: 2527.5});
});
