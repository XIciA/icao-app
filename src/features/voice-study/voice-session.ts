import type { VoiceBillingQuote } from './voice-billing';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { COMMERCE_ENVIRONMENT_HEADER } from '@icao/contracts';
import { updateConversation, pcmLevel, type VoiceMessage } from './conversation';
import { VoiceTurnEnd } from './voice-turn-end';
import { VoiceActionQueue } from './voice-action-queue';
import { AppState } from 'react-native';
import { apiRequest, getApiBaseUrl } from '@/platform/api-client';
import { classifyRequestError } from '@/platform/request-error';
import type { AudioLease } from '@/platform/audio';
import type { VoiceAudio } from '@/platform/voice-audio/types';
import { decodePcm, encodePcm } from '@/platform/voice-audio/pcm';
import { saveVoiceAnswer } from '@/platform/voice-audio/save-answer';
import { getNativeCommerceEnvironmentState, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment.native';
import { getVoiceStudyBridge, deactivateVoiceStudyBridge, onVoiceBridgeChange, type StudyVoiceAction, type VoiceStudyBridge } from './study-bridge';

// Load native audio only after a user starts a call; ordinary study must not initialize it.
function audioManager() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('@/platform/audio') as typeof import('@/platform/audio')).audioSessionOrchestrator;
}
function newVoiceAudio() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('@/platform/voice-audio/voice-audio') as typeof import('@/platform/voice-audio/voice-audio')).createVoiceAudio();
}

type State = { status: 'idle' | 'connecting' | 'connected' | 'error'; muted: boolean; mode: 'free' | 'opi' | 'practice'; message: string; transcript: string; recording: boolean; messages: VoiceMessage[]; level: number; phase: 'listening' | 'thinking' | 'speaking'; errorCause?: unknown };
const listeners = new Set<() => void>();
let state: State = { status: 'idle', muted: false, mode: 'free', message: '', transcript: '', recording: false, messages: [], level: 0, phase: 'listening', errorCause: undefined };
// Meter ticks have their own subscriber. Do not rebuild the transcript, report
// and every control ten times per second when only microphone level changed.
let conversation = state;
export const conversationSnapshot = () => conversation;
const update = (patch: Partial<State>) => {
  const keys = Object.keys(patch) as (keyof State)[];
  if (keys.every(key => Object.is(state[key], patch[key]))) return;
  state = { ...state, ...patch };
  if (patch.level === undefined || keys.length > 1) conversation = state;
  for (const listener of listeners) listener();
};
export const subscribeVoiceSession = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const voiceSnapshot = () => state;
let audio: VoiceAudio | undefined, preparedAudio: VoiceAudio | undefined;
export async function prepareVoiceSessionAudio() {
  const previous = preparedAudio; preparedAudio = newVoiceAudio(); void previous?.stop().catch(() => undefined);
  await preparedAudio.prepare?.();
}
let socket: WebSocket | undefined, lease: AudioLease | undefined, cleanup: (() => void) | undefined;
// Ownership transfer may fail after deactivation. Keep the old token until stop can
// release it outside the orchestrator callback (a successful transfer makes this a no-op).
let relinquishedLease: AudioLease | undefined;
let startIntent = 0;
let resumeBilling: VoiceBillingQuote | undefined;
let answerCapturedAt = new Date().toISOString();
let epoch = 0, answerChunks: Uint8Array[] = [], answerBytes = 0, answerTranscript = '', answerBridge: VoiceStudyBridge | undefined;
let saving: Promise<void> | undefined;
type AnswerTurn = { id?: string; beforeCount: number; beforeBytes: number; beforeTranscript: string; decision: 'pending' | 'answer' | 'command' | 'unknown'; completed: boolean; resolved: boolean; ambiguous: boolean };
let answerTurn: AnswerTurn | undefined;
let completedChunkCount = 0, completedBytes = 0;
let preRoll: Uint8Array[] = [], preRollBytes = 0;
function resetTurnCapture() { answerTurn = undefined; completedChunkCount = 0; completedBytes = 0; }
function discardCommandTurn(turn: AnswerTurn | undefined) {
  if (!turn || turn !== answerTurn || turn.decision === 'answer') return;
  turn.decision = 'command';
  if (turn.beforeCount !== answerChunks.length) answerChunks = answerChunks.slice(0, turn.beforeCount); answerBytes = turn.beforeBytes; answerTranscript = turn.beforeTranscript;
  completedChunkCount = answerChunks.length; completedBytes = answerBytes;
  preRoll = []; preRollBytes = 0;
}

let opiPrevious: { key: string; chunks: Uint8Array[]; transcript: string } | undefined;
let pendingCombined: { draft: Uint8Array[]; chunks: Uint8Array[]; transcript: string; asset?: RecordingAsset } | undefined;
let scenarioContext = '';
export function setVoiceScenarioContext(value: string) { scenarioContext = value; send({ type: 'study.context', context: voiceStudyContext(value) }); }
export function interruptVoiceResponse() { if (state.status !== 'connected') return; send({ type: 'response.cancel' }); void audio?.clearOutput(); update({ phase: 'listening', message: '正在聆听' }); }
let packet = new Uint8Array(0);
const seenCalls = new Set<string>();
const actionQueue = new VoiceActionQueue();
let turnEnd: VoiceTurnEnd | undefined;
export function completeVoiceUtterance() {
  if (state.status !== 'connected' || state.muted || !turnEnd?.commit()) return;
  send({ type: 'input_audio_buffer.commit' });
  update({ phase: 'thinking', message: '正在思考' });
}
let turnContext: string | undefined;
let latestContext: string | undefined;
let boundStudySession: string | undefined;
function send(event: object) { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event)); }
function toolResultEvent(callId: string, text: string) {
  return { type: 'conversation.item.create', items: [{ role: 'tool', call_id: callId, content: [{ type: 'input_text', text }] }] };
}
function fitVoiceText(text: string, fits: (value: string) => boolean) {
  let low = 0, high = text.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(text.slice(0, middle))) low = middle; else high = middle - 1;
  }
  // Avoid cutting an emoji between its UTF-16 surrogate halves.
  return text.slice(0, low).replace(/[\uD800-\uDBFF]$/, '');
}
function fitVoiceContext(current: string, fits: (value: string | undefined) => boolean): string | undefined {
  if (fits(current)) return current;
  let context: unknown;
  try { context = JSON.parse(current); } catch { /* A plain-text context remains plain text. */ }
  if (context && typeof context === 'object' && !Array.isArray(context)) {
    const source = context as Record<string, unknown>, compact: Record<string, string | number | boolean> = { truncated: true };
    if (!fits(JSON.stringify(compact))) return undefined;
    // Position and topic stay ahead of long reference material, all as valid JSON.
    for (const key of ['current', 'total', 'title', 'question', 'reference']) {
      const value = source[key];
      if (typeof value !== 'string' && typeof value !== 'number') continue;
      compact[key] = value;
      if (fits(JSON.stringify(compact))) continue;
      if (typeof value === 'string') compact[key] = fitVoiceText(value, prefix => { compact[key] = prefix; return fits(JSON.stringify(compact)); });
      if (!fits(JSON.stringify(compact))) delete compact[key];
    }
    return JSON.stringify(compact);
  }
  return fitVoiceText(current, value => fits(value || undefined)) || undefined;
}
/** Bound both schema text length and the full UTF-8 websocket frame, including nested escaping. */
export function voiceToolResultText(result: string, current?: string, callId = '\u0000'.repeat(200)): string {
  const encoder = new TextEncoder();
  const fits = (text: string) => text.length <= 24_000 && encoder.encode(JSON.stringify(toolResultEvent(callId, text))).byteLength < 40_000;
  const full = JSON.stringify({ result, current });
  if (fits(full)) return full;
  const reply: { result: string; current?: string; currentTruncated: boolean; resultTruncated?: boolean } = { result, currentTruncated: true };
  const encode = () => JSON.stringify(reply);
  // Preserve the actual score first. Exceptionally large results are explicitly marked.
  if (!fits(encode())) {
    reply.resultTruncated = true;
    reply.result = fitVoiceText(result, value => fits(JSON.stringify({ ...reply, result: value })));
    return encode();
  }
  if (current) reply.current = fitVoiceContext(current, value => fits(JSON.stringify({ ...reply, current: value })));
  return encode();
}
export function voiceStudyContext(current: string): string {
  const encoder = new TextEncoder();
  return fitVoiceContext(current, value => value !== undefined && value.length <= 24_000 && encoder.encode(JSON.stringify({ type: 'study.context', context: value })).byteLength < 40_000) ?? '{}';
}

onVoiceBridgeChange(bridge => {
  if (bridge) boundStudySession = bridge.sessionId;
  if (state.status !== 'connected' || !bridge) return;
  if (latestContext !== bridge.key) { opiPrevious = undefined; if(state.mode !== 'practice') { send({ type: 'response.cancel' }); void audio?.clearOutput(); } latestContext = bridge.key; }
  send({ type: 'study.context', context: voiceStudyContext(bridge.context) });
});
const DEFAULT_VOICE_ERROR = '语音连接暂时中断，已保存的学习内容不受影响。请重试。';
function fail(error: unknown) {
  const code = error instanceof Error ? error.message : '';
  const mapped = voiceError(code);
  if (mapped !== DEFAULT_VOICE_ERROR) {
    update({ message: mapped, status: 'error', errorCause: error });
    return;
  }
  const classified = classifyRequestError(error);
  let message = mapped;
  switch (classified.category) {
    case 'auth-expired':
      message = '登录状态已失效，请重新登录后再试。';
      break;
    case 'membership-required':
      message = voiceError('voice_membership_required');
      break;
    case 'permission-denied':
      message = '当前账号暂无法使用语音对练，请确认权限。';
      break;
    case 'rate-limited':
      message = '当前请求过于频繁，请稍后重试。';
      break;
    case 'service':
      message = '语音服务暂时繁忙，请稍后重试。';
      break;
    case 'network':
      message = '网络异常或连接超时，已保存的学习内容不受影响，请重试。';
      break;
    default:
      break;
  }
  update({ message, status: 'error', errorCause: error });
}
export function reportVoiceSessionError(error: Error) { fail(error); }
export function voiceError(code: string) {
  if (code === 'voice_service_busy') return '当前对练人数较多，请稍后重试。';
  if (code === 'voice_service_not_configured') return '语音服务尚未开通，请联系管理员完成配置。';
  if (code === 'voice_membership_required') return '实时对练仅限有效会员，请先开通或续费会员。';
  if (code === 'insufficient_ai_points') return 'AI 点数不足，对练已停止。';
  if (code === 'voice_billing_consent_required') return '对练费率已更新，请重新确认后开始。';
  if (code === 'voice_billing_unavailable') return '点数服务暂不可用，对练已停止，请稍后重试。';
  if (code === 'ai_operation_in_progress') return '另一项 AI 操作正在处理中，请稍后重试对练。';
  if (code === 'voice_preview_not_enabled') return '此账号尚未开通语音样板体验。';
  if (code === 'voice_native_build_required') return '请安装包含语音功能的最新测试版本。';
  if (code === 'voice_microphone_no_frames') return '麦克风未产生音频，请结束通话后重试；若持续出现，请反馈当前测试版本。';
  if (code === 'voice_pcm_conversion_failed') return '麦克风音频转换失败，请结束通话后重试。';
  if (code === 'voice_engine_configuration_unstable' || code === 'voice_engine_restart_failed' || code === 'voice_media_services_reset') return '麦克风音频通道未能启动，请结束通话后重试；若持续出现，请反馈当前测试版本。';
  if (code === 'voice_capture_interrupted') return '通话被系统中断（如来电或其他应用占用音频），请重新开始。';
  if (/microphone|NotAllowed/.test(code)) return '请允许麦克风权限后重试。';
  if (code === 'voice_learning_record_save_failed') return '学习记录尚未保存，请返回重试。';
  if (code === 'voice_answer_save_failed') return '回答暂未保存，请重试保存后再切题。';
  return DEFAULT_VOICE_ERROR;
}
function beginAnswer(includePreRoll = false) {
  if (answerBytes >= 12_800) throw new Error('voice_answer_save_failed');
  const bridge = getVoiceStudyBridge(); if (!bridge) throw new Error('voice_study_not_open');
  answerCapturedAt = new Date().toISOString(); answerBridge = bridge; answerChunks = includePreRoll ? [...preRoll] : []; answerBytes = includePreRoll ? preRollBytes : 0; answerTranscript = ''; resetTurnCapture(); update({ recording: true, message: '请作答' });
}
export async function finishVoiceAnswer() {
  if (saving) return saving;
  if (answerBytes < 12_800 || !answerBridge) { update({ recording: false }); return; }
  const draft = answerChunks, bridge = answerBridge;
  const previous = state.mode === 'opi' && opiPrevious?.key === bridge.key ? opiPrevious : undefined;
  const combined: NonNullable<typeof pendingCombined> = pendingCombined?.draft === draft ? pendingCombined : { draft, chunks: previous ? [...previous.chunks, ...draft] : draft, transcript: [previous?.transcript, answerTranscript].filter(Boolean).join('\n') };
  pendingCombined = combined;
  const { chunks, transcript } = combined;
  update({ recording: false, message: '正在保存回答' });
  saving = (async () => {
    const asset = combined.asset ?? await saveVoiceAnswer(chunks, bridge.key, bridge.sessionId);
    combined.asset = asset;
    await bridge.saveAnswer(asset, transcript, answerCapturedAt);
    if (state.mode === 'opi') opiPrevious = { key: bridge.key, chunks, transcript };
    if (answerChunks === draft) { answerChunks = []; answerBytes = 0; answerTranscript = ''; pendingCombined = undefined; resetTurnCapture(); }
    update({ message: '回答已保存' });
  })().catch(() => { throw new Error('voice_answer_save_failed'); }).finally(() => { saving = undefined; });
  return saving;
}
// Call-progress captions derived from capture/server events; they never outlive the call.
const LIVE_MESSAGES = new Set(['正在连接', '正在聆听', '正在思考', '正在回答', '请作答', '这次没有听清，请再说一次']);
export async function stopVoiceSession(): Promise<boolean> {
  ++startIntent; const stoppingEpoch = ++epoch; turnEnd = undefined;
  const closingSocket = socket, closingAudio = audio, closingPrepared = preparedAudio, closingLease = lease ?? relinquishedLease, dispose = cleanup;
  preparedAudio = undefined; resumeBilling = undefined;
  socket = undefined; lease = undefined; relinquishedLease = undefined; cleanup = undefined;
  update({ recording: false, muted: true, level: 0 });
  let cleanupFailed = false;
  try { closingSocket?.close(); } catch { cleanupFailed = true; }
  try { dispose?.(); } catch { cleanupFailed = true; }
  try { await closingAudio?.stop(); } catch { cleanupFailed = true; }
  try { if (closingPrepared && closingPrepared !== closingAudio) await closingPrepared.stop(); } catch { cleanupFailed = true; }
  try { if (closingLease) await audioManager().release(closingLease); } catch { cleanupFailed = true; }
  // A microphone or audio-session failure must not skip saving an already captured answer.
  try { await finishVoiceAnswer(); opiPrevious = undefined; }
  catch (error) { if (epoch === stoppingEpoch) fail(error); return false; }
  if (epoch !== stoppingEpoch) return !cleanupFailed;
  if (cleanupFailed) { fail(new Error('voice_audio_cleanup_failed')); return false; }
  update({ status: 'idle', muted: false, recording: false, phase: 'listening', errorCause: undefined, ...(LIVE_MESSAGES.has(state.message) ? { message: '' } : {}) }); return true;
}
export async function deactivateVoiceStudySession(sessionId: string) {
  const unbound = deactivateVoiceStudyBridge(sessionId);
  if (!unbound && boundStudySession !== sessionId) return;
  boundStudySession = undefined;
  if (!await stopVoiceSession()) throw new Error('voice_answer_save_failed');
}
async function stopAfterError(error: unknown) { if (await stopVoiceSession()) fail(error); }
export async function toggleVoiceMute() {
  const muted = !state.muted;
  // Keep capture running until its first frame proves readiness. No PCM is sent
  // while connecting; apply the user's mute choice before opening the socket.
  if (state.status === 'connecting') { update({ muted }); return; }
  if (!muted && !lease) { await startVoiceSession(state.mode, resumeBilling); return; }
  audio?.setMuted(muted); update({ muted });
  send({ type: muted ? 'input_audio_mute.commit' : 'input_audio_unmute.commit' });
}
export async function executeVoiceAction(input: StudyVoiceAction, expectedKey = getVoiceStudyBridge()?.key, expectedEpoch = epoch) {
  const assertCurrent = () => { if (expectedEpoch !== epoch || getVoiceStudyBridge()?.key !== expectedKey) throw new Error('voice_stale_action'); };
  assertCurrent();
  const validActions = state.mode === 'practice' ? ['finish_answer','review','next','add_question','free','resume'] : ['finish_answer','review','next'];
  if (!validActions.includes(input.action)) throw new Error('unsupported_action');
  const bridge = getVoiceStudyBridge(); if (!bridge) return '请先打开 OPI 练习题。';
  const savedExamAdvance = () => {
    if (!bridge.advancesOnSave || getVoiceStudyBridge()?.key === expectedKey) return false;
    const next = getVoiceStudyBridge();
    if (expectedEpoch !== epoch || (next && next.sessionId !== bridge.sessionId)) throw new Error('voice_stale_action');
    return true;
  };
  if (input.action === 'finish_answer') {
    if (answerBytes < 12_800 && !saving) return '没有足够长的学生录音，尚未保存回答。';
    await finishVoiceAnswer();
    if (savedExamAdvance()) return '回答已保存，请按更新后的当前题继续。';
    assertCurrent();
    // Practice advances only after durable storage, in the same tool transaction.
    // OPI's explicitly requested next-question behavior remains unchanged.
    if (state.mode !== 'practice') return '已保存学生回答。';
    const result = await bridge.execute({ action: 'next' });
    // Registration follows on the same model turn when the queue runs dry.
    // Keep the stale-turn guard for every transition to a real question.
    const next = getVoiceStudyBridge();
    if (expectedEpoch === epoch && !answerTurn && next?.sessionId === bridge.sessionId && next.awaitingQuestion)
      turnContext = next.key;
    return `已保存学生回答。${result}`;
  }
  await finishVoiceAnswer();
  if (savedExamAdvance()) return '回答已保存，请按更新后的当前题继续。';
  assertCurrent();
  return bridge.execute(input);
}

export async function startVoiceSession(mode: State['mode'], billing?: VoiceBillingQuote) {
  const prepared = preparedAudio; preparedAudio = undefined;
  const stopping = stopVoiceSession(); const intent = startIntent;
  if (!await stopping || intent !== startIntent) { await prepared?.stop(); return; } if (answerBytes >= 12_800) { await prepared?.stop(); fail(new Error('voice_answer_save_failed')); return; } const generation = ++epoch; const owner = getNativeCommerceEnvironmentState();
  resumeBilling = billing;
  update({ status: 'connecting', mode, message: '正在连接', transcript: '', messages: [], level: 0, phase: 'listening', errorCause: undefined });
  seenCalls.clear(); boundStudySession = getVoiceStudyBridge()?.sessionId; turnContext = getVoiceStudyBridge()?.key; latestContext = turnContext; preRoll = []; preRollBytes = 0; resetTurnCapture(); packet = new Uint8Array(0); audio = prepared ?? newVoiceAudio();
  const sessionAudio = audio;
  const endpoint = new VoiceTurnEnd(); turnEnd = endpoint;
  let sessionConnection: WebSocket | undefined;
  let userTurn = 0, teacherTurn = 0, meterAt = 0, teacherAudioPending = false;
  // Server events may arrive before capture is proven (first PCM frame) or after a
  // failure; only a live, connected call may change the visible call phase.
  const setPhase = (patch: Pick<State, 'phase'> & Partial<Pick<State, 'message'>>) => { if (generation === epoch && state.status === 'connected') update(patch); };
  try {
    // Any OS microphone prompt resolves before the call owns the session or watches app state.
    await sessionAudio.requestCapturePermission?.();
    if (generation !== epoch) return;
    const requestedContext = voiceStudyContext((mode !== 'free' ? getVoiceStudyBridge()?.context : scenarioContext) ?? '');
    const practiceReportId = mode === 'practice' ? getVoiceStudyBridge()?.sessionId : undefined;
    const ticket = await apiRequest<{ ticket: string; socketPath: string }>('/v1/voice-study/session', { method: 'POST', headers: { 'Content-Type': 'application/json', [COMMERCE_ENVIRONMENT_HEADER]:owner.environment }, body: JSON.stringify({ voiceConsent: true, ...(billing ? { billingConsent: billing.version, billingPointsPerMinute: billing.pointsPerMinute } : {}), mode, practiceReportId, context: requestedContext }) });
    if (generation !== epoch) return;
    const unregister = audioManager().register('voice', { deactivate: async () => {
      // Manual capture/playback must not race an old tool call or overwrite an unsaved answer.
      // Never release/acquire here: the orchestrator is awaiting this callback in its own queue.
      ++startIntent; const handoffEpoch = ++epoch;
      const handingOffLease = lease;
      if (handingOffLease) relinquishedLease = handingOffLease;
      update({ muted: true, recording: false, message: '正在保存回答并切换到手动操作' });
      if (socket === sessionConnection) socket = undefined;
      let cleanupFailed = false;
      try { sessionConnection?.close(); } catch { cleanupFailed = true; }
      try { await sessionAudio.stop(); } catch { cleanupFailed = true; }
      try {
        await finishVoiceAnswer();
        if (cleanupFailed) throw new Error('voice_audio_cleanup_failed');
      } catch (error) {
        if (epoch === handoffEpoch) fail(error);
        throw error; // Fail closed: retain the lease and PCM so manual capture cannot start.
      }
      opiPrevious = undefined;
      if (lease === handingOffLease) lease = undefined;
      if (epoch === handoffEpoch) update({ status: 'connected', muted: true, recording: false, message: '语音已暂停，点击麦克风恢复' });
    } });
    cleanup = unregister;
    const acquired = await audioManager().acquire('voice', 'voice-study');
    if (generation !== epoch) { unregister(); await audioManager().release(acquired); return; }
    lease = acquired;
    // Transient 'inactive' (system alerts, Control Center) is not leaving the call; background is.
    const app = AppState.addEventListener('change', value => { if (value === 'background') void stopVoiceSession(); });
    const unsubscribe = subscribeNativeCommerceEnvironment(() => { const next = getNativeCommerceEnvironmentState(); if (next.accountId !== owner.accountId || next.environment !== owner.environment || next.status !== 'active') { update({ messages: [], transcript: '', level: 0 }); void stopVoiceSession(); } });
    cleanup = () => { unregister(); app.remove(); unsubscribe(); };
    // Establish capture/output before opening the provider session: greeting can
    // arrive immediately, and must never race native engine startup.
    await sessionAudio.start(base64 => {
          if (generation !== epoch || state.status !== 'connected' || state.muted || sessionConnection?.readyState !== WebSocket.OPEN) return;
          const bytes = decodePcm(base64);
          if (mode === 'practice' && endpoint.observe(pcmLevel(bytes), bytes.length / 32)) {
            send({ type: 'input_audio_buffer.commit' });
            setPhase({ phase: 'thinking', message: '正在思考' });
          }
          if (Date.now() - meterAt >= 100) { meterAt = Date.now(); update({ level: pcmLevel(bytes) }); }
          preRoll.push(bytes); preRollBytes += bytes.length;
          while (preRollBytes > 16_000 && preRoll.length > 1) preRollBytes -= preRoll.shift()!.length;
          if (state.recording && !answerTurn?.completed && answerBytes < 16000 * 2 * 120) { answerChunks.push(bytes); answerBytes += bytes.length; } else if (state.recording && !answerTurn?.completed) { update({ recording: false, message: '单次回答已达两分钟，请结束回答并保存。' }); send({ type: 'input_audio_buffer.commit' }); }
          const combined = new Uint8Array(packet.length + bytes.length); combined.set(packet); combined.set(bytes, packet.length);
          let offset = 0; while (combined.length - offset >= 640) { if (sessionConnection.bufferedAmount > 128_000) { void stopAfterError(new Error('voice_backpressure')); return; } send({ type: 'input_audio_buffer.append', audio: encodePcm(combined.slice(offset, offset + 640)) }); offset += 640; }
          packet = combined.slice(offset);
        }, error => { if (generation === epoch) void stopAfterError(error); });
    if (generation !== epoch) return;
    sessionAudio.setMuted(state.muted);
    const url = `${getApiBaseUrl()?.replace(/^http/, 'ws')}${ticket.socketPath}`;
    const connection = new WebSocket(url, [`icao-ticket.${ticket.ticket}`]); socket = sessionConnection = connection;
    connection.onmessage = event => {
      if (generation !== epoch) return;
      let payload: Record<string, unknown>; try { payload = JSON.parse(String(event.data)); } catch { return; }
      if (payload.type === 'session.created') {
        if (typeof payload.opening_text === 'string' && payload.opening_text.trim()) {
          update({ messages: updateConversation(state.messages, `opening-${generation}`, 'teacher', payload.opening_text) });
        }
        update({ status: 'connected', errorCause: undefined, ...(teacherAudioPending ? { phase: 'speaking', message: '正在回答' } : { phase: 'listening', message: '正在聆听' }) });
        sessionAudio.setMuted(state.muted);
        if (state.muted) send({ type: 'input_audio_mute.commit' });
        const currentContext = voiceStudyContext((mode !== 'free' ? getVoiceStudyBridge()?.context : scenarioContext) ?? '');
        if (currentContext !== requestedContext) send({ type: 'study.context', context: currentContext });
      }
      if (payload.type === 'response.output_audio.delta') { teacherAudioPending = true; setPhase({ phase: 'speaking', message: '正在回答' }); const value = payload.delta ?? payload.audio; if (typeof value === 'string') void sessionAudio.play(value).catch(error => { if (generation === epoch) void stopAfterError(error); }); }
      if (payload.type === 'conversation.item.input_audio_transcription.started') {
        if (typeof payload.item_id === 'string' && payload.item_id === answerTurn?.id) return;
        endpoint.start();
        userTurn += 1; setPhase({ phase: 'listening', message: '正在聆听' });
        const overlappingResponse = Boolean(answerTurn && !answerTurn.resolved);
        turnContext = getVoiceStudyBridge()?.key; void sessionAudio.clearOutput();
        if (state.recording && answerTurn?.completed) { answerChunks.push(...preRoll); answerBytes += preRollBytes; }
        if (mode !== 'free' && !state.recording && !saving && answerBytes < 12_800 && getVoiceStudyBridge()) beginAnswer(true);
        // Keep the prior completed answer separate from this utterance until its intent is known.
        const retryingDraft = pendingCombined?.draft === answerChunks;
        answerTurn = { id: typeof payload.item_id === 'string' ? payload.item_id : undefined, beforeCount: retryingDraft ? answerChunks.length : completedChunkCount, beforeBytes: retryingDraft ? answerBytes : completedBytes, beforeTranscript: answerTranscript, decision: 'pending', completed: false, resolved: false, ambiguous: overlappingResponse };
      }
      if (payload.type === 'conversation.item.input_audio_transcription.delta') {
        const text = String(payload.transcript ?? payload.text ?? payload.delta ?? '');
        // Seeduplex ASR delta is a revisable whole-turn hypothesis, unlike output text tokens.
        if (answerTurn?.id && payload.item_id !== answerTurn.id || answerTurn?.completed) return;
        update({ messages: updateConversation(state.messages, String(payload.item_id ?? `user-${userTurn}`), 'you', text) });
      }
      if ((payload.type === 'response.output_text.delta' || payload.type === 'response.output_text.done') && (typeof payload.text === 'string' || typeof payload.delta === 'string')) {
        const text = String(payload.text ?? payload.delta ?? '');
        update({ messages: updateConversation(state.messages, String(payload.item_id ?? `teacher-${teacherTurn}`), 'teacher', text, payload.type === 'response.output_text.delta') }); setPhase({ phase: 'speaking' });
      }
      if (mode === 'practice' && payload.type === 'response.output_text.done' && typeof payload.text === 'string') void getVoiceStudyBridge()?.onTeacherReply?.(payload.text).catch(() => update({message:'答疑暂未保存，请重试。'}));
      if (payload.type === 'response.output_audio.done' || payload.type === 'response.canceled') { teacherAudioPending = false; setPhase({ phase: 'listening', message: '正在聆听' }); }
      if (payload.type === 'conversation.item.input_audio_transcription.completed') {
        if (answerTurn?.id && payload.item_id !== answerTurn.id) return;
        const text = String(payload.transcript ?? payload.text ?? ''); update({ transcript: text, messages: updateConversation(state.messages, String(payload.item_id ?? `user-${userTurn}`), 'you', text) }); setPhase({ phase: 'thinking', message: '正在思考' });
        endpoint.complete();
        if (answerTurn) answerTurn.completed = true;
        preRoll = []; preRollBytes = 0;
        if (state.recording && answerTurn?.decision !== 'command') {
          answerTranscript = [answerTurn?.beforeTranscript, text].filter(Boolean).join('\n');
          completedChunkCount = answerChunks.length; completedBytes = answerBytes;
        }
      }
      if (payload.type === 'response.function_call_arguments.done' && Array.isArray(payload.items)) for (const call of payload.items) {
        if (call?.name !== 'study_action' || typeof call.call_id !== 'string' || seenCalls.has(call.call_id)) continue;
        seenCalls.add(call.call_id);
        const contextAtTurn = turnContext, currentTurn = answerTurn;
        void (async () => {
          let result: string;
          try {
            const input = JSON.parse(call.arguments) as StudyVoiceAction & { utteranceKind?: 'answer' | 'command' };
            result = await actionQueue.run(() => generation === epoch && contextAtTurn === getVoiceStudyBridge()?.key && (currentTurn === answerTurn || (!answerTurn && currentTurn?.decision === 'answer')), () => {
              if (currentTurn?.ambiguous) { update({ message: '刚才的语音有重叠，请再说一次操作。' }); throw new Error('voice_ambiguous_turn'); }
              if (!input.utteranceKind && ['finish_answer', 'review'].includes(input.action) && currentTurn && currentTurn.decision !== 'answer') { currentTurn.decision = 'unknown'; throw new Error('voice_utterance_kind_required'); }
              if (input.utteranceKind === 'answer') { if (currentTurn) currentTurn.decision = 'answer'; }
              else if (['finish_answer','review','next','add_question','free','resume'].includes(input.action)) discardCommandTurn(currentTurn);
              return executeVoiceAction(input, contextAtTurn, generation).then(result => { if (currentTurn) currentTurn.resolved = true; return result; });
            });
          }
          catch { result = '操作未完成，页面保留原状态，请学生重试。'; }
          if (generation === epoch) send(toolResultEvent(call.call_id, voiceToolResultText(result, getVoiceStudyBridge()?.context, call.call_id)));
        })();
      }
      if (payload.type === 'response.done') {
        teacherTurn += 1;
        const completedTurn = answerTurn;
        // Tool intent is queued first; do not race it by saving the command as an answer.
        void actionQueue.run(() => generation === epoch && completedTurn === answerTurn, async () => {
          if (completedTurn) completedTurn.resolved = true;
          if (!completedTurn?.ambiguous && completedTurn?.decision !== 'command' && completedTurn?.decision !== 'unknown' && state.recording && answerTranscript) await finishVoiceAnswer();
        }).catch(error => { if (error?.message !== 'voice_stale_action') fail(error); });
      }
      if (payload.type === 'conversation.item.input_audio_transcription.failed') { endpoint.complete(); setPhase({ message: '这次没有听清，请再说一次', phase: 'listening' }); }
      if (payload.type === 'error') void stopAfterError(new Error('voice_provider_error'));
    };
    connection.onclose = () => { if (generation === epoch) void stopAfterError(new Error('voice_connection_closed')); };
    connection.onerror = () => { if (generation === epoch) void stopAfterError(new Error('voice_connection_failed')); };
  } catch (error) { if (generation === epoch) await stopAfterError(error); }
}

// A finished call still contains private captions; account changes clear those too.
let conversationOwner = getNativeCommerceEnvironmentState();
subscribeNativeCommerceEnvironment(() => {
 const next = getNativeCommerceEnvironmentState();
 if(next.accountId!==conversationOwner.accountId||next.generation!==conversationOwner.generation||next.status!=='active') {
  update({messages:[],transcript:'',level:0,message:''});
  if(state.status==='connected'||state.status==='connecting')void stopVoiceSession();
 }
 conversationOwner=next;
});
export function clearVoiceConversation(){update({messages:[],transcript:'',message:'',errorCause:undefined});}
