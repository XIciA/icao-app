import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PracticeScreen } from '../practice/PracticeScreen';
import { startVoiceSession, stopVoiceSession } from '../voice-session';
import { hasAiConsent, acceptAiConsent } from '@/features/ai/ai-client.native';
import * as api from '../practice/client';
import { examQuestions } from '../practice/catalog';

let mockDataEnvironment = 'testing';
const mockPolicyRequest = jest.fn();
jest.mock('@/config/data-environment', () => ({ get DATA_ENVIRONMENT() { return mockDataEnvironment; } }));
jest.mock('@/platform/api-client', () => ({ apiRequest: (...args: unknown[]) => mockPolicyRequest(...args) }));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'opening-question' }));
const mockRouter={back:jest.fn(),canGoBack:jest.fn(()=>false),replace:jest.fn()};
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => mockRouter }));
const mockOwner = { status: 'active', accountId: 'account', generation: 1, environment: 'production' };
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({
  getNativeCommerceEnvironmentState: () => mockOwner, subscribeNativeCommerceEnvironment: () => () => {},
}));
jest.mock('@/features/learning-collaboration/client', () => ({ captureCollaborationOwner: () => () => undefined }));
jest.mock('@/features/learning-collaboration/SharedQuestionView', () => ({ SharedMaterial: () => null }));
jest.mock('../practice/PracticeRecorder', () => ({ PracticeRecorder: () => null }));
jest.mock('../practice/PracticeReportView', () => ({ PracticeReportView: () => null }));
jest.mock('../practice/PracticeSummary', () => ({ PracticeSummary: () => null }));
jest.mock('../practice/catalog', () => ({ EXAM_DRAW_CANCELLED: 'exam_draw_cancelled', examQuestions: jest.fn(), practiceScope: jest.fn() }));
jest.mock('../practice/PracticeChooser', () => ({ PracticeChooser: ({ onAdd }: { onAdd: (q: unknown[]) => Promise<void> }) => {
  const { Button } = jest.requireActual('@/components/ui');
  return <Button onPress={() => { void onAdd([{ id: 'selected', text: 'Selected question?', kind: 'practice', category: 'OPI' }]); }}>加入题目</Button>;
} }));
const mockVoice = { status: 'idle', muted: false, mode: 'practice', message: '', transcript: '', recording: false, messages: [], level: 0, phase: 'listening' };
jest.mock('../voice-session', () => ({
  subscribeVoiceSession: () => () => {}, voiceSnapshot: () => mockVoice,
  clearVoiceConversation: jest.fn(), prepareVoiceSessionAudio: jest.fn(async () => undefined),
  startVoiceSession: jest.fn(async () => undefined), stopVoiceSession: jest.fn(async () => true),
  toggleVoiceMute: jest.fn(), interruptVoiceResponse: jest.fn(), completeVoiceUtterance: jest.fn(),
}));
jest.mock('@/features/ai/ai-client.native', () => ({ hasAiConsent: jest.fn(), acceptAiConsent: jest.fn(async () => undefined) }));
jest.mock('../practice/client', () => ({ listPracticeReports: jest.fn(async () => []), createPracticeReport: jest.fn(), savePracticeReport: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context/jest/mock').default, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
beforeEach(() => {
  jest.clearAllMocks(); mockVoice.status = 'idle'; mockDataEnvironment = 'testing';
  mockPolicyRequest.mockResolvedValue({ metered: true, pointsPerMinute: 30, version: 'voice-points-v1', ruleVersion: 'current' });
  jest.mocked(hasAiConsent).mockResolvedValue(true);
  jest.mocked(api.createPracticeReport).mockImplementation(async (level, mode, questions = []) => ({
    id: 'report', revision: 1, title: '口语对练', level, mode, questions, attempts: [], createdAt: '', updatedAt: '',
  }));
  jest.mocked(api.savePracticeReport).mockImplementation(async r => ({ ...r, revision: r.revision + 1 }));
});
async function ready() {
  const screen = await render(<PracticeScreen />);
  await waitFor(() => expect(screen.getByLabelText('开始对练').props.accessibilityState?.disabled).not.toBe(true));
  return screen;
}
it('starts with one microphone press after existing consent, without choosing a mode or opening records', async () => {
  const screen = await ready();
  expect(screen.queryByText('自由练习')).toBeNull();
  expect(screen.queryByLabelText('结束本轮')).toBeNull();
  expect(screen.queryByText(/本轮记录/)).toBeNull();
  await fireEvent.press(screen.getByLabelText('开始对练'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledWith('practice', expect.objectContaining({ metered: false, pointsPerMinute: 0 })));
  expect(screen.queryByText('同意并开始')).toBeNull();
  expect(acceptAiConsent).not.toHaveBeenCalled();
  expect(api.savePracticeReport).toHaveBeenCalledWith(expect.objectContaining({ currentId: 'opening-question' }));
});
it('still requests first-time consent before starting capture', async () => {
  jest.mocked(hasAiConsent).mockResolvedValue(false);
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始对练'));
  await waitFor(() => expect(screen.getByText('同意并开始')).toBeTruthy());
  expect(startVoiceSession).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('同意并开始'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledTimes(1));
  expect(acceptAiConsent).toHaveBeenCalledTimes(1);
});
it('selecting questions during a call leaves audio running and returns to the conversation', async () => {
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始对练'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledTimes(1));
  mockVoice.status = 'connected';
  await screen.rerender(<PracticeScreen />);
  const stopped = jest.mocked(stopVoiceSession).mock.calls.length;
  await fireEvent.press(screen.getByText('选题'));
  await fireEvent.press(screen.getByText('加入题目'));
  await waitFor(() => expect(screen.queryByText('加入题目')).toBeNull());
  expect(stopVoiceSession).toHaveBeenCalledTimes(stopped);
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
 expect(mockRouter.back).not.toHaveBeenCalled();
});
it('returns from the finished report to one-tap practice without a router back action',async()=>{
 const screen=await ready();await fireEvent.press(screen.getByLabelText('开始对练'));
 await waitFor(()=>expect(startVoiceSession).toHaveBeenCalled());
 mockVoice.status='connected';await screen.rerender(<PracticeScreen />);
 await fireEvent.press(screen.getByLabelText('结束本轮'));
 await waitFor(()=>expect(screen.getByText('对练报告')).toBeTruthy());
 await fireEvent.press(screen.getByLabelText('返回'));
 await waitFor(()=>expect(screen.getByText('AI 对练')).toBeTruthy());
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
  await waitFor(() => expect(screen.getByLabelText('开始对练').props.accessibilityState?.disabled).not.toBe(true));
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
  await waitFor(() => expect(screen.getByLabelText('开始对练').props.accessibilityState?.disabled).not.toBe(true));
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
  await fireEvent.press(screen.getByLabelText('开始对练'));
  await waitFor(() => expect(screen.getByText(/实时对练 30 点／分钟/)).toBeTruthy());
  expect(startVoiceSession).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('同意并开始'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledWith('practice', expect.objectContaining({ metered: true, pointsPerMinute: 30 })));
});
it('does not start a formal paid call when its rate cannot be loaded', async () => {
  mockDataEnvironment = 'production'; mockPolicyRequest.mockRejectedValue(new Error('offline'));
  const screen = await ready(); await fireEvent.press(screen.getByLabelText('开始对练'));
  await waitFor(() => expect(screen.getByText('暂时无法读取对练费率，请关闭后重试。')).toBeTruthy());
  await fireEvent.press(screen.getByText('同意并开始'));
  expect(startVoiceSession).not.toHaveBeenCalled();
});
