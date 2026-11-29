import { bindVoiceStudyBridge } from '../study-bridge';
import { deactivateVoiceStudySession, executeVoiceAction, finishVoiceAnswer, startVoiceSession, stopVoiceSession, voiceSnapshot, setVoiceOpenSentences } from '../voice-session';
const mockSave = jest.fn();
const mockStart = jest.fn();
const mockStop = jest.fn(async () => undefined);
const mockPlay = jest.fn(async () => undefined);
const mockAudio = { start: mockStart, stop: mockStop, play: mockPlay, playReference: mockPlay, clearOutput: jest.fn(async () => undefined), setMuted: jest.fn() };
const mockOwner = { accountId: 'student', environment: 'sandbox', status: 'active' };
jest.mock('@/platform/api-client', () => ({ apiRequest: jest.fn(async () => ({ ticket: 'test', socketPath: '/socket' })), getApiBaseUrl: () => 'https://test.invalid' }));
jest.mock('@/platform/audio', () => ({ audioSessionOrchestrator: { register: jest.fn(() => () => {}), acquire: jest.fn(async () => ({ owner: 'voice', token: 1 })), release: jest.fn(async () => undefined) } }));
jest.mock('@/platform/voice-audio/voice-audio', () => ({ createVoiceAudio: () => mockAudio }));
jest.mock('@/platform/voice-audio/save-answer', () => ({ saveVoiceAnswer: (...args: unknown[]) => mockSave(...args) }));
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({ getNativeCommerceEnvironmentState: () => mockOwner, subscribeNativeCommerceEnvironment: () => () => {} }));

let socket: FakeSocket;
class FakeSocket {
  static OPEN = 1;
  readyState = 1;
  bufferedAmount = 0;
  onmessage?: (event: { data: string }) => void;
  send = jest.fn(); close = jest.fn();
  constructor() { socket = this; }
}
const originalSocket = global.WebSocket;
let pcm: (value: string) => void;
let unbind: () => void;
const navigate = jest.fn(async () => 'next');
beforeEach(async () => {
  global.WebSocket = FakeSocket as unknown as typeof WebSocket;
  mockSave.mockReset(); navigate.mockClear(); mockStart.mockImplementation(async (callback) => { pcm = callback; });
  unbind = bindVoiceStudyBridge({ key: 'q1', sessionId: 'session', context: '{}', audioUri: 'https://test.invalid/audio.m4a', saveAnswer: jest.fn(async () => undefined), execute: navigate });
  await startVoiceSession('agent'); socket.onmessage?.({ data: JSON.stringify({ type: 'session.created' }) }); await Promise.resolve(); await Promise.resolve();
  await executeVoiceAction({ action: 'record' }); pcm(btoa(String.fromCharCode(...new Uint8Array(16_000))));
});
afterEach(async () => { mockSave.mockResolvedValue({ id: 'saved' }); await finishVoiceAnswer(); await stopVoiceSession(); unbind(); global.WebSocket = originalSocket; });
it('never navigates or discards PCM when saving fails; retry reuses the same answer', async () => {
  mockSave.mockRejectedValueOnce(new Error('disk-full'));
  await expect(executeVoiceAction({ action: 'next' })).rejects.toThrow('voice_answer_save_failed');
  expect(navigate).not.toHaveBeenCalled(); const originalChunks = mockSave.mock.calls[0][0];
  mockSave.mockResolvedValue({ id: 'saved' });
  await executeVoiceAction({ action: 'next' });
  expect(mockSave.mock.calls[1][0]).toBe(originalChunks); expect(navigate).toHaveBeenCalledTimes(1);
});
it('does not replay over an unsaved answer', async () => {
  mockPlay.mockClear(); mockSave.mockRejectedValueOnce(new Error('disk-full'));
  await expect(executeVoiceAction({ action: 'play', speed: 0.5 })).rejects.toThrow('voice_answer_save_failed');
  expect(mockPlay).not.toHaveBeenCalled();
});

it('blur after bridge cleanup still closes the mic and saves the bound answer', async () => {
  mockSave.mockResolvedValue({ id: 'saved' }); mockStop.mockClear();
  unbind(); await deactivateVoiceStudySession('session');
  expect(mockStop).toHaveBeenCalled(); expect(mockSave).toHaveBeenCalledTimes(1);
});
it('audio cleanup failure still attempts storage and returns failure to the caller', async () => {
  mockStop.mockRejectedValueOnce(new Error('route-failure')); mockSave.mockResolvedValue({ id: 'saved' });
  await expect(stopVoiceSession()).resolves.toBe(false);
  expect(mockSave).toHaveBeenCalledTimes(1);
});
it('ending with a storage failure reports failure and preserves the captured draft', async () => {
  mockSave.mockRejectedValueOnce(new Error('disk-full'));
  await expect(stopVoiceSession()).resolves.toBe(false);
  const original = mockSave.mock.calls[0][0]; mockSave.mockResolvedValue({ id: 'saved' });
  await finishVoiceAnswer(); expect(mockSave.mock.calls[1][0]).toBe(original);
});

it('cancel while requesting a connection cannot reopen the microphone later', async () => {
  mockSave.mockResolvedValue({ id: 'saved' });
  const api = jest.requireMock('@/platform/api-client').apiRequest as jest.Mock;
  let resolveTicket!: (value: unknown) => void;
  api.mockImplementationOnce(() => new Promise(resolve => { resolveTicket = resolve; }));
  const opening = startVoiceSession('agent');
  for (let index = 0; index < 20 && !resolveTicket; index++) await Promise.resolve();
  expect(resolveTicket).toBeDefined(); const count = mockStart.mock.calls.length;
  await stopVoiceSession(); resolveTicket({ ticket: 'late', socketPath: '/socket' }); await opening;
  expect(mockStart).toHaveBeenCalledTimes(count); expect(voiceSnapshot().status).toBe('idle');
});

it('reports a not-ready sentence catalog instead of claiming a navigation occurred', async () => {
  mockSave.mockResolvedValue({ id: 'saved' });
  const open = jest.fn(() => false); setVoiceOpenSentences(open);
  const result = await executeVoiceAction({ action: 'open_sentences' });
  expect(open).toHaveBeenCalledTimes(1); expect(result).toContain('目录尚未就绪');
  expect(result).not.toContain('已请求打开');
});
