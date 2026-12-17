import { StyleSheet } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { createRef, useState, type Ref } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import { StudyWorkbench, type StudyWorkbenchHandle, type StudyWorkbenchFeedbackCache } from '@/features/question-bank/components/StudyWorkbench.native';
import { AiOperationFailure } from '@/features/ai/ai-operation-failure.native';
import { ApiClientError } from '@/platform/api-client';
import type { LearningRecord, StudyReviewKind } from '@/features/question-bank/types';
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
let mockAuthenticated = true;
const mockLoginEntry = jest.fn();
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({canAccessApp: mockAuthenticated}) }));
jest.mock('@/features/auth/use-login-entry', () => ({ useLoginEntry: () => mockLoginEntry }));
const mockHasConsent = jest.fn(async () => true);
const mockAcceptConsent = jest.fn(async () => undefined);
const mockPrice = jest.fn();
const quote = {
  accountId: 'a', environment: 'sandbox', ruleVersion: 'r1', available: 90,
  costs: { transcription: 9, opi_refinement: 3, transcription_opi: 12, grammar_correction: 2, transcription_grammar: 11 },
};
const mockReview = jest.fn();
const mockCombined = jest.fn();
const mockLookup = jest.fn();
const mockSave = jest.fn(async (..._args: unknown[]) => undefined);
const mockFeedback = jest.fn();
const mockCheckpoint = jest.fn(async (): Promise<void> => undefined);
const mockAnswer = jest.fn();
const mockPush = jest.fn();
const mockPending = jest.fn(async (_record: unknown, operationId: string) => ({ operationId, environment: 'sandbox', status: 'pending' }));
let mockUuidSequence = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `operation-${++mockUuidSequence}` }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }), usePathname: () => '/question-bank/opi/categories/a/topics/b/study' }));
jest.mock('@/features/ai/ai-client.native', () => ({
  lookupAiOperation: (...args: unknown[]) => mockLookup(...args),
  hasAiConsent: () => mockHasConsent(), acceptAiConsent: () => mockAcceptConsent(),
  getLearningReviewPricing: () => mockPrice(),
  learningReviewCost: (costs: typeof quote.costs, id: string, basis: string) =>
    id === 'sentences900' ? costs.transcription : basis === 'audio' ? costs.transcription_opi : costs.opi_refinement,
  reviewLearningAnswer: async (answer: { transcript?: string; recordingUri?: string }, ...args: unknown[]) =>
    answer.recordingUri ? mockCombined(answer, ...args) : { transcript: answer.transcript, review: await mockReview(answer, ...args) },
}));
jest.mock('@/features/ai/ai-operation-recovery.native', () => ({
  savePendingAiOperation: (...args: [unknown, string]) => mockPending(...args),
  completePendingAiOperation: async (_recordId: string, operationId: string) => ({ aiOperation: { operationId, environment: 'sandbox', status: 'complete' } }),
  abandonPendingAiOperation: jest.fn(async () => undefined),
}));
jest.mock('@/features/sync/learning-sync.native', () => ({ captureLearningWriteContext: () => ({ accountId: 'account-a', generation: 1 }) }));
jest.mock('@/features/question-bank/platform/learning-store.native', () => ({ sqliteLearningStore: { addRecord: (...args: unknown[]) => mockSave(...args) } }));
jest.mock('@/components/ui', () => {
  const actual = jest.requireActual('@/components/ui');
  const { View } = jest.requireActual('react-native');
  return { ...actual, BottomSheet: ({ children, visible }: { children: React.ReactNode; visible: boolean }) => visible ? <View>{children}</View> : null };
});
const review = { grammar: { correctedText: 'We are ready.', issues: [] }, polishedText: 'We are ready to depart.', promptVersion: 'deepseek-review:v1' as const };
function Harness({ readOnly = false, kind = 'opi-analysis', card = 'q1', recording = 'file:///one.m4a', sessionId = 'study-1', initialAnswer = 'My previous answer.', token, initialFeedback, workbenchRef, feedbackCacheRef, notes, onNoteChange = jest.fn(), onNoteCompleted, onBeforeLogin, withReviewSource = true }: {
  readOnly?: boolean;
  withReviewSource?: boolean;
  onBeforeLogin?: () => Promise<string>;
  onNoteCompleted?: () => void;
  notes?: string; onNoteChange?: (text: string) => void;
  initialAnswer?: string; token?: string;
  kind?: StudyReviewKind; card?: string; recording?: string; sessionId?: string;
  initialFeedback?: LearningRecord['aiResult']; workbenchRef?: Ref<StudyWorkbenchHandle>;
  feedbackCacheRef?: { current: StudyWorkbenchFeedbackCache | undefined };
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const answerKey = `${sessionId}:${card}`;
  const answer = answers[answerKey] ?? initialAnswer;
  const [editingTab, setEditingTab] = useState<'mine' | 'notes'>();
  return <StudyWorkbench readOnly={readOnly} activeTab={notes === undefined ? 'mine' : 'notes'} answerText={answer} bankId={kind === 'exact-match' ? 'sentences900' : 'opi'} bankTitle="OPI" cardKey={card}
    sourceCardId="original-q" newRecordingToken={token} reviewSource={withReviewSource ? { bankId: kind === 'exact-match' ? 'sentences900' : 'opi', categoryId: 'c', topicId: 't', version: 1, checksum: 'a'.repeat(64) } : undefined} categoryTitle="运行" topicTitle="飞行" questionText="Question" noteText={notes ?? ''} referenceContent={null} referenceLabel="参考答案"
    reviewKind={kind} recordingUri={recording} sessionId={sessionId} sessionStartedAt={new Date().toISOString()} tabs={['mine']}
    initialFeedback={initialFeedback} feedbackCacheRef={feedbackCacheRef} ref={workbenchRef} editingTab={editingTab}
    swipeGesture={Gesture.Pan().enabled(false)} learningStore={{ addRecord: mockSave }}
    onAnswerChange={(value) => { mockAnswer(value); setAnswers((current) => ({ ...current, [answerKey]: value })); }} onFeedback={mockFeedback} onBeforeAiOperation={mockCheckpoint} onBeforeLogin={onBeforeLogin}
    onNoteCompleted={onNoteCompleted} onNoteChange={onNoteChange} onRetrySave={jest.fn()} onEditingTabChange={setEditingTab} onTabChange={jest.fn()} />;
}
beforeEach(() => {
  jest.clearAllMocks(); mockAuthenticated = true; mockHasConsent.mockResolvedValue(true); mockPrice.mockResolvedValue(quote); mockLookup.mockResolvedValue({ state: 'missing' });
  mockCombined.mockResolvedValue({ transcript: 'We are ready.', review, aiPoints: { charged: 10, remaining: 90 } });
  mockReview.mockResolvedValue(review);
});

async function score(screen: Awaited<ReturnType<typeof render>>) { await act(() => fireEvent.press(screen.getByLabelText('AI评分'))); }
it('keeps the note editor and blurred content ahead of delayed storage without affecting answer actions', async () => {
  const save = jest.fn();
  const screen = await render(<Harness notes="原笔记" onNoteChange={save} />);
  await fireEvent.press(screen.getByLabelText('编辑我的笔记'));
  await fireEvent.changeText(screen.getByLabelText('我的笔记'), '你好 ATC\n第二行');
  expect(screen.getByLabelText('我的笔记').props.value).toBe('你好 ATC\n第二行');
  await screen.rerender(<Harness notes="你" onNoteChange={save} />);
  expect(screen.getByLabelText('我的笔记').props.value).toBe('你好 ATC\n第二行');
  await fireEvent(screen.getByLabelText('我的笔记'), 'blur');
  expect(screen.getByText('你好 ATC\n第二行')).toBeTruthy();
  expect(save).toHaveBeenCalledWith('你好 ATC\n第二行');
  expect(mockAnswer).not.toHaveBeenCalled();
  expect(mockCombined).not.toHaveBeenCalled();
});
it('leaves fresh recordings local and uploads once for a requested review', async () => {
  const screen = await render(<Harness initialAnswer="" token="fresh1" />);
  expect(mockCombined).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('转写')).toBeNull();
  expect(screen.getByLabelText('编辑我的回答').props.accessibilityState.disabled).toBe(false);
  await score(screen);
  await waitFor(() => expect(mockCombined).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getAllByText('We are ready.').length).toBeGreaterThan(0));
  expect(mockAcceptConsent).not.toHaveBeenCalled(); expect(mockReview).not.toHaveBeenCalled();
});
it('analyzes current editable text, never overwrites it with another transcription', async () => {
  const screen = await render(<Harness />);
  await fireEvent.press(screen.getByLabelText('编辑我的回答'));
  await fireEvent.changeText(screen.getByLabelText('我的回答'), 'Edited answer.');
  await fireEvent(screen.getByLabelText('我的回答'), 'blur');
  await score(screen);
  await waitFor(() => expect(mockReview).toHaveBeenCalledWith(expect.objectContaining({ transcript: 'Edited answer.', source: expect.objectContaining({ bankId: 'opi' }) }), expect.any(AbortSignal), expect.any(String)));
  expect(mockCombined).not.toHaveBeenCalled();
});
it('never uploads automatically on recording, remount, or review restoration', async () => {
  const cache = { current: undefined as StudyWorkbenchFeedbackCache | undefined };
  const screen = await render(<Harness initialAnswer="" token="fresh2" feedbackCacheRef={cache} />);
  await screen.unmount();
  const second = await render(<Harness initialAnswer="" token="fresh2" feedbackCacheRef={cache} />);
  expect(mockCombined).not.toHaveBeenCalled();
  expect(mockReview).not.toHaveBeenCalled();
  expect(mockHasConsent).not.toHaveBeenCalled();
  await second.unmount();
});
it('requires first manual consent, and cancellation retains the recording without a cloud request', async () => {
  mockHasConsent.mockResolvedValue(false);
  const screen = await render(<Harness initialAnswer="" />);
  await score(screen);
  await waitFor(() => expect(screen.getByLabelText('AI 数据处理提示')).toBeTruthy());
  expect(mockCombined).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('暂不使用'));
  expect(mockAcceptConsent).not.toHaveBeenCalled(); expect(mockCombined).not.toHaveBeenCalled();
});
it.each(['', 'New text.'])('uses cloud scoring and the same price for 900 audio and text %s', async initialAnswer => {
  const screen = await render(<Harness kind="exact-match" initialAnswer={initialAnswer} />);
  expect(screen.getByText('AI评分 · 9 点')).toBeTruthy();
  await score(screen);
  const sent = initialAnswer ? mockReview : mockCombined;
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
  const input = sent.mock.calls[0][0];
  expect(input.source.bankId).toBe('sentences900');
  if (initialAnswer) {
    expect(input.transcript).toBe(initialAnswer);
    expect(input.recordingUri).toBeUndefined();
  } else {
    expect(input.recordingUri).toBe('file:///one.m4a');
    expect(input.transcript).toBeUndefined();
  }
});
it('shows a price change before requesting a new review', async () => {
  const screen = await render(<Harness />);
  mockPrice.mockResolvedValue({ ...quote, costs: { ...quote.costs, opi_refinement: 5 } });
  await score(screen);
  expect(mockReview).not.toHaveBeenCalled();
  expect(screen.getByText('AI评分 · 5 点')).toBeTruthy();
  await score(screen);
  await waitFor(() => expect(mockReview).toHaveBeenCalledTimes(1));
});
it('recovers the first completed result after an uncertain request without uploading again', async () => {
  mockCombined.mockRejectedValueOnce(new ApiClientError('ai_timeout', 503));
  const screen = await render(<Harness initialAnswer="" />);
  await score(screen);
  await waitFor(() => expect(screen.getByTestId('study-workbench-ai-retry')).toBeTruthy());
  expect(StyleSheet.flatten(screen.getByTestId('study-workbench-ai-retry').props.style).minHeight).toBeGreaterThanOrEqual(44);
  mockLookup.mockResolvedValue({ state: 'completed', result: { transcript: 'Recovered words.', review } });
  await score(screen);
  await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith('Recovered words.'));
  expect(mockCombined).toHaveBeenCalledTimes(1);
});
it('queries uncertain operations before retry and does not duplicate a pending provider task', async () => {
  mockReview.mockRejectedValueOnce(new Error('network_error'));
  const screen = await render(<Harness />); await score(screen);
  await waitFor(() => expect(screen.getByTestId('study-workbench-ai-retry')).toBeTruthy());
  mockLookup.mockResolvedValue({ state: 'pending' });
  await score(screen);
  await waitFor(() => expect(screen.getByText(/上一项 AI 任务/)).toBeTruthy());
  expect(mockReview).toHaveBeenCalledTimes(1);
});
it('does not deliver a late result into another card or send an old delayed checkpoint', async () => {
  let release!: () => void;
  mockCheckpoint.mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve; }));
  const screen = await render(<Harness />); await score(screen);
  await waitFor(() => expect(mockCheckpoint).toHaveBeenCalledTimes(1));
  await screen.rerender(<Harness card="q2" />);
  await act(() => release()); expect(mockReview).not.toHaveBeenCalled();
});
it('cancels a pending operation without rendering a false failure', async () => {
  mockReview.mockImplementationOnce((_input, signal: AbortSignal) => new Promise((_resolve, reject) => { signal.addEventListener('abort', () => reject(new Error('request_aborted'))); }));
  const screen = await render(<Harness />); await score(screen);
  await waitFor(() => expect(mockReview).toHaveBeenCalledTimes(1));
  await fireEvent.press(screen.getByLabelText('取消当前 AI 操作'));
  await waitFor(() => expect(screen.queryByLabelText('取消当前 AI 操作')).toBeNull());
  expect(screen.queryByTestId('study-workbench-ai-retry')).toBeNull();
});
it('does not spend quota before the learning checkpoint is saved', async () => {
  mockCheckpoint.mockRejectedValueOnce(new Error('learning_save_failed'));
  const screen = await render(<Harness />); await score(screen);
  await waitFor(() => expect(screen.getByText(/本次学习暂未保存/)).toBeTruthy());
  expect(mockReview).not.toHaveBeenCalled();
});
it('quota failure keeps existing answer and has no misleading retry action', async () => {
  mockReview.mockRejectedValueOnce(new AiOperationFailure('polish', 'authorization', 'insufficient_ai_points', 'A-TEST-00', false, 'none', '额度不足', 403));
  const screen = await render(<Harness />); await score(screen);
  await waitFor(() => expect(screen.getByText('额度不足')).toBeTruthy());
  expect(screen.queryByTestId('study-workbench-ai-retry')).toBeNull(); expect(mockAnswer).not.toHaveBeenCalled();
});
it.each([true, false])('opens valid AI diagnostic feedback with question context available: %s', async (withReviewSource) => {
  if (withReviewSource) mockReview.mockRejectedValueOnce(new ApiClientError('invalid_asr_model', 400, 'request-asr'));
  const screen = await render(<Harness withReviewSource={withReviewSource} />);
  await score(screen);
  await waitFor(() => expect(screen.getByLabelText('提交 AI 诊断')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('提交 AI 诊断'));
  expect(mockPush).toHaveBeenCalledWith({
    pathname: '/info/[slug]',
    params: {
      slug: 'feedback', source: withReviewSource ? 'study' : 'profile',
      sourceRoute: '/question-bank/opi/categories/a/topics/b/study',
      feature: 'ai', correlationId: expect.stringMatching(/^A-/),
      ...(withReviewSource ? {
        bankId: 'opi', categoryId: 'c', topicId: 't', cardId: 'original-q',
        bankVersion: '1', bankChecksum: 'a'.repeat(64),
      } : {}),
    },
  });
  expect(screen.queryByTestId('study-workbench-ai-retry')).toBeNull();
  expect(mockAnswer).not.toHaveBeenCalled();
});
it('renders structured categories and hides all empty issue sections', async () => {
  mockReview.mockResolvedValueOnce({ ...review, analysis: { module: 'opi', offTopic: null, grammarErrors: [], polishedText: 'Clear response.' } });
  const screen = await render(<Harness />); await score(screen);
  await waitFor(() => expect(screen.getByText('未发现明显问题。')).toBeTruthy());
  expect(screen.queryByText('语法错误')).toBeNull(); expect(screen.queryByText('偏离题目要求')).toBeNull(); expect(screen.getByText('Clear response.')).toBeTruthy();
});
it('allows flushing and preserves category feedback through collapse without reprocessing', async () => {
  const ref = createRef<StudyWorkbenchHandle>(); const cache = { current: undefined as StudyWorkbenchFeedbackCache | undefined };
  const screen = await render(<Harness workbenchRef={ref} feedbackCacheRef={cache} />); await score(screen);
  await waitFor(() => expect(screen.getByText('We are ready to depart.')).toBeTruthy());
  await act(() => ref.current!.flushAutoSave()); await screen.unmount();
  const remounted = await render(<Harness workbenchRef={ref} feedbackCacheRef={cache} />);
  expect(remounted.getByText('We are ready to depart.')).toBeTruthy(); expect(mockReview).toHaveBeenCalledTimes(1);
});

it('does not complete note teaching on typing, dictation updates or blur, only on explicit saved completion', async () => {
  const completed=jest.fn(), save=jest.fn();
  const screen=await render(<Harness notes="" onNoteChange={save} onNoteCompleted={completed}/>);
  await fireEvent.press(screen.getByLabelText('编辑我的笔记'));
  await fireEvent.changeText(screen.getByLabelText('我的笔记'), '一');
  expect(completed).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText('我的笔记'), '一段完整笔记');
  await fireEvent(screen.getByLabelText('我的笔记'), 'blur');
  expect(completed).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('编辑我的笔记'));
  await fireEvent.press(screen.getByLabelText('完成我的笔记'));
  await waitFor(()=>expect(completed).toHaveBeenCalledTimes(1));
  expect(save).toHaveBeenLastCalledWith('一段完整笔记');
});

it('saves before asking a guest to log in, without uploading audio or consuming AI quota', async () => {
  mockAuthenticated = false;
  const screen = await render(<Harness />);
  await score(screen);
  await waitFor(() => expect(mockLoginEntry).toHaveBeenCalled());
  expect(mockReview).not.toHaveBeenCalled();

  expect(mockCombined).not.toHaveBeenCalled();
});
it('keeps guest answers and recording on a failed login handoff and allows retry without AI upload', async () => {
  mockAuthenticated = false;
  const handoff = jest.fn().mockRejectedValueOnce(new Error('disk_busy')).mockResolvedValueOnce('saved-study');
  const screen = await render(<Harness onBeforeLogin={handoff} />);
  await score(screen);
  await waitFor(() => expect(screen.getByText('学习内容暂未保存，暂时无法登录。请重试，录音与作答仍保留在当前页面。')).toBeTruthy());
  expect(mockLoginEntry).not.toHaveBeenCalled();
  expect(screen.getByText('My previous answer.')).toBeTruthy();
  expect(mockAnswer).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('study-workbench-ai-retry'));
  await waitFor(() => expect(mockLoginEntry).toHaveBeenCalledWith(expect.stringContaining('loginResume=saved-study'), expect.any(String)));
  expect(mockReview).not.toHaveBeenCalled();

  expect(mockCombined).not.toHaveBeenCalled();
});


it('shares 900 cloud feedback with voice only after saving and reuses the assessed version', async () => {
  const ref = createRef<StudyWorkbenchHandle>();
  const display = { version: 1, basis: 'audio', answerText: 'Question', status: 'completed',
    blocks: [{ kind: 'text', text: '缺少呼号', fallback: '缺少呼号' }] };
  mockCombined.mockResolvedValueOnce({ transcript: 'Question', review: { ...review, display } });
  await render(<Harness kind="exact-match" initialAnswer="" workbenchRef={ref} />);
  let result: string | undefined;
  await act(async () => { result = await ref.current!.reviewFromVoice(); });
  expect(result).toContain('缺少呼号');
  await act(async () => { await ref.current!.reviewFromVoice(); });
  expect(mockCombined).toHaveBeenCalledTimes(1);
  expect(mockReview).not.toHaveBeenCalled();
  expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({ feedbackCount: 1, aiResult: expect.objectContaining({ transcript: 'Question', display }) }), expect.anything());
});

it('returns existing cloud analysis to voice only after saving the same feedback', async () => {
  const ref = createRef<StudyWorkbenchHandle>();
  await render(<Harness workbenchRef={ref} />);
  let result: string | undefined;
  await act(async () => { result = await ref.current!.reviewFromVoice(); });
  expect(result).toContain('We are ready to depart.');
  expect(result).toContain('不添加不存在的分数');
  expect(mockReview).toHaveBeenCalledTimes(1);
  expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({ aiResult: expect.objectContaining({ polishedText: 'We are ready to depart.' }) }), expect.anything());
});

it('does not report successful voice scoring if its result cannot be saved', async () => {
  const ref = createRef<StudyWorkbenchHandle>();
  await render(<Harness kind="exact-match" initialAnswer="Question" workbenchRef={ref} />);
  mockSave.mockRejectedValueOnce(new Error('disk_unavailable'));
  await act(async () => { await expect(ref.current!.reviewFromVoice()).rejects.toThrow('voice_answer_save_failed'); });
});

it('reports unavailable voice scoring without inventing a result after provider failure', async () => {
  const ref = createRef<StudyWorkbenchHandle>();
  await render(<Harness workbenchRef={ref} />);
  mockReview.mockRejectedValueOnce(new Error('network_error'));
  let result: string | undefined;
  await act(async () => { result = await ref.current!.reviewFromVoice(); });
  expect(result).toContain('评分未完成');
  expect(result).not.toContain('We are ready');
});


it('keeps shared answers and notes readable while blocking edits, AI and automatic uploads', async () => {

  const screen = await render(<Harness readOnly initialAnswer="Student answer" token="student-recording" />);
  expect(screen.getByText('Student answer')).toBeTruthy();
  expect(screen.getByLabelText('编辑我的回答').props.accessibilityState.disabled).toBe(true);
  expect(screen.getByLabelText('AI评分').props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(screen.getByLabelText('AI评分'));
  await fireEvent.press(screen.getByLabelText('编辑我的回答'));
  await screen.rerender(<Harness readOnly notes="Student note" />);
  expect(screen.getByText('Student note')).toBeTruthy();
  expect(screen.getByLabelText('编辑我的笔记').props.accessibilityState.disabled).toBe(true);
  expect(mockCombined).not.toHaveBeenCalled();
  expect(mockReview).not.toHaveBeenCalled(); expect(mockSave).not.toHaveBeenCalled();
});

it('saves ordered feedback, shows a single answer and clears its review as soon as the answer changes', async () => {
  const ref = createRef<StudyWorkbenchHandle>();
  const display = {
    version: 1, status: 'completed', basis: 'audio', answerText: 'FL310.',
    blocks: [{ kind: 'text', title: '信息缺失', text: '漏报最低燃油。', fallback: '漏报最低燃油。' }],
  };
  mockCombined.mockResolvedValueOnce({
    transcript: display.answerText, rawTranscript: 'Flight level three one zero.', review: { ...review, display },
  });
  const screen = await render(<Harness initialAnswer="" workbenchRef={ref} />);
  await score(screen);
  await waitFor(() => expect(screen.getByText('漏报最低燃油。')).toBeTruthy());
  expect(screen.getAllByText('FL310.')).toHaveLength(1);
  expect(screen.queryByText(/本次转写|分析时的回答|Flight level three|We are ready/)).toBeNull();
  await act(async () => ref.current!.flushAutoSave());
  expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
    aiResult: expect.objectContaining({ display, analyzedTranscript: display.answerText }),
  }), expect.anything());
  await fireEvent.press(screen.getByLabelText('编辑我的回答'));
  await fireEvent.changeText(screen.getByLabelText('我的回答'), 'New answer.');
  expect(screen.queryByText('漏报最低燃油。')).toBeNull();
  expect(screen.queryByTestId('study-workbench-ai-region')).toBeNull();
  expect(mockReview).not.toHaveBeenCalled();
});

it('restores display-only results and never labels a later edit as reviewed', async () => {
  const initialFeedback: LearningRecord['aiResult'] = {
    questionId: 'q', transcript: 'My previous answer.',
    display: { version: 1, status: 'completed', basis: 'text', answerText: 'My previous answer.',
      blocks: [{ kind: 'text', title: '画面描述', text: '描述与画面一致。', fallback: '描述与画面一致。' }] },
  };
  const screen = await render(<Harness initialFeedback={initialFeedback} />);
  expect(screen.getByText('基于文字')).toBeTruthy();
  expect(screen.getByText('描述与画面一致。')).toBeTruthy();
  await screen.rerender(<Harness initialFeedback={initialFeedback} initialAnswer="Changed elsewhere." />);
  expect(screen.queryByText('描述与画面一致。')).toBeNull();
  expect(mockReview).not.toHaveBeenCalled();
});

it('keeps live captions attached to audio and sends only text after a manual change', async () => {
  const screen = await render(<Harness initialAnswer="Live caption." token="raw-recording" />);
  await score(screen);
  expect(mockCombined).toHaveBeenCalledTimes(1);
  expect(mockCombined.mock.calls[0][0].transcript).toBeUndefined();
  expect(mockReview).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('编辑我的回答'));
  await fireEvent.changeText(screen.getByLabelText('我的回答'), 'My correction.');
  await fireEvent(screen.getByLabelText('我的回答'), 'blur');
  expect(screen.getByText('AI评分 · 3 点')).toBeTruthy();
  await score(screen);
  expect(mockReview).toHaveBeenCalledTimes(1);
  expect(mockReview.mock.calls[0][0].recordingUri).toBeUndefined();
  expect(mockReview.mock.calls[0][0].transcript).toBe('My correction.');
  expect(mockCombined).toHaveBeenCalledTimes(1);
});

it('does not fall back to sending a recording if a learner erases edited text', async () => {
  const screen = await render(<Harness />);
  await fireEvent.press(screen.getByLabelText('编辑我的回答'));
  await fireEvent.changeText(screen.getByLabelText('我的回答'), '');
  await fireEvent(screen.getByLabelText('我的回答'), 'blur');
  expect(screen.getByLabelText('AI评分').props.accessibilityState.disabled).toBe(true);
  await score(screen);
  expect(mockCombined).not.toHaveBeenCalled();
  expect(mockReview).not.toHaveBeenCalled();
});

it('never submits a recording on insufficient credit and requires an explicit retry', async () => {
  mockPrice.mockResolvedValue({ ...quote, available: 1 });
  const screen = await render(<Harness initialAnswer="" />);
  await score(screen);
  expect(screen.getByText(/当前 AI 额度不足/)).toBeTruthy();
  expect(mockCombined).not.toHaveBeenCalled();
  expect(mockPending).not.toHaveBeenCalled();
});

it('drops a late response when a new recording replaces the current answer', async () => {
  let finish!: (response: unknown) => void;
  mockCombined.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const screen = await render(<Harness initialAnswer="" token="old" />);
  await score(screen);
  await waitFor(() => expect(mockCombined).toHaveBeenCalledTimes(1));
  await screen.rerender(<Harness initialAnswer="" token="new" recording="file:///different.m4a" />);
  await act(() => finish({ transcript: 'Old answer.', review }));
  expect(screen.queryByText('Old answer.')).toBeNull();
  expect(mockAnswer).not.toHaveBeenCalled();
  expect(mockFeedback).not.toHaveBeenCalled();
});

it('keeps the full answer readable without clamping and disables scoring without any input', async () => {
  const text = 'Request clearance to proceed direct. '.repeat(50).trim();
  const filled = await render(<Harness initialAnswer={text} recording="" />);
  expect(filled.getByText(text).props.numberOfLines).toBeUndefined();
  await filled.unmount();
  const empty = await render(<Harness initialAnswer="" recording="" />);
  expect(empty.getByLabelText('AI评分').props.accessibilityState.disabled).toBe(true);
  expect(mockCombined).not.toHaveBeenCalled();
  expect(mockReview).not.toHaveBeenCalled();
});
