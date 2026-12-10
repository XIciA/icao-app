import { AppState } from 'react-native';
import { bindVoiceStudyBridge } from '../study-bridge';
import { startVoiceSession, stopVoiceSession, voiceSnapshot, voiceError } from '../voice-session';
import { classifyRequestError } from '@/platform/request-error';

const mockStart = jest.fn();
const mockPermission = jest.fn(async () => undefined);
const mockAudio = { requestCapturePermission: mockPermission, start: mockStart, stop: jest.fn(async () => undefined), play: jest.fn(async () => undefined), clearOutput: jest.fn(async () => undefined), setMuted: jest.fn() };
const mockOwner = { accountId: 'student', environment: 'sandbox', status: 'active' };
jest.mock('@/platform/api-client', () => ({ apiRequest: jest.fn(async () => ({ ticket: 'test', socketPath: '/socket' })), getApiBaseUrl: () => 'https://test.invalid' }));
jest.mock('@/platform/audio', () => ({ audioSessionOrchestrator: { register: jest.fn(() => () => {}), acquire: jest.fn(async () => ({ owner: 'voice', token: 1 })), release: jest.fn(async () => undefined) } }));
jest.mock('@/platform/voice-audio/voice-audio', () => ({ createVoiceAudio: () => mockAudio }));
jest.mock('@/platform/voice-audio/save-answer', () => ({ saveVoiceAnswer: jest.fn() }));
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({ getNativeCommerceEnvironmentState: () => mockOwner, subscribeNativeCommerceEnvironment: () => () => {} }));

let socket: FakeSocket | undefined;
class FakeSocket {
  static OPEN = 1;
  readyState = 1;
  bufferedAmount = 0;
  onmessage?: (event: { data: string }) => void;
  send = jest.fn(); close = jest.fn();
  constructor() { socket = this; }
}
const server = (payload: object) => socket!.onmessage?.({ data: JSON.stringify(payload) });
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const api = () => jest.requireMock('@/platform/api-client').apiRequest as jest.Mock;
const orchestrator = () => jest.requireMock('@/platform/audio').audioSessionOrchestrator as { acquire: jest.Mock };
const originalSocket = global.WebSocket;
let appState: ((value: string) => void) | undefined;
let unbind: () => void;
beforeEach(() => {
  global.WebSocket = FakeSocket as unknown as typeof WebSocket;
  socket = undefined; appState = undefined; jest.clearAllMocks();
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, handler: (value: string) => void) => { appState = handler; return { remove: jest.fn() }; }) as never);
  unbind = bindVoiceStudyBridge({ key: 'q1', sessionId: 'session', context: '{}', audioUri: 'https://test.invalid/a.m4a', saveAnswer: jest.fn(), execute: jest.fn() });
});
afterEach(async () => { await stopVoiceSession(); unbind(); global.WebSocket = originalSocket; jest.restoreAllMocks(); });

it('resolves the OS microphone prompt before the call takes the session or watches app state', async () => {
  let grant!: () => void;
  mockPermission.mockImplementationOnce(() => new Promise<undefined>(resolve => { grant = () => resolve(undefined); }));
  const opening = startVoiceSession('practice');
  await flush();
  // The system prompt makes the app inactive; nothing call-owned exists yet.
  expect(api()).not.toHaveBeenCalled(); expect(orchestrator().acquire).not.toHaveBeenCalled(); expect(appState).toBeUndefined();
  expect(voiceSnapshot()).toMatchObject({ status: 'connecting', message: '正在连接' });
  grant(); await opening;
  expect(orchestrator().acquire).toHaveBeenCalledTimes(1); expect(socket).toBeDefined();
});

it('a denied prompt ends visibly as a permission error without opening a connection', async () => {
  mockPermission.mockRejectedValueOnce(new Error('voice_microphone_denied'));
  await startVoiceSession('practice'); await flush();
  expect(api()).not.toHaveBeenCalled();
  expect(voiceSnapshot()).toMatchObject({ status: 'error', message: '请允许麦克风权限后重试。' });
});

it('transient inactive state keeps the call; leaving for background ends it', async () => {
  mockStart.mockImplementation(async () => undefined);
  await startVoiceSession('practice'); server({ type: 'session.created' }); await flush();
  expect(voiceSnapshot().status).toBe('connected');
  appState!('inactive'); await flush();
  expect(voiceSnapshot().status).toBe('connected');
  appState!('background'); await flush();
  expect(voiceSnapshot().status).toBe('idle');
});

it('server events cannot show listening/answering before the first microphone frame', async () => {
  let ready!: () => void;
  mockStart.mockImplementation(() => new Promise<void>(resolve => { ready = resolve; }));
  await startVoiceSession('practice'); server({ type: 'session.created' }); await flush();
  server({ type: 'response.output_audio.delta', delta: 'AAAA' });
  server({ type: 'response.output_text.delta', item_id: 't1', delta: 'What do you enjoy most about flying?' });
  expect(voiceSnapshot()).toMatchObject({ status: 'connecting', message: '正在连接' });
  // Captions still arrive; teacher audio is queued by the audio layer until capture is proven.
  expect(voiceSnapshot().messages.at(-1)?.text).toContain('flying');
  ready(); await flush();
  expect(voiceSnapshot()).toMatchObject({ status: 'connected', phase: 'speaking', message: '正在回答' });
  server({ type: 'response.output_audio.done' });
  expect(voiceSnapshot()).toMatchObject({ phase: 'listening', message: '正在聆听' });
});

it('a capture failure is not overwritten by late server events, and stop clears live captions', async () => {
  let reject!: (error: Error) => void;
  mockStart.mockImplementation(() => new Promise<void>((_, fail) => { reject = fail; }));
  await startVoiceSession('practice'); server({ type: 'session.created' }); await flush();
  server({ type: 'response.output_audio.done' });
  expect(voiceSnapshot().message).toBe('正在连接');
  const stale = socket!;
  reject(new Error('voice_microphone_no_frames')); await flush();
  const failure = voiceError('voice_microphone_no_frames');
  expect(voiceSnapshot()).toMatchObject({ status: 'error', message: failure });
  stale.onmessage?.({ data: JSON.stringify({ type: 'response.output_audio.delta', delta: 'AAAA' }) });
  stale.onmessage?.({ data: JSON.stringify({ type: 'response.output_audio.done' }) });
  expect(voiceSnapshot()).toMatchObject({ status: 'error', message: failure });
});

it('a normal end does not leave a stale call phase on the idle screen', async () => {
  mockStart.mockImplementation(async () => undefined);
  await startVoiceSession('practice'); server({ type: 'session.created' }); await flush();
  server({ type: 'response.output_audio.delta', delta: 'AAAA' });
  expect(voiceSnapshot().message).toBe('正在回答');
  await expect(stopVoiceSession()).resolves.toBe(true);
  expect(voiceSnapshot()).toMatchObject({ status: 'idle', message: '', phase: 'listening' });
});

it('maps native engine failures to actionable messages', () => {
  expect(voiceError('voice_engine_configuration_unstable')).toContain('麦克风音频通道未能启动');
  expect(voiceError('voice_engine_restart_failed')).toContain('麦克风音频通道未能启动');
  expect(voiceError('voice_capture_interrupted')).toContain('系统中断');
});

it('shows the exact server opening caption even when direct TTS has no text events', async () => {
  mockStart.mockResolvedValue(undefined);
  await startVoiceSession('practice');
  server({type:'session.created',opening_text:'Describe the weather in this picture.'});
  await flush();
  expect(voiceSnapshot().messages.filter(m=>m.text==='Describe the weather in this picture.')).toHaveLength(1);
  expect(mockAudio.play).not.toHaveBeenCalled();
});

it('preserves typed session creation error causes (401, confirmed membership, ordinary 403, 503) and clears on stop', async () => {
  const err401 = Object.assign(new Error('unauthorized'), { status: 401, code: 'unauthorized' });
  api().mockRejectedValueOnce(err401);
  await startVoiceSession('practice');
  await flush();
  expect(voiceSnapshot()).toMatchObject({ status: 'error', message: '登录状态已失效，请重新登录后再试。', errorCause: err401 });
  expect(classifyRequestError(voiceSnapshot().errorCause).action).toBe('login');

  const errMembership = Object.assign(new Error('voice_membership_required'), { status: 403, code: 'voice_membership_required' });
  api().mockRejectedValueOnce(errMembership);
  await startVoiceSession('practice');
  await flush();
  expect(voiceSnapshot()).toMatchObject({ status: 'error', message: '实时对练仅限有效会员，请先开通或续费会员。', errorCause: errMembership });
  expect(classifyRequestError(voiceSnapshot().errorCause).action).toBe('membership');

  const errForbidden = Object.assign(new Error('forbidden'), { status: 403, code: 'forbidden' });
  api().mockRejectedValueOnce(errForbidden);
  await startVoiceSession('practice');
  await flush();
  expect(voiceSnapshot()).toMatchObject({ status: 'error', message: '当前账号暂无法使用语音对练，请确认权限。', errorCause: errForbidden });
  expect(classifyRequestError(voiceSnapshot().errorCause).action).toBe('none');

  const err503 = Object.assign(new Error('service_unavailable'), { status: 503, code: 'service_unavailable' });
  api().mockRejectedValueOnce(err503);
  await startVoiceSession('practice');
  await flush();
  expect(voiceSnapshot()).toMatchObject({ status: 'error', message: '语音服务暂时繁忙，请稍后重试。', errorCause: err503 });
  expect(classifyRequestError(voiceSnapshot().errorCause).action).toBe('retry');

  await expect(stopVoiceSession()).resolves.toBe(true);
  expect(voiceSnapshot().errorCause).toBeUndefined();
});
