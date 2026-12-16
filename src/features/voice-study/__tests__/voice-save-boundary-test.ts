import { bindVoiceStudyBridge } from '../study-bridge';
import { deactivateVoiceStudySession, executeVoiceAction, finishVoiceAnswer, completeVoiceUtterance, startVoiceSession, stopVoiceSession, voiceSnapshot, voiceToolResultText, voiceStudyContext } from '../voice-session';
const mockSave = jest.fn();
const mockStart = jest.fn();
const mockStop = jest.fn(async () => undefined);
const mockPlay = jest.fn(async () => undefined);
const mockPersistAnswer = jest.fn(async (_asset: unknown, _transcript: string) => undefined);
const mockAudio = { start: mockStart, stop: mockStop, play: mockPlay, clearOutput: jest.fn(async () => undefined), setMuted: jest.fn() };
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
  await startVoiceSession('opi'); socket.onmessage?.({ data: JSON.stringify({ type: 'session.created' }) }); await Promise.resolve(); await Promise.resolve();
  socket.onmessage?.({ data: JSON.stringify({ type: 'conversation.item.input_audio_transcription.started', item_id: 'setup' }) }); pcm(btoa(String.fromCharCode(...new Uint8Array(16_000))));
  socket.onmessage?.({ data: JSON.stringify({ type: 'response.done' }) });
  for (let index = 0; index < 20; index++) await Promise.resolve();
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
it('does not review over an unsaved answer', async () => {
  mockPlay.mockClear(); mockSave.mockRejectedValueOnce(new Error('disk-full'));
  await expect(executeVoiceAction({ action: 'review' })).rejects.toThrow('voice_answer_save_failed');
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
  const opening = startVoiceSession('opi');
  for (let index = 0; index < 20 && !resolveTicket; index++) await Promise.resolve();
  expect(resolveTicket).toBeDefined(); const count = mockStart.mock.calls.length;
  await stopVoiceSession(); resolveTicket({ ticket: 'late', socketPath: '/socket' }); await opening;
  expect(mockStart).toHaveBeenCalledTimes(count); expect(voiceSnapshot().status).toBe('idle');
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

const receive = (event: object) => socket.onmessage?.({ data: JSON.stringify(event) });
const settleTools = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const speak = (id: string, text: string) => {
  receive({ type: 'conversation.item.input_audio_transcription.started', item_id: id });
  pcm(btoa(String.fromCharCode(...new Uint8Array(16_000))));
  receive({ type: 'conversation.item.input_audio_transcription.completed', item_id: id, text });
};
const tool = (action: string, utteranceKind?: string, callId = action) => ({ name: 'study_action', call_id: callId, arguments: JSON.stringify({ action, utteranceKind }) });
it.each(['opi'] as const)('does not save a next command as a %s answer', async mode => {
  mockSave.mockResolvedValue({ id: 'setup' }); await stopVoiceSession(); mockSave.mockClear(); mockPersistAnswer.mockClear();
  await startVoiceSession(mode); receive({ type: 'session.created' }); await settleTools();
  speak('command', '下一题');
  receive({ type: 'response.function_call_arguments.done', items: [tool('next', 'command')] });
  receive({ type: 'response.done' }); await settleTools();
  expect(mockSave).not.toHaveBeenCalled(); expect(mockPersistAnswer).not.toHaveBeenCalled(); expect(navigate).toHaveBeenCalledTimes(1);
});
it('keeps the genuine answer and supports finish then review in one provider batch', async () => {
  mockSave.mockResolvedValue({ id: 'answer' });
  speak('answer', 'Our instruments indicate excessive high cabin altitude.');
  receive({ type: 'response.function_call_arguments.done', items: [tool('finish_answer', 'answer'), tool('review', 'answer')] });
  receive({ type: 'response.done' }); await settleTools();
  expect(mockPersistAnswer).toHaveBeenCalledTimes(1);
  expect(mockPersistAnswer).toHaveBeenCalledWith(expect.anything(), 'Our instruments indicate excessive high cabin altitude.', expect.any(String));
  expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ action: 'review' }));
});
it('a finish-recording command does not become the answer and missing classification preserves an unresolved draft', async () => {
  speak('command', '结束录音');
  receive({ type: 'response.function_call_arguments.done', items: [tool('finish_answer', 'command')] });
  receive({ type: 'response.done' }); await settleTools(); expect(mockSave).not.toHaveBeenCalled();
  speak('unknown', 'Please evaluate this answer.');
  receive({ type: 'response.function_call_arguments.done', items: [tool('finish_answer', undefined, 'legacy-finish')] });
  receive({ type: 'response.done' }); await settleTools(); expect(mockSave).not.toHaveBeenCalled();
});
it('preserves a failed raw draft when a subsequent spoken retry is classified as a command', async () => {
  mockSave.mockRejectedValueOnce(new Error('disk-full'));
  await expect(executeVoiceAction({ action: 'next' })).rejects.toThrow('voice_answer_save_failed');
  const originalChunks = mockSave.mock.calls[0][0];
  speak('retry', '下一题'); mockSave.mockResolvedValue({ id: 'retried' });
  receive({ type: 'response.function_call_arguments.done', items: [tool('next', 'command')] }); await settleTools();
  expect(mockSave.mock.calls[1][0]).toBe(originalChunks); expect(navigate).toHaveBeenCalledTimes(1);
});
it('ignores a late completed transcript from an older utterance', async () => {
  speak('old', 'old text');
  receive({ type: 'conversation.item.input_audio_transcription.started', item_id: 'new' });
  receive({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'old', text: 'late old text' });
  expect(voiceSnapshot().transcript).not.toBe('late old text');
  receive({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'new', text: 'current text' });
  expect(voiceSnapshot().transcript).toBe('current text');
});

it('does not attribute an unlabelled late tool to a newer overlapping utterance', async () => {
  speak('first', '第一句'); speak('second', '第二句');
  receive({ type: 'response.function_call_arguments.done', items: [tool('next', 'command')] });
  receive({ type: 'response.done' }); await settleTools();
  expect(navigate).not.toHaveBeenCalled(); expect(mockSave).not.toHaveBeenCalled();
  expect(voiceSnapshot().message).toContain('再说一次');
});

it('does not save the OPI greeting or waiting silence as a student answer', async () => {
  mockSave.mockResolvedValue({ id: 'setup' }); await stopVoiceSession(); mockSave.mockClear(); mockPersistAnswer.mockClear();
  await startVoiceSession('opi'); receive({ type: 'session.created' }); await settleTools();
  pcm(btoa(String.fromCharCode(...new Uint8Array(16_000)))); receive({ type: 'response.done' }); await settleTools();
  await stopVoiceSession(); expect(mockSave).not.toHaveBeenCalled(); expect(mockPersistAnswer).not.toHaveBeenCalled();
});

it('budgets tool replies by encoded JSON length and preserves the full score before context', () => {
  const result = '真实评分。'.repeat(1000);
  const current = JSON.stringify({ current: 4, total: 900, title: '九百句', question: '航空原文'.repeat(10_000), reference: 'reference'.repeat(1000) });
  const encoded = voiceToolResultText(result, current);
  expect(encoded.length).toBeLessThanOrEqual(24_000);
  const reply = JSON.parse(encoded); expect(reply.result).toBe(result); expect(reply.currentTruncated).toBe(true);
  expect(JSON.parse(reply.current)).toEqual(expect.objectContaining({ current: 4, total: 900, title: '九百句' }));
});
it('keeps escaped context valid and explicitly bounds exceptionally large escaped results', () => {
  const result = '\u0000"\\\n'.repeat(7000);
  const encoded = voiceToolResultText(result, JSON.stringify({ current: 1, question: 'long' }));
  expect(encoded.length).toBeLessThanOrEqual(24_000);
  const reply = JSON.parse(encoded); expect(reply.resultTruncated).toBe(true); expect(result.startsWith(reply.result)).toBe(true);
  const contextReply = voiceToolResultText('已评分', JSON.stringify({ current: 2, total: 900, question: '\u0000"\\\n'.repeat(7000) }));
  expect(contextReply.length).toBeLessThanOrEqual(24_000); expect(() => JSON.parse(JSON.parse(contextReply).current)).not.toThrow();
});
it('keeps ordinary replies intact and handles oversized plain-text context safely', () => {
  expect(JSON.parse(voiceToolResultText('已完成', '{"current":1}'))).toEqual({ result: '已完成', current: '{"current":1}' });
  const encoded = voiceToolResultText('已评分', 'plain context'.repeat(10_000));
  expect(encoded.length).toBeLessThanOrEqual(24_000); expect(JSON.parse(encoded).result).toBe('已评分');
});

it.each(['评分'.repeat(3000), '"'.repeat(6000)])('bounds the full UTF-8 websocket frame and preserves a 6000-character score', result => {
  const callId = '\u0000'.repeat(200);
  const text = voiceToolResultText(result, JSON.stringify({ current: 4, total: 900, title: '航空题目', question: '中文"\\'.repeat(7000) }), callId);
  const wire = JSON.stringify({ type: 'conversation.item.create', items: [{ role: 'tool', call_id: callId, content: [{ type: 'input_text', text }] }] });
  expect(text.length).toBeLessThanOrEqual(24_000);
  expect(new TextEncoder().encode(wire).byteLength).toBeLessThan(40_000);
  const reply = JSON.parse(JSON.parse(wire).items[0].content[0].text);
  expect(reply.result).toBe(result);
  expect(JSON.parse(reply.current)).toEqual(expect.objectContaining({ current: 4, total: 900 }));
});

it('budgets study.context with the same valid-JSON field priority and full UTF-8 wire limit', () => {
  const context = voiceStudyContext(JSON.stringify({ current: 6, total: 900, title: '九百句', question: '中文"\\'.repeat(10_000), reference: '航空参考'.repeat(5000) }));
  const wire = JSON.stringify({ type: 'study.context', context });
  expect(context.length).toBeLessThanOrEqual(24_000);
  expect(new TextEncoder().encode(wire).byteLength).toBeLessThan(40_000);
  expect(JSON.parse(context)).toEqual(expect.objectContaining({ current: 6, total: 900, title: '九百句', truncated: true }));
});

it('replaces Seeduplex whole-utterance hypotheses and ignores late interim updates after completion', async () => {
  receive({ type: 'conversation.item.input_audio_transcription.started', item_id: 'hypothesis' });
  for (const delta of ['i', 'i think', 'i think hot weather', 'I think hot weather is favorable.', 'i think hot weather is favorable']) {
    receive({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'hypothesis', delta });
    expect(voiceSnapshot().messages.find(m => m.id === 'hypothesis')?.text).toBe(delta);
  }
  receive({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'hypothesis', text: 'I think hot weather is favorable.' });
  receive({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'hypothesis', delta: 'late interim' });
  expect(voiceSnapshot().messages.find(m => m.id === 'hypothesis')?.text).toBe('I think hot weather is favorable.');
});
it('practice submits once after sustained silence, preserves short pauses, and waits for final transcription before storing', async () => {
  mockSave.mockResolvedValue({ id: 'setup' }); await stopVoiceSession(); mockSave.mockClear(); mockPersistAnswer.mockClear();
  await startVoiceSession('practice'); receive({ type: 'session.created' }); await settleTools();
  const silence = btoa(String.fromCharCode(...new Uint8Array(640)));
  const speech = btoa(String.fromCharCode(...new Uint8Array(640).fill(32)));
  const commits = () => socket.send.mock.calls.map(([x]) => JSON.parse(x)).filter(e => e.type === 'input_audio_buffer.commit');
  for (let i = 0; i < 100; i++) pcm(silence);
  expect(commits()).toHaveLength(0);
  receive({ type: 'conversation.item.input_audio_transcription.started', item_id: 'answer' });
  pcm(speech); for (let i = 0; i < 60; i++) pcm(silence); pcm(speech);
  expect(commits()).toHaveLength(0);
  for (let i = 0; i < 100; i++) pcm(silence);
  completeVoiceUtterance(); expect(commits()).toHaveLength(1);
  expect(mockPersistAnswer).not.toHaveBeenCalled();
  receive({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'answer', text: 'Yes, it is.' });
  receive({ type: 'response.function_call_arguments.done', items: [tool('finish_answer', 'answer')] });
  await settleTools();
  expect(mockPersistAnswer).toHaveBeenCalledWith(expect.anything(), 'Yes, it is.', expect.any(String));
  expect(navigate).toHaveBeenCalledTimes(1);
  expect(navigate).toHaveBeenCalledWith({action:'next'});
});
it('practice does not advance on a failed save, and advances exactly once after a successful retry', async () => {
  mockSave.mockResolvedValue({ id: 'setup' }); await stopVoiceSession(); mockSave.mockClear();
  await startVoiceSession('practice'); receive({ type: 'session.created' }); await settleTools();
  speak('answer', 'My answer.'); mockSave.mockRejectedValueOnce(new Error('disk-full'));
  await expect(executeVoiceAction({action:'finish_answer'})).rejects.toThrow('voice_answer_save_failed');
  expect(navigate).not.toHaveBeenCalled(); mockSave.mockResolvedValue({id:'saved'});
  await executeVoiceAction({action:'finish_answer'});
  await executeVoiceAction({action:'finish_answer'});
  expect(navigate).toHaveBeenCalledTimes(1);
});

it('accepts an atomic exam save and does not mistake its new bridge for a stale action or skip another question', async () => {
  mockSave.mockResolvedValue({ id: 'setup' }); await stopVoiceSession(); mockSave.mockClear();
  const nextBridge = { key: 'exam:q2', sessionId: 'exam', context: '{"mode":"exam","current":2}', advancesOnSave: true, saveAnswer: mockPersistAnswer, execute: navigate };
  unbind = bindVoiceStudyBridge({ ...nextBridge, key: 'exam:q1', context: '{"mode":"exam","current":1}' });
  mockPersistAnswer.mockImplementation(async () => { unbind = bindVoiceStudyBridge(nextBridge); });
  await startVoiceSession('practice'); receive({ type: 'session.created' }); await settleTools();
  speak('exam-answer', 'My first answer.'); mockSave.mockResolvedValue({ id: 'saved' });
  await expect(executeVoiceAction({ action: 'finish_answer' })).resolves.toContain('回答已保存');
  expect(navigate).not.toHaveBeenCalled();
  expect(mockPersistAnswer).toHaveBeenCalledTimes(2); // setup answer + this exam answer
});

it('allows one same-turn question registration after a depleted practice queue, never another answer', async () => {
  mockSave.mockResolvedValue({ id: 'saved' });
  await stopVoiceSession();
  mockSave.mockClear();
  const register = jest.fn(async () => 'registered');
  const next = jest.fn(async () => {
    unbind = bindVoiceStudyBridge({
      key: 'topics:free', sessionId: 'topics', context: '{"question":""}',
      awaitingQuestion: true, saveAnswer: mockPersistAnswer, execute: register,
    });
    return 'next';
  });
  unbind = bindVoiceStudyBridge({
    key: 'topics:q1', sessionId: 'topics', context: '{"question":"Why?"}',
    saveAnswer: mockPersistAnswer, execute: next,
  });
  await startVoiceSession('practice');
  receive({ type: 'session.created' });
  await settleTools();
  speak('answer', 'My answer.');
  receive({ type: 'response.function_call_arguments.done', items: [tool('finish_answer', 'answer')] });
  await settleTools();
  expect(next).toHaveBeenCalledWith({ action: 'next' });
  receive({ type: 'response.function_call_arguments.done', items: [tool('add_question', 'command')] });
  await settleTools();
  expect(register).toHaveBeenCalledWith(expect.objectContaining({ action: 'add_question' }));
  expect(mockSave).toHaveBeenCalledTimes(1);
});
