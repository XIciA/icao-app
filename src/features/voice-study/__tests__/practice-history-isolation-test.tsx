import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { practiceDimensions, type PracticeDimensions, type PracticeReport, type PracticeReportSummary } from '@icao/contracts/voice-practice';
import { PracticeScreen } from '../practice/PracticeScreen';
import { clearVoiceConversation, startVoiceSession, stopVoiceSession } from '../voice-session';
import { hasAiConsent, getLearningReviewPricing } from '@/features/ai/ai-client.native';
import * as api from '../practice/client';
import { examQuestions } from '../practice/catalog';

let mockDataEnvironment = 'testing';
const mockPolicyRequest = jest.fn();
jest.mock('@/config/data-environment', () => ({ get DATA_ENVIRONMENT() { return mockDataEnvironment; } }));
jest.mock('@/platform/api-client', () => ({ apiRequest: (...args: unknown[]) => mockPolicyRequest(...args) }));
const mockExitRouter = { back: jest.fn(), canGoBack: jest.fn(() => false), replace: jest.fn() };
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn(), useRouter: () => ({ ...mockExitRouter }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'opening-question' }));
const mockRouter = { back: jest.fn(), canGoBack: jest.fn(() => false), push: jest.fn(), replace: jest.fn() };
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => mockRouter }));
const mockOwner = { status: 'active', accountId: 'account', generation: 1, environment: 'production' };
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({
  getNativeCommerceEnvironmentState: () => mockOwner,
  subscribeNativeCommerceEnvironment: () => () => {},
}));
jest.mock('@/features/sync/learning-sync.native', () => ({
  captureLearningWriteContext: () => ({}), assertLearningWriteContext: jest.fn(),
}));
jest.mock('@/features/learning-collaboration/client', () => ({ captureCollaborationOwner: () => () => undefined }));
jest.mock('@/features/learning-collaboration/SharedQuestionView', () => ({ SharedMaterial: () => null }));
jest.mock('@/features/learning-collaboration/MediaAttachment', () => ({
  MediaAttachment: ({ id }: { id: string }) => {
    const { Text } = jest.requireActual('react-native');
    return <Text testID={`media-${id}`}>MEDIA:{id}</Text>;
  },
}));
jest.mock('../practice/PracticeRoundWidget', () => ({
  PracticeRoundWidget: ({ done, total, onPress }: { done: number; total: number; onPress: () => void }) => {
    const { Button } = jest.requireActual('@/components/ui');
    return <Button accessibilityLabel="本轮记录" onPress={onPress}>{`本轮 ${done}/${total}`}</Button>;
  },
}));
jest.mock('../practice/PracticeRecorder', () => ({ PracticeRecorder: () => null }));
jest.mock('../practice/PracticeChooser', () => ({ PracticeChooser: () => null }));
jest.mock('@/components/navigation/useLocalBack', () => ({ useLocalBack: jest.fn() }));
jest.mock('@/features/profile/AiAllowanceCard.native', () => ({ AiAllowanceCard: () => null }));
jest.mock('../practice/catalog', () => ({
  practiceCategories: () => [{ id: 'weather', name: '气象' }, { id: 'systems', name: '飞机系统' }],
  practiceSelection: jest.fn(),
  EXAM_DRAW_CANCELLED: 'exam_draw_cancelled',
  examQuestions: jest.fn(),
  practiceScope: jest.fn(),
}));
const mockVoice = {
  status: 'idle',
  muted: false,
  mode: 'practice',
  message: '',
  transcript: '',
  recording: false,
  messages: [] as { id: string; role: 'teacher' | 'you'; text: string }[],
  level: 0,
  phase: 'listening',
};
jest.mock('../voice-session', () => ({
  subscribeVoiceSession: () => () => {},
  voiceSnapshot: () => mockVoice, conversationSnapshot: () => mockVoice,
  clearVoiceConversation: jest.fn(),
  prepareVoiceSessionAudio: jest.fn(async () => undefined),
  startVoiceSession: jest.fn(async () => undefined),
  stopVoiceSession: jest.fn(async () => {
    mockVoice.status = 'idle';
    return true;
  }),
  toggleVoiceMute: jest.fn(),
  interruptVoiceResponse: jest.fn(),
  completeVoiceUtterance: jest.fn(),
}));
jest.mock('@/features/ai/ai-client.native', () => ({
  hasAiConsent: jest.fn(),
  getLearningReviewPricing: jest.fn(),
  acceptAiConsent: jest.fn(async () => undefined),
}));
jest.mock('../practice/client', () => ({
  listPracticeReports: jest.fn(async () => []),
  getPracticeReport: jest.fn(),
  retryPracticeAnswers: jest.fn(),
  deletePracticeReport: jest.fn(async () => undefined),
  createPracticeReport: jest.fn(),
  savePracticeReport: jest.fn(),
  analyzePracticeAttempt: jest.fn(),
  summarizePracticeReport: jest.fn(),
  savePracticeAnswer: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const now = '2026-12-10T10:00:00.000Z';

function makeSummary(id: string, overrides: Partial<PracticeReportSummary> = {}): PracticeReportSummary {
  return {
    id,
    level: 'icao4',
    mode: 'free',
    title: '口语对练',
    answered: 1,
    total: 2,
    createdAt: now,
    updatedAt: now,
    endedAt: now,
    ...overrides,
  };
}

function makeReport(id: string, overrides: Partial<PracticeReport> = {}): PracticeReport {
  return {
    id,
    revision: 1,
    level: 'icao4',
    mode: 'free',
    title: '口语对练',
    createdAt: now,
    updatedAt: now,
    endedAt: now,
    questions: [
      { id: `${id}-q1`, text: `History question ${id}?`, category: 'OPI', kind: 'practice' },
    ],
    attempts: [
      {
        id: `${id}-a1`,
        questionId: `${id}-q1`,
        mediaId: `${id}-m1`,
        transcript: `Historical transcript ${id}`,
        createdAt: now,
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(api.listPracticeReports).mockReset();
  jest.mocked(api.getPracticeReport).mockReset();
  jest.mocked(api.deletePracticeReport).mockReset().mockResolvedValue(undefined);
  jest.mocked(api.analyzePracticeAttempt).mockReset();
  jest.mocked(api.summarizePracticeReport).mockReset();
  mockVoice.status = 'idle';
  mockVoice.messages = [];
  mockDataEnvironment = 'testing';
  mockPolicyRequest.mockResolvedValue({
    metered: true,
    pointsPerMinute: 30,
    version: 'voice-points-v1',
    ruleVersion: 'current',
  });
  jest.mocked(hasAiConsent).mockResolvedValue(true);
  jest.mocked(getLearningReviewPricing).mockResolvedValue({
    accountId: 'account', environment: 'production', available: 100, ruleVersion: 'current',
    costs: { transcription: 5, transcription_grammar: 8, transcription_opi: 10, grammar_correction: 3, opi_refinement: 6 },
  });
  jest.mocked(api.listPracticeReports).mockResolvedValue([]);
  jest.mocked(api.createPracticeReport).mockImplementation(async (level, mode, questions = []) => ({
    id: 'active-practice',
    revision: 1,
    title: mode === 'exam' ? 'OPI 模拟考试' : '口语对练',
    level,
    mode,
    questions,
    attempts: [],
    currentId: questions[0]?.id,
    createdAt: now,
    updatedAt: now,
  }));
  jest.mocked(api.savePracticeReport).mockImplementation(async (r) => ({ ...r, revision: r.revision + 1 }));
});

it('shows the unified 历史报告 button across AI home, in-progress practice, in-progress exam, and ended report', async () => {
  const screen = await render(<PracticeScreen />);
  await waitFor(() => expect(screen.getByLabelText('开始练习').props.accessibilityState?.disabled).not.toBe(true));
  expect(screen.getByLabelText('历史报告')).toBeTruthy();

  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalled());
  mockVoice.status = 'connected';
  await screen.rerender(<PracticeScreen />);
  expect(screen.getByLabelText('历史报告')).toBeTruthy();

  await fireEvent.press(screen.getByLabelText('结束本轮'));
  await waitFor(() => expect(screen.getByText('对练报告')).toBeTruthy());
  expect(screen.getByLabelText('历史报告')).toBeTruthy();

  await fireEvent.press(screen.getByText('开始新的对练'));
  await waitFor(() => expect(screen.getAllByText('AI 口语对练')).toBeTruthy());

  const examPool = Array.from({ length: 10 }, (_, i) => ({
    id: `opi/c/t/${i}`,
    text: `Exam question ${i}?`,
    kind: 'practice' as const,
    category: 'OPI',
  }));
  jest.mocked(examQuestions).mockResolvedValueOnce(examPool as never);
  await fireEvent.press(screen.getByLabelText('开始模考'));
  await fireEvent.press(screen.getByText('抽题并开始计时'));
  await waitFor(() => expect(screen.getByText('同意并开始')).toBeTruthy());
  await fireEvent.press(screen.getByText('同意并开始'));
  await waitFor(() => expect(screen.getByText('模拟考试')).toBeTruthy());
  expect(screen.getByLabelText('历史报告')).toBeTruthy();
});

it('isolates history list and detail completely during an active voice call and disables historical audio playback', async () => {
  const pastSummary = makeSummary('past-1', { answered: 1, total: 1 });
  const pastReport = makeReport('past-1');
  jest.mocked(api.listPracticeReports)
    .mockResolvedValueOnce([pastSummary]);
  jest.mocked(api.getPracticeReport).mockResolvedValue(pastReport);

  const screen = await render(<PracticeScreen />);
  await waitFor(() => expect(screen.getByLabelText('开始练习').props.accessibilityState?.disabled).not.toBe(true));
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalled());
  mockVoice.status = 'connected';
  mockVoice.messages = [{ id: 't1', role: 'teacher', text: 'Live examiner prompt' }];
  await screen.rerender(<PracticeScreen />);
  await fireEvent(screen.getByTestId('practice-page'), 'layout', { nativeEvent: { layout: { width: 390, height: 844 } } });

  const stopCallsBefore = jest.mocked(stopVoiceSession).mock.calls.length;
  const clearCallsBefore = jest.mocked(clearVoiceConversation).mock.calls.length;
  const saveCallsBefore = jest.mocked(api.savePracticeReport).mock.calls.length;
  const retryCallsBefore = jest.mocked(api.retryPracticeAnswers).mock.calls.length;

  await fireEvent.press(screen.getByLabelText('历史报告'));
  await waitFor(() => expect(screen.getByText(/1\/1/)).toBeTruthy());

  await fireEvent.press(screen.getByText(/1\/1/));
  await waitFor(() => expect(screen.getByText('历史对练报告')).toBeTruthy());
  expect(api.getPracticeReport).toHaveBeenCalledWith('past-1');
  expect(screen.getByText('暂无总评')).toBeTruthy();
  expect(screen.queryByText('生成本轮总评')).toBeNull();
  expect(screen.queryByText('更新本轮总评')).toBeNull();

  await fireEvent.press(screen.getByText('History question past-1?'));
  expect(screen.getByText('Historical transcript past-1')).toBeTruthy();
  expect(screen.queryByTestId('media-past-1-m1')).toBeNull();
  expect(screen.getByText('通话进行中，结束通话后可回放历史录音。')).toBeTruthy();
  expect(screen.queryByText('生成本次点评')).toBeNull();
  expect(screen.queryByText('练习这道题')).toBeNull();
  expect(screen.queryByText('再答一次')).toBeNull();

  await fireEvent.press(screen.getByLabelText('返回历史列表'));
  await waitFor(() => expect(screen.getByText(/1\/1/)).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('关闭历史报告'));
  await waitFor(() => expect(screen.queryByText('历史报告')).toBeNull());

  expect(stopVoiceSession).toHaveBeenCalledTimes(stopCallsBefore);
  expect(clearVoiceConversation).toHaveBeenCalledTimes(clearCallsBefore);
  expect(api.savePracticeReport).toHaveBeenCalledTimes(saveCallsBefore);
  expect(api.retryPracticeAnswers).toHaveBeenCalledTimes(retryCallsBefore);
  expect(screen.getByText('Live examiner prompt')).toBeTruthy();
  expect(screen.getByText('本轮 0/1')).toBeTruthy();
});

it('isolates history viewing during an active in-progress exam and allows playback once idle', async () => {
  const activeExam = makeReport('active-exam', {
    mode: 'exam',
    endedAt: undefined,
    deadline: new Date(Date.now() + 600_000).toISOString(),
    questions: Array.from({ length: 10 }, (_, i) => ({
      id: `eq-${i}`,
      text: `Exam q ${i}?`,
      category: 'OPI',
      kind: 'practice',
    })),
    attempts: [],
    currentId: 'eq-0',
  });
  const activeExamSummary = makeSummary('active-exam', {
    mode: 'exam',
    answered: 0,
    total: 10,
    endedAt: undefined,
  });
  const pastSummary = makeSummary('past-2', { answered: 1, total: 1 });
  const pastReport = makeReport('past-2');

  jest.mocked(api.listPracticeReports)
    .mockResolvedValueOnce([activeExamSummary, pastSummary])
    .mockResolvedValueOnce([activeExamSummary, pastSummary]);
  jest.mocked(api.retryPracticeAnswers).mockResolvedValueOnce(activeExam);
  jest.mocked(api.getPracticeReport).mockResolvedValueOnce(activeExam).mockResolvedValueOnce(pastReport);

  const screen = await render(<PracticeScreen />);
  expect(screen.getByText('自由聊')).toBeTruthy();
  expect(api.listPracticeReports).not.toHaveBeenCalled();
  expect(api.retryPracticeAnswers).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('历史报告'));
  await fireEvent.press(await screen.findByText('0/10 题'));
  expect(api.retryPracticeAnswers).not.toHaveBeenCalled();
  await fireEvent.press(await screen.findByText('继续这次练习'));
  await waitFor(() => expect(screen.getByText('模拟考试')).toBeTruthy());
  expect(api.retryPracticeAnswers).toHaveBeenCalledTimes(1);
  expect(startVoiceSession).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByLabelText('历史报告'));
  await waitFor(() => expect(screen.getByText('进行中')).toBeTruthy());

  await fireEvent.press(screen.getByText(/1\/1/));
  await waitFor(() => expect(screen.getByText('历史对练报告')).toBeTruthy());
  await fireEvent.press(screen.getByText('History question past-2?'));
  expect(screen.getByTestId('media-past-2-m1')).toBeTruthy();
  expect(screen.queryByText('通话进行中，结束通话后可回放历史录音。')).toBeNull();
  expect(api.retryPracticeAnswers).toHaveBeenCalledTimes(1);
});

it('prevents deleting active unended report and deletes other history reports without stopping live voice session', async () => {
  const activeSummary = makeSummary('active-practice', { answered: 0, total: 1, endedAt: undefined });
  const pastSummary = makeSummary('past-del', { answered: 1, total: 1 });
  jest.mocked(api.listPracticeReports)
    .mockResolvedValueOnce([activeSummary, pastSummary])
    .mockResolvedValueOnce([activeSummary]);

  const screen = await render(<PracticeScreen />);
  await waitFor(() => expect(screen.getByLabelText('开始练习').props.accessibilityState?.disabled).not.toBe(true));
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalled());
  mockVoice.status = 'connected';
  await screen.rerender(<PracticeScreen />);

  const stopCallsBefore = jest.mocked(stopVoiceSession).mock.calls.length;

  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  try {
    await fireEvent.press(screen.getByLabelText('历史报告'));
    await waitFor(() => expect(screen.getByText('进行中')).toBeTruthy());
    expect(screen.getAllByLabelText(/^删除报告 /)).toHaveLength(1);

    await fireEvent.press(screen.getByLabelText(/^删除报告 /));
    expect(alert).toHaveBeenCalledWith('删除这份报告？', expect.stringContaining('全部录音、转写和建议将被删除'), expect.any(Array));
    const destructive = alert.mock.calls[0][2]?.find((button) => button.style === 'destructive');
    expect(destructive?.text).toBe('删除整份报告');
    await act(async () => { destructive?.onPress?.(); });
    await waitFor(() => expect(api.deletePracticeReport).toHaveBeenCalledWith('past-del'));
    await waitFor(() => expect(screen.queryByText(/1\/1/)).toBeNull());
    expect(stopVoiceSession).toHaveBeenCalledTimes(stopCallsBefore);
    expect(screen.getByText('进行中')).toBeTruthy();
  } finally {
    alert.mockRestore();
  }
});

it('classifies history list and detail errors accurately with working CTAs and shows empty state only when empty without error', async () => {
  const pastSummary = makeSummary('past-err', { answered: 1, total: 1 });
  jest.mocked(api.listPracticeReports)
    .mockRejectedValueOnce(Object.assign(new Error('unauthorized'), { status: 401, code: 'unauthorized' }))
    .mockRejectedValueOnce(Object.assign(new Error('sandbox_environment_not_authorized'), { status: 403, code: 'sandbox_environment_not_authorized' }))
    .mockRejectedValueOnce(Object.assign(new Error('membership_required'), { status: 403, code: 'membership_required' }))
    .mockRejectedValueOnce(Object.assign(new Error('ai_rate_limited'), { status: 429, code: 'ai_rate_limited' }))
    .mockRejectedValueOnce(Object.assign(new Error('internal_error'), { status: 500, code: 'internal_error' }))
    .mockRejectedValueOnce(new TypeError('Network request failed'))
    .mockResolvedValueOnce([pastSummary])
    .mockResolvedValueOnce([]);

  jest.mocked(api.getPracticeReport)
    .mockRejectedValueOnce(Object.assign(new Error('not_found'), { status: 404, code: 'resource_not_found' }))
    .mockResolvedValueOnce(makeReport('past-err'));

  const screen = await render(<PracticeScreen />);
  await waitFor(() => expect(screen.getByLabelText('开始练习').props.accessibilityState?.disabled).not.toBe(true));

  // 401
  await fireEvent.press(screen.getByLabelText('历史报告'));
  await waitFor(() => expect(screen.getByText(/请重新登录后继续/)).toBeTruthy());
  expect(screen.queryByText('还没有历史报告')).toBeNull();
  await fireEvent.press(screen.getByText('重新登录'));
  expect(mockRouter.push).toHaveBeenCalledWith({
    pathname: '/auth/[slug]',
    params: { slug: 'login', next: '/content/voice-study', intent: 'feature' },
  });

  // 403 non-membership (no fake retry)
  await fireEvent.press(screen.getByLabelText('刷新历史报告'));
  await waitFor(() => expect(screen.getByText(/当前账号无法访问这部分内容/)).toBeTruthy());
  expect(screen.queryByText('重试')).toBeNull();

  // 403 membership_required
  await fireEvent.press(screen.getByLabelText('刷新历史报告'));
  await waitFor(() => expect(screen.getByText(/这部分内容需要会员/)).toBeTruthy());
  await fireEvent.press(screen.getByText('查看会员'));
  expect(mockRouter.push).toHaveBeenCalledWith('/account/membership?next=%2Fcontent%2Fvoice-study');

  // 429 -> retry -> 500 -> retry -> network -> retry -> list with item
  await fireEvent.press(screen.getByLabelText('刷新历史报告'));
  await waitFor(() => expect(screen.getByText(/请求过于频繁/)).toBeTruthy());
  await fireEvent.press(screen.getByText('重试'));
  await waitFor(() => expect(screen.getByText(/服务暂时繁忙/)).toBeTruthy());
  await fireEvent.press(screen.getByText('重试'));
  await waitFor(() => expect(screen.getByText(/暂时无法连接网络/)).toBeTruthy());
  await fireEvent.press(screen.getByText('重试'));
  await waitFor(() => expect(screen.getByText(/1\/1/)).toBeTruthy());

  // Detail 404 (no fake retry, has 返回历史列表)
  await fireEvent.press(screen.getByText(/1\/1/));
  await waitFor(() => expect(screen.getByText(/内容不可用/)).toBeTruthy());
  expect(screen.queryByText('重试')).toBeNull();
  await fireEvent.press(screen.getByText('返回历史列表'));
  await waitFor(() => expect(screen.getByText(/1\/1/)).toBeTruthy());

  // Empty state when [] without error
  await fireEvent.press(screen.getByLabelText('关闭历史报告'));
  await fireEvent.press(screen.getByLabelText('历史报告'));
  await waitFor(() => expect(screen.getByText('还没有历史报告')).toBeTruthy());
});

it('classifies main practice errors without exposing raw internal error codes', async () => {
  jest.mocked(api.listPracticeReports).mockResolvedValue([]);
  jest.mocked(api.createPracticeReport)
    .mockRejectedValueOnce(new Error('api_http_500'))
    .mockRejectedValueOnce(Object.assign(new Error('membership_required'), { status: 403, code: 'membership_required' }));

  const screen = await render(<PracticeScreen />);
  await waitFor(() => expect(screen.getByLabelText('开始练习').props.accessibilityState?.disabled).not.toBe(true));

  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(screen.getByText(/服务暂时繁忙/)).toBeTruthy());
  expect(screen.queryByText(/api_http_500/)).toBeNull();

  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(screen.getByText(/这部分内容需要会员/)).toBeTruthy());
  expect(screen.queryByText(/^membership_required$/)).toBeNull();
  await fireEvent.press(screen.getByText('查看会员'));
  expect(mockRouter.push).toHaveBeenCalledWith('/account/membership?next=%2Fcontent%2Fvoice-study');
});

it('shows 未结束 (never 可恢复) for older unended history items and keeps delete modal locked while delete is in flight', async () => {
  const olderUnended = makeSummary('older-unended', { answered: 1, total: 3, endedAt: undefined });
  let resolveDelete!: () => void;
  let resolveRefresh!: (items: PracticeReportSummary[]) => void;
  jest.mocked(api.listPracticeReports)
    .mockResolvedValueOnce([olderUnended])
    .mockImplementationOnce(() => new Promise<PracticeReportSummary[]>((resolve) => { resolveRefresh = resolve; }))
    .mockResolvedValueOnce([]);
  jest.mocked(api.deletePracticeReport).mockImplementationOnce(
    () => new Promise<void>((resolve) => { resolveDelete = resolve; }),
  );

  const screen = await render(<PracticeScreen />);
  await waitFor(() => expect(screen.getByLabelText('开始练习').props.accessibilityState?.disabled).not.toBe(true));

  await fireEvent.press(screen.getByLabelText('历史报告'));
  await waitFor(() => expect(screen.getByText('1/3 题')).toBeTruthy());
  expect(screen.getByText(/未结束/)).toBeTruthy();
  expect(screen.queryByText(/可恢复/)).toBeNull();

  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  try {
    await fireEvent.press(screen.getByLabelText(/^删除报告 /));
    expect(alert).toHaveBeenCalledWith('删除这份报告？', expect.any(String), expect.any(Array));
    const destructive = alert.mock.calls[0][2]?.find((button) => button.style === 'destructive');
    await act(async () => { destructive?.onPress?.(); });
    await waitFor(() => expect(resolveDelete).toBeDefined());

    // Closing history is blocked while deletion is in flight
    expect(screen.getByLabelText('正在删除报告')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('关闭历史报告'));
    expect(screen.getByText('AI 口语对练历史报告')).toBeTruthy();

    await act(async () => { resolveDelete(); });
    await waitFor(() => expect(screen.queryByLabelText('正在删除报告')).toBeNull());
    await waitFor(() => expect(resolveRefresh).toBeDefined());
  } finally {
    alert.mockRestore();
  }

  // Close and reopen before the slow post-delete refresh resolves: late list must not clobber reopened state
  await fireEvent.press(screen.getByLabelText('关闭历史报告'));
  await waitFor(() => expect(screen.queryByText('历史报告')).toBeNull());
  await fireEvent.press(screen.getByLabelText('历史报告'));
  await waitFor(() => expect(screen.getByText('还没有历史报告')).toBeTruthy());

  await act(async () => { resolveRefresh([olderUnended]); });
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  expect(screen.getByText('还没有历史报告')).toBeTruthy();
  expect(screen.queryByText(/1\/3/)).toBeNull();
});

it('treats bare 403 without membership code as permission-denied and does not reset a newer report on late delete', async () => {
  const endedOld = makeReport('ended-old');
  const endedOldSummary = makeSummary('ended-old', { answered: 1, total: 1 });
  let resolveDelete!: () => void;
  jest.mocked(api.listPracticeReports)
    .mockRejectedValueOnce(Object.assign(new Error('forbidden'), { status: 403 }))
    .mockResolvedValueOnce([endedOldSummary])
    .mockResolvedValueOnce([]);
  jest.mocked(api.getPracticeReport).mockResolvedValueOnce(endedOld);
  jest.mocked(api.deletePracticeReport).mockImplementationOnce(
    () => new Promise<void>((resolve) => { resolveDelete = resolve; }),
  );

  const screen = await render(<PracticeScreen />);
  await waitFor(() => expect(screen.getByLabelText('开始练习').props.accessibilityState?.disabled).not.toBe(true));

  // Bare 403 on history list must NOT offer membership purchase
  await fireEvent.press(screen.getByLabelText('历史报告'));
  await waitFor(() => expect(screen.getByText(/当前账号无法访问这部分内容/)).toBeTruthy());
  expect(screen.queryByText('查看会员')).toBeNull();
  expect(screen.queryByText('重试')).toBeNull();

  // Start a fresh practice so runtime.snapshot().report is a new active report (not ended-old)
  await fireEvent.press(screen.getByLabelText('关闭历史报告'));
  await fireEvent.press(screen.getByLabelText('开始练习'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalled());
  mockVoice.status = 'connected';
  await screen.rerender(<PracticeScreen />);

  // Open history and delete ended-old while active-practice is running
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  try {
    await fireEvent.press(screen.getByLabelText('历史报告'));
    await waitFor(() => expect(screen.getByText(/1\/1/)).toBeTruthy());
    await fireEvent.press(screen.getByLabelText(/^删除报告 /));
    expect(alert).toHaveBeenCalledWith('删除这份报告？', expect.any(String), expect.any(Array));
    const destructive = alert.mock.calls[0][2]?.find((button) => button.style === 'destructive');
    await act(async () => { destructive?.onPress?.(); });
    await waitFor(() => expect(resolveDelete).toBeDefined());

    await act(async () => { resolveDelete(); });
    await waitFor(() => expect(api.deletePracticeReport).toHaveBeenCalledWith('ended-old'));
    await waitFor(() => expect(screen.queryByLabelText('正在删除报告')).toBeNull());
    await fireEvent.press(screen.getByLabelText('关闭历史报告'));
    await waitFor(() => expect(screen.queryByText('历史报告')).toBeNull());
    expect(screen.queryByText('自由练习')).toBeTruthy();
    expect(screen.getByLabelText('结束本轮')).toBeTruthy();
  } finally {
    alert.mockRestore();
  }
});


it('opens a filtered history shortcut without resuming any pending report or touching live audio', async () => {
  jest.mocked(api.listPracticeReports).mockResolvedValueOnce([
    makeSummary('live', { answered: 2, total: 10, mode: 'exam', endedAt: undefined }),
    makeSummary('done', { answered: 1, total: 4, mode: 'list' }),
  ]);
  const screen = await render(<PracticeScreen initialHistory />);
  await waitFor(() => expect(screen.getByText('模拟考试 (1)')).toBeTruthy());
  expect(screen.getAllByLabelText(/^删除报告 /)).toHaveLength(1);
  await fireEvent.press(screen.getByText('模拟考试 (1)'));
  expect(screen.getByText('2/10 题')).toBeTruthy();
  expect(screen.queryByText('1/4 题')).toBeNull();
  await fireEvent.press(screen.getByLabelText('关闭历史报告'));
  expect(mockExitRouter.replace).toHaveBeenCalledWith('/(tabs)/discover');
  expect(mockExitRouter.replace).toHaveBeenCalledTimes(1);
  expect(api.retryPracticeAnswers).not.toHaveBeenCalled();
  expect(startVoiceSession).not.toHaveBeenCalled();
  expect(clearVoiceConversation).not.toHaveBeenCalled();
});

it('closes standalone history once even while the shared navigation gate is locked', async () => {
  jest.mocked(api.listPracticeReports).mockResolvedValueOnce([makeSummary('old')]);
  jest.mocked(api.getPracticeReport).mockResolvedValueOnce(makeReport('old'));
  mockExitRouter.canGoBack.mockReturnValueOnce(true);
  const screen = await render(<PracticeScreen initialHistory />);
  await fireEvent.press(await screen.findByText('1/2 题'));
  await fireEvent.press(await screen.findByLabelText('关闭历史报告'));
  await screen.rerender(<PracticeScreen initialHistory />);
  expect(mockExitRouter.back).toHaveBeenCalledTimes(1);
  expect(mockExitRouter.replace).not.toHaveBeenCalled();
  expect(mockRouter.back).not.toHaveBeenCalled();
  expect(mockRouter.replace).not.toHaveBeenCalled();
});

it('protects active items, verifies target identity on cancel and failure retry without deleting wrong reports', async () => {
  const activeItem = makeSummary('live-stay', { title: '进行中会话', answered: 1, total: 5, endedAt: undefined });
  const keepItem = makeSummary('keep-a', { title: '保留报告A', answered: 1, total: 2 });
  const targetItem = makeSummary('retry-del-b', { title: '待删报告B', answered: 2, total: 3 });
  jest.mocked(api.listPracticeReports)
    .mockResolvedValueOnce([activeItem, keepItem, targetItem])
    .mockResolvedValueOnce([activeItem, keepItem]);
  jest.mocked(api.deletePracticeReport)
    .mockRejectedValueOnce(new Error('network_down'))
    .mockResolvedValueOnce(undefined);

  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  try {
    const screen = await render(<PracticeScreen initialHistory />);
    await waitFor(() => expect(screen.getByText('2/3 题')).toBeTruthy());

    // Active report is protected; only completed reports expose trash buttons
    expect(screen.getByText('进行中')).toBeTruthy();
    expect(screen.queryByLabelText('删除报告 进行中会话')).toBeNull();
    expect(screen.getByLabelText('删除报告 保留报告A')).toBeTruthy();
    expect(screen.getByLabelText('删除报告 待删报告B')).toBeTruthy();

    // Cancel preserves all items and never calls delete API
    await fireEvent.press(screen.getByLabelText('删除报告 待删报告B'));
    expect(alert).toHaveBeenCalledWith('删除这份报告？', expect.stringContaining('待删报告B'), expect.any(Array));
    const cancelBtn = alert.mock.calls[0][2]?.find((button) => button.style === 'cancel');
    await act(async () => { cancelBtn?.onPress?.(); });
    expect(api.deletePracticeReport).not.toHaveBeenCalled();
    expect(screen.getByText('2/3 题')).toBeTruthy();

    // Confirm fails -> shows inline error + retry while keeping rows intact
    await fireEvent.press(screen.getByLabelText('删除报告 待删报告B'));
    const destructiveBtn = alert.mock.calls[1][2]?.find((button) => button.style === 'destructive');
    await act(async () => { destructiveBtn?.onPress?.(); });
    await waitFor(() => expect(screen.getByText('重试')).toBeTruthy());
    await waitFor(() => expect(screen.queryByLabelText('正在删除报告')).toBeNull());
    expect(api.deletePracticeReport).toHaveBeenNthCalledWith(1, 'retry-del-b');
    expect(screen.getByText('2/3 题')).toBeTruthy();

    // Retry re-deletes the exact target report ID and preserves other reports
    await fireEvent.press(screen.getByText('重试'));
    await waitFor(() => expect(api.deletePracticeReport).toHaveBeenNthCalledWith(2, 'retry-del-b'));
    await waitFor(() => expect(screen.queryByText('2/3 题')).toBeNull());
    await waitFor(() => expect(screen.queryByLabelText('正在删除报告')).toBeNull());
    expect(screen.getByText('1/2 题')).toBeTruthy();
    expect(screen.getByText('进行中')).toBeTruthy();
  } finally {
    alert.mockRestore();
  }
});

it('ignores repeated and stale system confirmations without deleting a second report', async () => {
  const target = makeSummary('history-A',{title:'练习A'});
  jest.mocked(api.listPracticeReports).mockResolvedValue([target]);
  const alert = jest.spyOn(Alert,'alert').mockImplementation(() => undefined);
  try {
    const screen = await render(<PracticeScreen />);
    await fireEvent.press(screen.getByLabelText('历史报告'));
    await fireEvent.press(await screen.findByLabelText('删除报告 练习A'));
    const stale = alert.mock.calls[0][2]?.find(button => button.style === 'destructive')?.onPress;
    await fireEvent.press(screen.getByLabelText('关闭历史报告'));
    await act(async () => { stale?.(); });
    expect(api.deletePracticeReport).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('历史报告'));
    await fireEvent.press(await screen.findByLabelText('删除报告 练习A'));
    const confirm = alert.mock.calls[1][2]?.find(button => button.style === 'destructive')?.onPress;
    await act(async () => { confirm?.(); confirm?.(); });
    expect(api.deletePracticeReport).toHaveBeenCalledTimes(1);
  } finally {
    alert.mockRestore();
  }
});

it('closes an expired restored exam without voice or review billing and offers explicit completion', async () => {
  const expired = makeReport('expired', { mode: 'exam', endedAt: undefined,
    deadline: new Date(Date.now() - 5000).toISOString() });
  jest.mocked(api.listPracticeReports).mockResolvedValue([makeSummary(expired.id, { mode: 'exam', endedAt: undefined })]);
  jest.mocked(api.getPracticeReport).mockResolvedValue(expired);
  jest.mocked(api.retryPracticeAnswers).mockResolvedValueOnce(expired);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  try {
    const screen = await render(<PracticeScreen initialHistory />);
    await fireEvent.press(await screen.findByText('1/2 题'));
    await fireEvent.press(await screen.findByText('继续这次练习'));
    const retry = await screen.findByText('生成本轮总评');
    expect(api.savePracticeReport).toHaveBeenCalledTimes(1);
    expect(startVoiceSession).not.toHaveBeenCalled();
    expect(api.analyzePracticeAttempt).not.toHaveBeenCalled();
    expect(api.summarizePracticeReport).not.toHaveBeenCalled();
    await fireEvent.press(retry);
    await waitFor(() => expect(alert).toHaveBeenCalledWith('继续生成本轮点评？', expect.stringContaining('12'), expect.any(Array)));
    expect(api.analyzePracticeAttempt).not.toHaveBeenCalled();
    expect(api.summarizePracticeReport).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('开始新的对练'));
    await act(async () => { await alert.mock.calls[0][2]?.[1].onPress?.(); });
    expect(api.analyzePracticeAttempt).not.toHaveBeenCalled();
  } finally { alert.mockRestore(); }
});

it('cannot submit a paid review without a price and retries only after confirmation', async () => {
  const pending = makeReport('pricing-failed');
  jest.mocked(api.listPracticeReports).mockResolvedValue([makeSummary(pending.id)]);
  jest.mocked(api.getPracticeReport).mockResolvedValue(pending);
  jest.mocked(getLearningReviewPricing).mockRejectedValueOnce(new Error('offline'));
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  try {
    const screen = await render(<PracticeScreen initialHistory />);
    await fireEvent.press(await screen.findByText('1/2 题'));
    const retry = await screen.findByText('继续生成点评与总评');
    await fireEvent.press(retry);
    await waitFor(() => expect(alert).toHaveBeenCalledWith('暂时无法读取 AI 点数规则', expect.any(String)));
    expect(api.analyzePracticeAttempt).not.toHaveBeenCalled();
    expect(api.summarizePracticeReport).not.toHaveBeenCalled();
    await fireEvent.press(retry);
    await waitFor(() => expect(alert).toHaveBeenCalledWith('继续生成本轮点评？', expect.stringContaining('预计消耗 12 点'), expect.any(Array)));
    expect(api.analyzePracticeAttempt).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('返回历史列表'));
    await act(async () => { await alert.mock.calls[1][2]?.[1].onPress?.(); });
    expect(api.analyzePracticeAttempt).not.toHaveBeenCalled();
  } finally { alert.mockRestore(); }
});

it('opening a partial historical report or cancelling its retry cannot authorize a paid review', async () => {
  const pending = makeReport('missing-summary');
  const analysis = {content:'clear',language:'',organization:'',corrected:'',polished:'',version:5 as const};
  const reviewed = {...pending,attempts: pending.attempts.map(a=>({...a,analysis}))};
  jest.mocked(api.listPracticeReports).mockResolvedValue([makeSummary(pending.id)]);
  jest.mocked(api.getPracticeReport).mockResolvedValue(pending);
  jest.mocked(api.analyzePracticeAttempt).mockResolvedValue(reviewed);
  jest.mocked(api.summarizePracticeReport).mockResolvedValue({...reviewed,overall:{
    version:5, overview:'已完成总评',dimensions:Object.fromEntries(practiceDimensions.map(key => [key,{evidence:'observed',description:'描述',suggestion:'建议'}])) as PracticeDimensions,attemptIds:reviewed.attempts.map(a=>a.id),
  }});
  const alert = jest.spyOn(Alert,'alert').mockImplementation(() => undefined);
  try {
    const screen = await render(<PracticeScreen initialHistory />);
    await fireEvent.press(await screen.findByText('1/2 题'));
    const retry = await screen.findByText('继续生成点评与总评');
    expect(api.analyzePracticeAttempt).not.toHaveBeenCalled();
    await fireEvent.press(retry);
    expect(alert).toHaveBeenCalledWith('继续生成本轮点评？',expect.stringContaining('AI 点数'),expect.any(Array));
    await act(async () => { alert.mock.calls[0][2]?.[0].onPress?.(); });
    expect(api.analyzePracticeAttempt).not.toHaveBeenCalled();
    expect(api.summarizePracticeReport).not.toHaveBeenCalled();
    await fireEvent.press(retry);
    const confirm = alert.mock.calls[1][2]?.[1].onPress;
    await act(async () => { confirm?.(); confirm?.(); });
    expect(await screen.findByText('已完成总评')).toBeTruthy();
    expect(api.analyzePracticeAttempt).toHaveBeenCalledTimes(1);
    expect(api.summarizePracticeReport).toHaveBeenCalledTimes(1);
    expect(startVoiceSession).not.toHaveBeenCalled();
  } finally { alert.mockRestore(); }
});
