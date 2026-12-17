import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert, StyleSheet } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { PracticeScreen } from '../practice/PracticeScreen';
import { prepareVoiceSessionAudio, startVoiceSession, stopVoiceSession } from '../voice-session';
import { hasAiConsent, acceptAiConsent } from '@/features/ai/ai-client.native';
import * as api from '../practice/client';
import { examQuestions, practiceSelection } from '../practice/catalog';

let mockDataEnvironment = 'testing';
const mockPolicyRequest = jest.fn();
jest.mock('@/config/data-environment', () => ({ get DATA_ENVIRONMENT() { return mockDataEnvironment; } }));
jest.mock('@/platform/api-client', () => ({ apiRequest: (...args: unknown[]) => mockPolicyRequest(...args) }));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn(), useRouter: () => mockRouter }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'opening-question' }));
const mockRouter={back:jest.fn(),canGoBack:jest.fn(()=>false),push:jest.fn(),replace:jest.fn()};
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => mockRouter }));
const mockOwner = { status: 'active', accountId: 'account', generation: 1, environment: 'production' };
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({
  getNativeCommerceEnvironmentState: () => mockOwner, subscribeNativeCommerceEnvironment: () => () => {},
}));
jest.mock('@/features/sync/learning-sync.native', () => ({
  captureLearningWriteContext: () => ({}), assertLearningWriteContext: jest.fn(),
}));
jest.mock('@/features/learning-collaboration/client', () => ({ captureCollaborationOwner: () => () => undefined }));
jest.mock('@/features/learning-collaboration/SharedQuestionView', () => ({ SharedMaterial: () => null }));
jest.mock('../practice/PracticeRoundWidget', () => ({ PracticeRoundWidget: ({ onPress }: { onPress: () => void }) => { const { Button } = jest.requireActual('@/components/ui'); return <Button accessibilityLabel="本轮记录" onPress={onPress}>本轮</Button>; } }));
jest.mock('../practice/PracticeRecorder', () => ({ PracticeRecorder: () => null }));
jest.mock('../practice/PracticeReportView', () => ({ PracticeReportView: () => null }));
jest.mock('../practice/PracticeSummary', () => ({ PracticeSummary: () => null }));
jest.mock('@/components/navigation/useLocalBack', () => ({ useLocalBack: jest.fn() }));
jest.mock('@/features/profile/AiAllowanceCard.native', () => ({ AiAllowanceCard: () => null }));
jest.mock('../practice/catalog', () => ({
  practiceCategories: () => [{ id: 'weather', name: '气象' }, { id: 'systems', name: '飞机系统' }],
  practiceSelection: jest.fn(), EXAM_DRAW_CANCELLED: 'exam_draw_cancelled', examQuestions: jest.fn(), practiceScope: jest.fn() }));
jest.mock('../practice/PracticeChooser', () => ({ PracticeChooser: ({ onAdd }: { onAdd: (q: unknown[]) => Promise<void> }) => {
  const { Button } = jest.requireActual('@/components/ui');
  return <Button onPress={() => { void onAdd([{ id: 'selected', text: 'Selected question?', kind: 'practice', category: 'OPI' }]); }}>加入题目</Button>;
} }));
const mockVoice = { status: 'idle', muted: false, mode: 'practice', message: '', transcript: '', recording: false, messages: [] as {id:string;role:'teacher'|'you';text:string}[], level: 0, phase: 'listening', errorCause: undefined as unknown };
jest.mock('../voice-session', () => ({
  subscribeVoiceSession: () => () => {}, voiceSnapshot: () => mockVoice, conversationSnapshot: () => mockVoice,
  clearVoiceConversation: jest.fn(), prepareVoiceSessionAudio: jest.fn(async () => undefined),
  startVoiceSession: jest.fn(async () => undefined), stopVoiceSession: jest.fn(async () => { mockVoice.status = 'idle'; return true; }),
  toggleVoiceMute: jest.fn(), interruptVoiceResponse: jest.fn(), completeVoiceUtterance: jest.fn(),
}));
jest.mock('@/features/ai/ai-client.native', () => ({ hasAiConsent: jest.fn(), acceptAiConsent: jest.fn(async () => undefined) }));
jest.mock('../practice/client', () => ({ listPracticeReports: jest.fn(async () => []), getPracticeReport: jest.fn(), deletePracticeReport: jest.fn(), createPracticeReport: jest.fn(), savePracticeReport: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context/jest/mock').default, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
beforeEach(() => {
  jest.clearAllMocks(); mockVoice.status = 'idle'; mockVoice.message = ''; mockVoice.messages = []; mockVoice.errorCause = undefined; mockDataEnvironment = 'testing';
  mockPolicyRequest.mockResolvedValue({ metered: true, pointsPerMinute: 30, version: 'voice-points-v1', ruleVersion: 'current' });
  jest.mocked(hasAiConsent).mockResolvedValue(true);
  jest.mocked(api.createPracticeReport).mockImplementation(async (level, mode, questions = []) => ({
    id: 'report', revision: 1, title: '口语对练', level, mode, questions, attempts: [], createdAt: '', updatedAt: '',
  }));
  jest.mocked(api.savePracticeReport).mockImplementation(async r => ({ ...r, revision: r.revision + 1 }));
});
async function ready() {
  const screen = await render(<PracticeScreen />);
  await waitFor(() => expect(screen.getByLabelText('开始练习').props.accessibilityState?.disabled).not.toBe(true));
  return screen;
}
it('starts with the dedicated start button after existing consent, without choosing a mode or opening records', async () => {
  const screen = await ready();
  expect(screen.getByRole('button', {name:'自由聊'}).props.accessibilityState.selected).toBe(true);
  expect(api.createPracticeReport).not.toHaveBeenCalled();
  expect(prepareVoiceSessionAudio).not.toHaveBeenCalled();
  expect(screen.queryByText('自由练习')).toBeNull();
  expect(screen.queryByLabelText('结束本轮')).toBeNull();
  expect(screen.queryByText(/本轮记录/)).toBeNull();
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledWith('practice', expect.objectContaining({ metered: false, pointsPerMinute: 0 })));
  expect(screen.queryByText('同意并开始')).toBeNull();
  expect(acceptAiConsent).not.toHaveBeenCalled();
  expect(api.savePracticeReport).toHaveBeenCalledWith(expect.objectContaining({ currentId: 'opening-question' }));
});
it('still requests first-time consent before starting capture', async () => {
  jest.mocked(hasAiConsent).mockResolvedValue(false);
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(screen.getByText('同意并开始')).toBeTruthy());
  expect(startVoiceSession).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('同意并开始'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledTimes(1));
  expect(acceptAiConsent).toHaveBeenCalledTimes(1);
});
it('selecting questions during a call leaves audio running and returns to the conversation', async () => {
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledTimes(1));
  mockVoice.status = 'connected';
  await screen.rerender(<PracticeScreen />);
  const stopped = jest.mocked(stopVoiceSession).mock.calls.length;
  await fireEvent(screen.getByTestId('practice-page'), 'layout', { nativeEvent: { layout: { width: 390, height: 844 } } });
  await fireEvent.press(screen.getByLabelText('本轮记录'));
  await fireEvent.press(screen.getByLabelText('添加题目'));
  await fireEvent.press(screen.getByText('加入题目'));
  await waitFor(() => expect(screen.queryByText('加入题目')).toBeNull());
  expect(stopVoiceSession).toHaveBeenCalledTimes(stopped);
  await fireEvent.press(screen.getByLabelText('收起本轮记录'));
  expect(api.savePracticeReport).toHaveBeenLastCalledWith(expect.objectContaining({
    currentId: 'opening-question', questions: expect.arrayContaining([expect.objectContaining({ id: 'selected' })]),
  }));
  await fireEvent.press(screen.getByLabelText('结束本轮'));
  await waitFor(() => expect(screen.getByText('对练报告')).toBeTruthy());
  expect(screen.queryByText('选题')).toBeNull();
  expect(screen.queryByText(/本轮记录/)).toBeNull();
});

it('has a real fallback for direct-entry back, and hides unused image controls',async()=>{
 const screen=await ready();
 expect(screen.getByText('开始模考')).toBeTruthy();expect(screen.queryByLabelText('显示题目图片')).toBeNull();
 await fireEvent.press(screen.getByLabelText('返回'));
 await waitFor(()=>expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)'));
 await fireEvent.press(screen.getByLabelText('返回'));
 expect(mockRouter.replace).toHaveBeenCalledTimes(1);
 expect(mockRouter.back).not.toHaveBeenCalled();
});
it('returns from the finished report to one-tap practice without a router back action',async()=>{
 const screen=await ready();await fireEvent.press(screen.getByLabelText('开始练习'));
 await waitFor(()=>expect(startVoiceSession).toHaveBeenCalled());
 mockVoice.status='connected';await screen.rerender(<PracticeScreen />);
 await fireEvent.press(screen.getByLabelText('结束本轮'));
 await waitFor(()=>expect(screen.getByText('对练报告')).toBeTruthy());
 mockVoice.status='idle';
 await fireEvent.press(screen.getByLabelText('返回'));
 await waitFor(()=>expect(screen.getByText('开始自由练习')).toBeTruthy());
 expect(mockRouter.back).not.toHaveBeenCalled();expect(mockRouter.replace).not.toHaveBeenCalled();
});

const examPool = Array.from({ length: 10 }, (_, i) => ({ id: `opi/c/t/${i}`, text: `Exam question ${i}?`, kind: 'practice', category: 'OPI' }));
function pendingDraw() {
  let resolve!: (value: unknown) => void, reject!: (error: Error) => void;
  jest.mocked(examQuestions).mockImplementationOnce((_random, signal) => new Promise((res, rej) => {
    resolve = res; reject = rej;
    signal?.addEventListener('abort', () => rej(new Error('exam_draw_cancelled')));
  }) as never);
  return { resolve: (v: unknown) => resolve(v), reject: (e: Error) => reject(e) };
}
const examCreated = () => jest.mocked(api.createPracticeReport).mock.calls.some(call => call[1] === 'exam');
it('a slow exam draw can be cancelled: the sheet closes, nothing is created and the screen is usable', async () => {
  pendingDraw();
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始模考'));
  await fireEvent.press(screen.getByText('抽题并开始计时'));
  await waitFor(() => expect(screen.getByText('正在抽题…')).toBeTruthy());
  await fireEvent.press(screen.getByText('取消抽题'));
  await waitFor(() => expect(screen.getByLabelText('开始练习').props.accessibilityState?.disabled).not.toBe(true));
  expect(screen.queryByText('15 分钟 OPI 模拟考试')).toBeNull();
  expect(screen.queryByText('exam_draw_cancelled')).toBeNull();
  expect(examCreated()).toBe(false);
});
it('leaving during the draw never creates a hidden exam', async () => {
  const draw = pendingDraw();
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始模考'));
  await fireEvent.press(screen.getByText('抽题并开始计时'));
  await waitFor(() => expect(examQuestions).toHaveBeenCalled());
  const signal = jest.mocked(examQuestions).mock.calls[0][1]!;
  await screen.unmount();
  expect(signal.aborted).toBe(true);
  draw.resolve(examPool);
  for (let i = 0; i < 20; i++) await Promise.resolve();
  expect(examCreated()).toBe(false);
});
it('a failed draw shows its error and a retry starts the exam', async () => {
  jest.mocked(examQuestions).mockRejectedValueOnce(new Error('当前可用 OPI 题目不足十道，暂不能开始模考'));
  jest.mocked(examQuestions).mockResolvedValueOnce(examPool as never);
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始模考'));
  await fireEvent.press(screen.getByText('抽题并开始计时'));
  await waitFor(() => expect(screen.getAllByText('当前可用 OPI 题目不足十道，暂不能开始模考').length).toBeGreaterThan(0));
  await fireEvent.press(screen.getByText('抽题并开始计时'));
  await waitFor(() => expect(examCreated()).toBe(true));
  await waitFor(() => expect(screen.getByText('同意并开始')).toBeTruthy());
});
it('cancel while the current answer is still being saved withdraws the exam before any draw', async () => {
  let saved!: (value: boolean) => void;
  const screen = await ready();
  jest.mocked(stopVoiceSession).mockImplementationOnce(() => new Promise<boolean>(resolve => { saved = resolve; }));
  await fireEvent.press(screen.getByLabelText('开始模考'));
  await fireEvent.press(screen.getByText('抽题并开始计时'));
  await waitFor(() => expect(saved).toBeDefined());
  await fireEvent.press(screen.getByText('取消抽题'));
  expect(screen.queryByText('15 分钟 OPI 模拟考试')).toBeNull();
  saved(true);
  await waitFor(() => expect(screen.getByLabelText('开始练习').props.accessibilityState?.disabled).not.toBe(true));
  expect(examQuestions).not.toHaveBeenCalled();
  expect(examCreated()).toBe(false);
});
it('sending create is the commit point: no cancel control, and the consent step follows', async () => {
  let created!: () => void;
  jest.mocked(examQuestions).mockResolvedValueOnce(examPool as never);
  jest.mocked(api.createPracticeReport).mockImplementationOnce((level, mode, questions = []) => new Promise(resolve => {
    created = () => resolve({ id: 'exam', revision: 1, title: '模拟考试', level, mode, questions, attempts: [], createdAt: '', updatedAt: '' } as never);
  }));
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始模考'));
  await fireEvent.press(screen.getByText('抽题并开始计时'));
  await waitFor(() => expect(screen.getByText('正在创建模考…')).toBeTruthy());
  expect(screen.queryByText('取消抽题')).toBeNull();
  created();
  await waitFor(() => expect(screen.getByText('同意并开始')).toBeTruthy());
});
it('leaving after create was sent does not open the consent step; the committed exam is not reported as withdrawn', async () => {
  let created!: () => void;
  jest.mocked(examQuestions).mockResolvedValueOnce(examPool as never);
  jest.mocked(api.createPracticeReport).mockImplementationOnce((level, mode, questions = []) => new Promise(resolve => {
    created = () => resolve({ id: 'exam', revision: 1, title: '模拟考试', level, mode, questions, attempts: [], createdAt: '', updatedAt: '' } as never);
  }));
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始模考'));
  await fireEvent.press(screen.getByText('抽题并开始计时'));
  await waitFor(() => expect(created).toBeDefined());
  await screen.unmount();
  created();
  for (let i = 0; i < 20; i++) await Promise.resolve();
  expect(examCreated()).toBe(true);
});

it('requires the current formal rate to be displayed and accepted even with previous AI consent', async () => {
  mockDataEnvironment = 'production';
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(screen.getByText(/实时对练 30 点／分钟/)).toBeTruthy());
  expect(startVoiceSession).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('同意并开始'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledWith('practice', expect.objectContaining({ metered: true, pointsPerMinute: 30 })));
});
it('does not start a replacement call if an exam expires while microphone preparation is pending', async () => {
  const end = Date.now() + 60000;
  jest.mocked(examQuestions).mockResolvedValueOnce(examPool as never);
  jest.mocked(api.createPracticeReport).mockImplementationOnce(async (level, mode, questions = []) => ({
    id: 'exam', revision: 1, title: '模拟考试', level, mode, questions, attempts: [],
    createdAt: '', updatedAt: '', deadline: new Date(end).toISOString(),
  }));
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始模考'));
  await fireEvent.press(screen.getByText('抽题并开始计时'));
  let prepared!: () => void;
  jest.mocked(prepareVoiceSessionAudio).mockImplementationOnce(() => new Promise<void>(resolve => { prepared = resolve; }));
  await fireEvent.press(await screen.findByText('同意并开始'));
  await waitFor(() => expect(prepared).toBeDefined());
  const clock = jest.spyOn(Date, 'now').mockReturnValue(end + 1);
  try {
    await act(async () => { prepared(); });
    expect(acceptAiConsent).not.toHaveBeenCalled();
    expect(api.createPracticeReport).toHaveBeenCalledTimes(1);
    expect(startVoiceSession).not.toHaveBeenCalled();
  } finally { clock.mockRestore(); }
});

it('does not carry a pending paid consent into a different learner session', async () => {
  mockDataEnvironment = 'production';
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(screen.getByText(/实时对练 30 点／分钟/)).toBeTruthy());
  let prepared!: () => void;
  jest.mocked(prepareVoiceSessionAudio).mockImplementationOnce(() => new Promise<void>(resolve => { prepared = resolve; }));
  await fireEvent.press(screen.getByText('同意并开始'));
  await waitFor(() => expect(prepared).toBeDefined());
  mockOwner.generation += 1;
  await screen.rerender(<PracticeScreen />);
  await act(async () => { prepared(); });
  expect(acceptAiConsent).not.toHaveBeenCalled();
  expect(api.createPracticeReport).not.toHaveBeenCalled();
  expect(startVoiceSession).not.toHaveBeenCalled();
});
it('does not activate a paid microphone when the route loses focus while preparing a conversation', async () => {
  mockDataEnvironment = 'production';
  const screen = await ready();
  const blur = jest.mocked(useFocusEffect).mock.calls.at(-1)![0]();
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(screen.getByText(/实时对练 30 点／分钟/)).toBeTruthy());
  let save!: () => void;
  jest.mocked(api.savePracticeReport).mockImplementationOnce(report =>
    new Promise(resolve => { save = () => resolve({ ...report, revision: report.revision + 1 }); }));
  await fireEvent.press(screen.getByText('同意并开始'));
  await waitFor(() => expect(save).toBeDefined());
  if (typeof blur !== 'function') throw new Error('missing voice focus cleanup');
  blur();
  await act(async () => { save(); });
  expect(acceptAiConsent).toHaveBeenCalledTimes(1);
  expect(stopVoiceSession).toHaveBeenCalled();
  expect(startVoiceSession).not.toHaveBeenCalled();
});
it('does not start a formal paid call when its rate cannot be loaded', async () => {
  mockDataEnvironment = 'production'; mockPolicyRequest.mockRejectedValue(new Error('offline'));
  const screen = await ready(); await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(screen.getByText('暂时无法读取对练费率，请关闭后重试。')).toBeTruthy());
  await fireEvent.press(screen.getByText('同意并开始'));
  expect(startVoiceSession).not.toHaveBeenCalled();
});

it('classifies formal billing quote errors by request category', async () => {
  mockDataEnvironment = 'production';
  mockPolicyRequest
    .mockRejectedValueOnce(Object.assign(new Error('unauthorized'), { status: 401, code: 'unauthorized' }))
    .mockRejectedValueOnce(Object.assign(new Error('voice_preview_not_enabled'), { status: 403, code: 'voice_preview_not_enabled' }))
    .mockRejectedValueOnce(Object.assign(new Error('rate_limited'), { status: 429 }))
    .mockRejectedValueOnce(Object.assign(new Error('internal_error'), { status: 500 }))
    .mockRejectedValueOnce(new TypeError('Network request failed'));

  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(screen.getByText('登录状态已失效，请重新登录后再开启对练。')).toBeTruthy());
  await screen.unmount();

  const s2 = await render(<PracticeScreen />);
  await waitFor(() => expect(s2.getByLabelText('开始练习').props.accessibilityState?.disabled).not.toBe(true));
  await fireEvent.press(s2.getByLabelText('开始练习'));
  await waitFor(() => expect(s2.getByText('当前账号暂无法开启实时对练。')).toBeTruthy());
  await s2.unmount();

  const s3 = await render(<PracticeScreen />);
  await waitFor(() => expect(s3.getByLabelText('开始练习').props.accessibilityState?.disabled).not.toBe(true));
  await fireEvent.press(s3.getByLabelText('开始练习'));
  await waitFor(() => expect(s3.getByText('请求过于频繁，请稍后重试。')).toBeTruthy());
  await s3.unmount();

  const s4 = await render(<PracticeScreen />);
  await waitFor(() => expect(s4.getByLabelText('开始练习').props.accessibilityState?.disabled).not.toBe(true));
  await fireEvent.press(s4.getByLabelText('开始练习'));
  await waitFor(() => expect(s4.getByText('对练服务暂时繁忙，请稍后重试。')).toBeTruthy());
  await s4.unmount();

  const s5 = await render(<PracticeScreen />);
  await waitFor(() => expect(s5.getByLabelText('开始练习').props.accessibilityState?.disabled).not.toBe(true));
  await fireEvent.press(s5.getByLabelText('开始练习'));
  await waitFor(() => expect(s5.getByText('网络异常，暂时无法读取对练费率，请检查网络后重试。')).toBeTruthy());
  await s5.unmount();
});

it('cycles all / mine / off captions without changing the recording session', async () => {
  const screen = await ready();
  mockVoice.status = 'connected';
  mockVoice.messages = [{ id: 'teacher', role: 'teacher', text: 'A real examiner question' }, { id: 'you', role: 'you', text: 'My answer' }];
  await screen.rerender(<PracticeScreen />);
  const stops = jest.mocked(stopVoiceSession).mock.calls.length;
  expect(screen.getByText('A real examiner question')).toBeTruthy();
  expect(screen.getByLabelText('历史报告')).toBeTruthy();
  expect(screen.queryByLabelText('开始模考')).toBeNull();
  await fireEvent.press(screen.getByLabelText('字幕：全部（考官与我），点按切换'));
  expect(screen.queryByText('A real examiner question')).toBeNull();
  expect(screen.getByText('My answer')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('字幕：仅我的，点按切换'));
  expect(screen.queryByText('My answer')).toBeNull();
  await fireEvent.press(screen.getByLabelText('字幕：关闭，点按切换'));
  expect(screen.getByText('A real examiner question')).toBeTruthy();
  expect(stopVoiceSession).toHaveBeenCalledTimes(stops);
});
it('does not show a report or discard a draft when stopping cannot save its recording', async () => {
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalled());
  mockVoice.status = 'connected';
  await screen.rerender(<PracticeScreen />);
  jest.mocked(stopVoiceSession).mockResolvedValueOnce(false);
  await fireEvent.press(screen.getByLabelText('结束本轮'));
  await waitFor(() => expect(screen.getByText('录音尚未保存，请重试后再继续')).toBeTruthy());
  expect(screen.queryByText('对练报告')).toBeNull();
  expect(jest.mocked(api.savePracticeReport).mock.calls.every(([r]) => !r.endedAt)).toBe(true);
  await fireEvent.press(screen.getByText('重试保存并结束'));
  expect(await screen.findByText('对练报告')).toBeTruthy();
});

it('keeps the draft on a failed exit and lets the learner retry without ending the report', async () => {
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalled());
  jest.mocked(stopVoiceSession).mockResolvedValueOnce(false);
  await fireEvent.press(screen.getByLabelText('返回'));
  const retry = await screen.findByText('重试保存并返回');
  expect(mockRouter.replace).not.toHaveBeenCalled();
  expect(mockRouter.back).not.toHaveBeenCalled();
  await fireEvent.press(retry);
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)'));
  expect(jest.mocked(api.savePracticeReport).mock.calls.every(([r]) => !r.endedAt)).toBe(true);
});

it('cancels paid setup during permission preparation without applying consent later', async () => {
  mockDataEnvironment = 'production';
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始练习'));
  let prepared!: () => void;
  jest.mocked(prepareVoiceSessionAudio).mockImplementationOnce(() => new Promise<void>(resolve => { prepared = resolve; }));
  await fireEvent.press(await screen.findByText('同意并开始'));
  await waitFor(() => expect(prepared).toBeDefined());
  await fireEvent.press(screen.getByText('取消连接并返回'));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)'));
  await act(async () => { prepared(); });
  expect(acceptAiConsent).not.toHaveBeenCalled();
  expect(api.createPracticeReport).not.toHaveBeenCalled();
  expect(startVoiceSession).not.toHaveBeenCalled();
});

it('allows back during topic loading and ignores a late result before creating a report', async () => {
  const screen = await ready();
  let loaded!: () => void;
  jest.mocked(practiceSelection).mockImplementationOnce(() => new Promise(resolve => { loaded = () => resolve([]); }));
  await fireEvent.press(screen.getByLabelText('气象'));
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(loaded).toBeDefined());
  mockRouter.canGoBack.mockReturnValueOnce(true);
  await fireEvent.press(screen.getByLabelText('返回'));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
  await act(async () => { loaded(); });
  expect(api.createPracticeReport).not.toHaveBeenCalled();
  expect(startVoiceSession).not.toHaveBeenCalled();
});

it('cancels a pending voice connection from the red control without ending the report', async () => {
  const screen = await ready();
  let connected!: () => void;
  jest.mocked(startVoiceSession).mockImplementationOnce(() => new Promise<void>(resolve => { connected = resolve; }));
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(connected).toBeDefined());
  mockVoice.status = 'connecting';
  await screen.rerender(<PracticeScreen />);
  await fireEvent.press(screen.getByLabelText('取消连接并返回'));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)'));
  await act(async () => { connected(); });
  expect(stopVoiceSession).toHaveBeenCalled();
  expect(jest.mocked(api.savePracticeReport).mock.calls.every(([r]) => !r.endedAt)).toBe(true);
});

it('does not unlock a pending exit when an interrupted connection finishes late', async () => {
  const screen = await ready();
  let prepared!: () => void, saved!: () => void;
  jest.mocked(prepareVoiceSessionAudio).mockImplementationOnce(() => new Promise<void>(resolve => { prepared = resolve; }));
  jest.mocked(stopVoiceSession).mockImplementationOnce(() => new Promise<boolean>(resolve => { saved = () => resolve(true); }));
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await fireEvent.press(screen.getByLabelText('返回'));
  await waitFor(() => expect(saved).toBeDefined());
  await act(async () => { prepared(); });
  await fireEvent.press(screen.getByLabelText('返回'));
  expect(stopVoiceSession).toHaveBeenCalledTimes(1);
  expect(mockRouter.replace).not.toHaveBeenCalled();
  await act(async () => { saved(); });
  expect(mockRouter.replace).toHaveBeenCalledTimes(1);
  expect(startVoiceSession).not.toHaveBeenCalled();
});

it.each(['connected', 'idle'])('requires confirmation before ending a %s exam', async status => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  try {
    jest.mocked(examQuestions).mockResolvedValueOnce(examPool as never);
    const screen = await ready();
    await fireEvent.press(screen.getByLabelText('开始模考'));
    await fireEvent.press(screen.getByText('抽题并开始计时'));
    await fireEvent.press(await screen.findByText('同意并开始'));
    await waitFor(() => expect(startVoiceSession).toHaveBeenCalled());
    mockVoice.status = status;
    await screen.rerender(<PracticeScreen />);
    await fireEvent.press(screen.getByLabelText('结束本轮'));
    expect(alert).toHaveBeenCalledWith('结束本次模拟考试？', expect.any(String), expect.any(Array));
    await act(async () => { alert.mock.calls[0][2]?.find(btn => btn.style === 'cancel')?.onPress?.(); });
    expect(jest.mocked(api.savePracticeReport).mock.calls.every(([r]) => !r.endedAt)).toBe(true);
    await fireEvent.press(screen.getByLabelText('结束本轮'));
    await act(async () => {
      const confirm = alert.mock.calls[1][2]?.find(btn => btn.style === 'destructive')?.onPress;
      confirm?.(); confirm?.();
    });
    expect(await screen.findByText('对练报告')).toBeTruthy();
    expect(jest.mocked(api.savePracticeReport).mock.calls.filter(([r]) => r.endedAt)).toHaveLength(1);
  } finally { alert.mockRestore(); }
});

it('opens exam pictures by default and lets the student hide and show them', async () => {
  jest.mocked(api.createPracticeReport).mockImplementationOnce(async (level, mode, questions = []) => ({
    id:'picture-exam',revision:1,title:'模考',level,mode,questions,attempts:[],currentId:questions[0]?.id,createdAt:'',updatedAt:'',
  }));
  jest.mocked(examQuestions).mockResolvedValueOnce(examPool.map(q => ({...q, kind:'practice' as const, image:'https://test.invalid/weather.png'})));
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始模考'));
  await fireEvent.press(screen.getByText('抽题并开始计时'));
  await waitFor(() => expect(screen.getByLabelText('隐藏题目图片').props.accessibilityState.selected).toBe(true));
  await fireEvent.press(screen.getByLabelText('隐藏题目图片'));
  expect(screen.getByLabelText('显示题目图片').props.accessibilityState.selected).toBe(false);
  await fireEvent.press(screen.getByLabelText('显示题目图片'));
  expect(screen.getByLabelText('隐藏题目图片').props.accessibilityState.selected).toBe(true);
});

it('shows actionable login, membership, and manual retry CTAs for formal billing policy errors without flagging ordinary 403 as membership', async () => {
  mockDataEnvironment = 'production';
  mockPolicyRequest
    .mockRejectedValueOnce(Object.assign(new Error('unauthorized'), { status: 401, code: 'unauthorized' }))
    .mockRejectedValueOnce(Object.assign(new Error('voice_membership_required'), { status: 403, code: 'voice_membership_required' }))
    .mockRejectedValueOnce(Object.assign(new Error('forbidden'), { status: 403, code: 'forbidden' }))
    .mockRejectedValueOnce(Object.assign(new Error('service_unavailable'), { status: 503, code: 'service_unavailable' }))
    .mockResolvedValueOnce({ metered: true, pointsPerMinute: 30, version: 'voice-points-v1', ruleVersion: 'current' });

  const s1 = await ready();
  await fireEvent.press(s1.getByLabelText('开始练习'));
  await waitFor(() => expect(s1.getByText('重新登录')).toBeTruthy());
  await fireEvent.press(s1.getByText('重新登录'));
  expect(mockRouter.push).toHaveBeenCalledWith({
    pathname: '/auth/[slug]',
    params: { slug: 'login', next: '/content/voice-study', intent: 'feature' },
  });
  await s1.unmount();

  const s2 = await ready();
  await fireEvent.press(s2.getByLabelText('开始练习'));
  await waitFor(() => expect(s2.getByText('查看会员')).toBeTruthy());
  await fireEvent.press(s2.getByText('查看会员'));
  expect(mockRouter.push).toHaveBeenCalledWith('/account/membership?next=%2Fcontent%2Fvoice-study');
  await s2.unmount();

  const s3 = await ready();
  await fireEvent.press(s3.getByLabelText('开始练习'));
  await waitFor(() => expect(s3.getByText('当前账号暂无法开启实时对练。')).toBeTruthy());
  expect(s3.queryByText('查看会员')).toBeNull();
  expect(s3.queryByText('重新登录')).toBeNull();
  expect(s3.queryByText('重试')).toBeNull();
  await s3.unmount();

  const s4 = await ready();
  await fireEvent.press(s4.getByLabelText('开始练习'));
  await waitFor(() => expect(s4.getByText('重试')).toBeTruthy());
  const policyCallsBefore = mockPolicyRequest.mock.calls.length;
  await fireEvent.press(s4.getByText('重试'));
  await waitFor(() => expect(mockPolicyRequest).toHaveBeenCalledTimes(policyCallsBefore + 1));
  await waitFor(() => expect(s4.getByText(/实时对练 30 点／分钟/)).toBeTruthy());
  await s4.unmount();
});

it('exposes login, membership, and manual retry CTAs when voice session preserves typed errors (and no CTA for ordinary 403)', async () => {
  mockVoice.status = 'error';
  mockVoice.message = '登录状态已失效，请重新登录后再试。';
  mockVoice.errorCause = Object.assign(new Error('unauthorized'), { status: 401, code: 'unauthorized' });
  const s1 = await ready();
  expect(s1.getByText('重新登录')).toBeTruthy();
  await fireEvent.press(s1.getByText('重新登录'));
  expect(mockRouter.push).toHaveBeenCalledWith({
    pathname: '/auth/[slug]',
    params: { slug: 'login', next: '/content/voice-study', intent: 'feature' },
  });
  await s1.unmount();

  mockVoice.status = 'error';
  mockVoice.message = '实时对练仅限有效会员，请先开通或续费会员。';
  mockVoice.errorCause = Object.assign(new Error('voice_membership_required'), { status: 403, code: 'voice_membership_required' });
  const s2 = await ready();
  expect(s2.getByText('查看会员')).toBeTruthy();
  await fireEvent.press(s2.getByText('查看会员'));
  expect(mockRouter.push).toHaveBeenCalledWith('/account/membership?next=%2Fcontent%2Fvoice-study');
  await s2.unmount();

  mockVoice.status = 'error';
  mockVoice.message = '当前账号暂无法使用语音对练，请确认权限。';
  mockVoice.errorCause = Object.assign(new Error('forbidden'), { status: 403, code: 'forbidden' });
  const s3 = await ready();
  expect(s3.queryByText('查看会员')).toBeNull();
  expect(s3.queryByText('重新登录')).toBeNull();
  expect(s3.queryByText('重试')).toBeNull();
  await s3.unmount();

  mockVoice.status = 'error';
  mockVoice.message = '语音服务暂时繁忙，请稍后重试。';
  mockVoice.errorCause = Object.assign(new Error('service_unavailable'), { status: 503, code: 'service_unavailable' });
  const s4 = await ready();
  expect(startVoiceSession).not.toHaveBeenCalled();
  await fireEvent.press(s4.getByText('重试'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledTimes(1));
  await s4.unmount();
});


it('selects multiple OPI topics exclusively from free chat and starts a list from the selected topics', async () => {
  const questions = ['weather', 'systems'].map(id => ({ id, text: id, kind: 'practice' as const, category: id }));
  jest.mocked(practiceSelection).mockResolvedValueOnce(questions);
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('气象'));
  await fireEvent.press(screen.getByLabelText('飞机系统'));
  expect(screen.getByText(/已选 2 项/)).toBeTruthy();
  expect(api.createPracticeReport).not.toHaveBeenCalled();
  expect(prepareVoiceSessionAudio).not.toHaveBeenCalled();
  expect(startVoiceSession).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('自由聊'));
  expect(screen.queryByText(/已选 2 项/)).toBeNull();
  await fireEvent.press(screen.getByLabelText('气象'));
  await fireEvent.press(screen.getByLabelText('飞机系统'));
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledTimes(1));
  expect(practiceSelection).toHaveBeenCalledWith(['weather', 'systems']);
  expect(api.createPracticeReport).toHaveBeenCalledWith('icao4', 'list', questions, ['weather', 'systems']);
});

it('renders hangup handset inside a rotated wrapper and aligns teacher/user chat bubbles by speaker', async () => {
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledTimes(1));

  mockVoice.status = 'connected';
  mockVoice.messages = [
    { id: 'm1', role: 'teacher', text: 'Good afternoon. Tell me about a memorable weather diversion you experienced.' },
    { id: 'm2', role: 'teacher', text: 'Focus on the decision making with ATC.' },
    { id: 'm3', role: 'you', text: 'Sure, last winter we diverted due to severe windshear on final approach to runway two seven.' },
  ];
  await screen.rerender(<PracticeScreen />);

  // UI-11: rotated wrapper inside the red hangup button keeps handset visible and triggers finish
  const endButton = screen.getByLabelText('结束本轮');
  const hasRotatedWrapper = (node: unknown): boolean => {
    if (!node || typeof node !== 'object') return false;
    const candidate = node as { props?: { style?: unknown }; children?: unknown[] };
    const style = StyleSheet.flatten(candidate.props?.style as never) as { transform?: { rotate?: string }[] } | undefined;
    if (Array.isArray(style?.transform) && style.transform.some((entry) => entry.rotate === '135deg')) return true;
    return Array.isArray(candidate.children) && candidate.children.some(hasRotatedWrapper);
  };
  expect(hasRotatedWrapper(endButton)).toBe(true);

  // UI-12: teacher bubbles align left, user bubbles align right, consecutive same-speaker turns omit repeated label
  expect(screen.getAllByText('考官')).toHaveLength(1);
  expect(screen.getAllByText('我')).toHaveLength(1);
  const teacherText = screen.getByText(/Good afternoon\. Tell me about/);
  const userText = screen.getByText(/Sure, last winter we diverted/);
  const teacherBubble = teacherText.parent;
  const userBubble = userText.parent;
  expect(StyleSheet.flatten(teacherBubble?.parent?.props.style)).toMatchObject({ alignItems: 'flex-start' });
  expect(StyleSheet.flatten(userBubble?.parent?.props.style)).toMatchObject({ alignItems: 'flex-end' });

  // Captions mode switch: all -> mine -> off
  await fireEvent.press(screen.getByLabelText(/^字幕：/));
  expect(screen.queryByText(/Good afternoon\. Tell me about/)).toBeNull();
  expect(screen.getByText(/Sure, last winter we diverted/)).toBeTruthy();

  await fireEvent.press(screen.getByLabelText(/^字幕：/));
  expect(screen.queryByText(/Sure, last winter we diverted/)).toBeNull();
  await fireEvent.press(screen.getByLabelText(/^字幕：/));
  expect(screen.getByText(/Good afternoon/)).toBeTruthy();
  await fireEvent.press(endButton);
  expect(await screen.findByText('对练报告')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('返回'));
  expect(await screen.findByText('自由聊')).toBeTruthy();
  expect(startVoiceSession).toHaveBeenCalledTimes(1);
});
