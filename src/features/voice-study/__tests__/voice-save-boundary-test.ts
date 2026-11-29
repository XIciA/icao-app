import { bindVoiceStudyBridge } from '../study-bridge';
import { deactivateVoiceStudySession, executeVoiceAction, finishVoiceAnswer, startVoiceSession, stopVoiceSession, voiceSnapshot, setVoiceOpenSentences } from '../voice-session';
const mockSave = jest.fn();
const mockStart = jest.fn();
const mockStop = jest.fn(async () => undefined);
const mockPlay = jest.fn(async () => undefined);
const mockPersistAnswer = jest.fn(async (_asset: unknown, _transcript: string) => undefined);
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
  mockSave.mockReset(); mockPersistAnswer.mockReset(); navigate.mockClear(); mockStart.mockImplementation(async (callback) => { pcm = callback; });
  unbind = bindVoiceStudyBridge({ key: 'q1', sessionId: 'session', context: '{}', audioUri: 'https://test.invalid/audio.m4a', saveAnswer: mockPersistAnswer, execute: navigate });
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

it('settles the voice draft before manual capture and never rewrites the newer manual answer', async () => {
  const manager = jest.requireMock('@/platform/audio').audioSessionOrchestrator;
  const deactivate = manager.register.mock.calls.at(-1)[1].deactivate;
  const releaseCount = manager.release.mock.calls.length;
  let resolveSave!: (asset: unknown) => void;
  mockSave.mockImplementationOnce(() => new Promise(resolve => { resolveSave = resolve; }));
  let storedAnswer: unknown;
  mockPersistAnswer.mockImplementation(async asset => { storedAnswer = asset; });
  const manualAnswer = { id: 'new-manual-answer' };
  let manualStarted = false;
  const handoff = deactivate('manual-recording').then(async () => {
    manualStarted = true;
    await mockPersistAnswer(manualAnswer, 'manual answer');
  });
  for (let index = 0; index < 10 && !resolveSave; index++) await Promise.resolve();
  expect(resolveSave).toBeDefined(); expect(manualStarted).toBe(false);
  expect(socket.close).toHaveBeenCalled();
  // Old provider events cannot run either during the handoff or after manual recording starts.
  const staleAction = { data: JSON.stringify({ type: 'response.function_call_arguments.done', items: [{ name: 'study_action', call_id: 'late-next', arguments: '{"action":"next"}' }] }) };
  socket.onmessage?.(staleAction);
  resolveSave({ id: 'voice-answer' }); await handoff;
  socket.onmessage?.(staleAction); await Promise.resolve();
  expect(navigate).not.toHaveBeenCalled(); expect(storedAnswer).toBe(manualAnswer);
  expect(manager.release).toHaveBeenCalledTimes(releaseCount);
  await finishVoiceAnswer(); await executeVoiceAction({ action: 'next' });
  expect(mockSave).toHaveBeenCalledTimes(1);
  expect(mockPersistAnswer).toHaveBeenCalledTimes(2);
  expect(storedAnswer).toBe(manualAnswer); expect(navigate).toHaveBeenCalledTimes(1);
});

it('rejects manual handoff when saving fails and retains the same PCM for a safe retry', async () => {
  const manager = jest.requireMock('@/platform/audio').audioSessionOrchestrator;
  const deactivate = manager.register.mock.calls.at(-1)[1].deactivate;
  const releaseCount = manager.release.mock.calls.length;
  const manualStart = jest.fn();
  mockSave.mockRejectedValueOnce(new Error('disk-full'));
  await expect(deactivate('manual-recording').then(manualStart)).rejects.toThrow('voice_answer_save_failed');
  expect(manualStart).not.toHaveBeenCalled(); expect(mockPersistAnswer).not.toHaveBeenCalled();
  expect(voiceSnapshot().status).toBe('error');
  const originalChunks = mockSave.mock.calls[0][0];
  mockSave.mockResolvedValue({ id: 'voice-answer' });
  await deactivate('manual-recording');
  expect(mockSave.mock.calls[1][0]).toBe(originalChunks);
  expect(mockPersistAnswer).toHaveBeenCalledTimes(1);
  expect(manager.release).toHaveBeenCalledTimes(releaseCount);
  expect(voiceSnapshot().muted).toBe(true);
});

it('releases the relinquished voice token on stop if the next owner cannot activate', async () => {
  const manager = jest.requireMock('@/platform/audio').audioSessionOrchestrator;
  const voiceLease = await manager.acquire.mock.results.at(-1).value;
  const deactivate = manager.register.mock.calls.at(-1)[1].deactivate;
  const releaseCount = manager.release.mock.calls.length;
  mockSave.mockResolvedValue({ id: 'voice-answer' });
  manager.acquire.mockImplementationOnce(async () => {
    await deactivate('manual-recording');
    throw new Error('mode_switch_failed');
  });
  await expect(manager.acquire('recording', 'manual-recording')).rejects.toThrow('mode_switch_failed');
  expect(manager.release).toHaveBeenCalledTimes(releaseCount);
  await expect(stopVoiceSession()).resolves.toBe(true);
  expect(manager.release).toHaveBeenCalledTimes(releaseCount + 1);
  expect(manager.release).toHaveBeenLastCalledWith(voiceLease);
  await stopVoiceSession();
  expect(manager.release).toHaveBeenCalledTimes(releaseCount + 1);
});
