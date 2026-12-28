import { classifyRequestError, type ClassifiedRequestError } from '@/platform/request-error';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { GestureDetector as MockGestureDetector, State, type GestureType } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { Alert, Platform, Text as MockText, View as MockView } from 'react-native';
import { QuestionBankStudyScreen } from '../components/QuestionBankStudyScreen.native';
import { sqliteLearningStore } from '../platform/learning-store.native';
import data from '../data/question-bank.json';
import type { QuestionBankDataset, QuestionBankStudyItem, QuestionBankStudyPackage } from '../types';
import { captureStudyReview } from '../lib/study-review.native';
jest.mock('@/features/vocabulary/speech', () => ({ speakVocabulary: jest.fn(async () => true), stopVocabularySpeech: jest.fn(async () => {}) }));
jest.mock('@/features/learning-collaboration/TeachingRecordingControl', () => ({ TeachingRecordingControl: () => null }));
const mockEntitlement: { snapshot: { membership: { active: boolean; expiresAt: string } } } = { snapshot: { membership: { active: false, expiresAt: '2020-01-01T00:00:00Z' } } };
let mockNote = '';
const mockAssetRetry = jest.fn();
let mockAssetFailure: ClassifiedRequestError | undefined;
const mockRouter = { push: jest.fn(), dismissTo: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true), back: jest.fn() };
let mockSystemBack: (() => void) | undefined;
const mockToggleFavorite = jest.fn();
const mockAnnotationFlush = jest.fn(async () => true);
const mockToggleTag = jest.fn();
jest.mock('@/features/native-commercial-testflight/commerce-entitlement-events', () => ({ getCommerceEntitlementSnapshot: () => mockEntitlement, subscribeCommerceEntitlementChanges: () => () => {} }));
jest.mock('../data/repository.native', () => ({ getEmbeddedQuestionBanks: () => [] }));
jest.mock('@/platform/product-clicks.native', () => ({ trackProductClick: jest.fn(), setClickStudyContext: jest.fn() }));
jest.mock('expo-router', () => ({ usePathname: () => '/question-bank/opi', useFocusEffect: (callback: () => void) => jest.requireActual('react').useEffect(callback, [callback]), useRouter: () => mockRouter }));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context/jest/mock').default, SafeAreaView: MockView, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@react-navigation/native', () => ({
  NavigationContext: jest.requireActual('react').createContext(undefined),
  usePreventRemove: (enabled: boolean, callback: () => void) => {
    jest.requireActual('react').useEffect(() => {
      if (enabled) mockSystemBack = callback;
      return () => { if (mockSystemBack === callback) mockSystemBack = undefined; };
    }, [enabled, callback]);
  },
}));
jest.mock('../lib/catalog-practice.native', () => ({ loadCatalogPractice: jest.fn() }));
jest.mock('../hooks/useStudyCatalog.native', () => ({ useStudyCatalog: () => [] }));
jest.mock('../lib/catalog-progress', () => ({ loadCatalogProgress: async () => ({}) }));
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => true }));
jest.mock('../hooks/useQuestionBankAsset', () => ({ QuestionBankAssetResolverContext: jest.requireActual('react').createContext(undefined), useQuestionBankAsset: () => ({ resolving: false, unavailable: Boolean(mockAssetFailure), failure: mockAssetFailure, error: mockAssetFailure?.title, retry: mockAssetRetry }) }));
jest.mock('../hooks/useQuestionBankAudioPreload', () => ({ useQuestionBankAudioPreload: jest.fn() }));
jest.mock('../annotations/use-question-annotations-with-save.native', () => ({ useQuestionAnnotations: () => ({ flushPendingSaves: mockAnnotationFlush, toggleTag: mockToggleTag, entry: mockNote ? { note: mockNote, highlights: [], tagIds: [] } : undefined, highlightDefinitions: jest.requireActual('../annotations/types').DEFAULT_ANNOTATION_HIGHLIGHTS, tagDefinitions: jest.requireActual('../annotations/types').DEFAULT_ANNOTATION_TAGS, store: { entries: {} } }) }));
jest.mock('../platform/network-service', () => ({ getConnectivity: async () => 'online', subscribeConnectivity: () => () => {} }));
jest.mock('@/features/vocabulary/progress-store', () => ({ useWordFavorites: () => ({ ready: true, isFavorite: () => false, toggleFavorite: mockToggleFavorite }) }));
jest.mock('../static-word-lookup/repository', () => ({ hasStaticWordLookup: () => true, getStaticWordLookupEntries: () => [], findStaticWordLookup: (word: string) => ({ word, aviationMeaning: '偏航' }) }));
function MockPlaybackEvents({ onPlaybackStart, onPlayed }: { onPlaybackStart?: () => void; onPlayed?: () => void }) {
  return <MockView>
    <MockText onPress={onPlaybackStart}>请求播放原音</MockText>
    <MockText onPress={onPlayed}>原音已实际播放</MockText>
  </MockView>;
}
jest.mock('../components/ExamQuestionAudio.native', () => ({ ExamQuestionAudio: ({ practiceControls, ...events }: { practiceControls?: React.ReactNode; onPlayed?: () => void; onPlaybackStart?: () => void }) => <MockView><MockText>自动播放题目</MockText><MockPlaybackEvents {...events} />{practiceControls}</MockView> }));
jest.mock('../components/ExamSpeakingPractice.native', () => ({ ExamSpeakingPractice: () => <MockText>口语作答</MockText> }));
jest.mock('../components/StudyCardStack', () => ({ StudyCardStack: ({ primary, transcript, workbench, revealed }: { primary: React.ReactNode; transcript: React.ReactNode; workbench: React.ReactNode; revealed: boolean }) => <MockView>{primary}{revealed ? <>{transcript}{workbench}</> : null}</MockView> }));
jest.mock('../export/SentenceExportScreen', () => ({
  SentenceExportScreen: ({ onBack }: { onBack: () => void }) => <MockText onPress={onBack}>关闭导出</MockText>,
}));
jest.mock('../components/StudyAudioPlayer', () => ({ StudyAudioPlayer: MockPlaybackEvents }));
jest.mock('../components/ImageQuestionCard', () => ({ ImageQuestionCard: ({ imageAlt }: { imageAlt: string }) => <MockText>{imageAlt}</MockText> }));
jest.mock('../components/SpeakingPracticePanel', () => ({ SpeakingPracticePanel: () => null }));
jest.mock('../components/StudyWorkbench.native', () => ({
  StudyWorkbench: ({ activeTab, swipeGesture }: { activeTab: string; swipeGesture: GestureType }) => (
    <MockGestureDetector gesture={swipeGesture}>
      <MockView><MockText>AI工作台</MockText><MockText testID="active-workbench-tab">{activeTab}</MockText></MockView>
    </MockGestureDetector>
  ),
}));
jest.mock('../platform/learning-store.native', () => ({ migrateLegacyCardState: (state: unknown) => state, sqliteLearningStore: { getTopicStates: jest.fn(async () => ({})), addRecord: jest.fn(async () => undefined), saveCardState: jest.fn(async () => undefined) } }));
jest.mock('../recording/recording-repository', () => ({ recordingRepository: { cleanupSession: jest.fn(), discard: jest.fn(), retainSessionForLogin: jest.fn(), releaseSessionFromLogin: jest.fn() } }));
function paper(mixed = true): QuestionBankStudyPackage {
  const dataset = data[0] as QuestionBankDataset; const category = dataset.categories[0]; const topic = category.topics[0];
  const items: QuestionBankStudyItem[] = Array.from({ length: 20 }, (_, index) => ({ id: `item-${index}`, dataset, category, topic, card: { id: `card-${index}`, taskTitle: `题目 ${index + 1}`, audioText: '隐藏题干原文', choices: ['正确选项', '另一个选项'], correctChoiceIndex: 0 } }));
  if (mixed) items.push({ ...items[0], id: 'opi-item', dataset: { ...dataset, id: 'opi', study: { ...dataset.study, interaction: 'speaking' } }, card: { id: 'opi-card', taskTitle: 'OPI', audioText: 'Question' } });
  return { id: 'screen-paper', startedAt: '2026-09-09T00:00:00.000Z', progressMode: 'session-only', items, record: { id: 'screen-record', bankId: 'mock_exam', bankTitle: '模拟考试', categoryTitle: 'ICAO 4 初考', topicTitle: '听力', recordType: 'mock_exam', mockExam: { examType: 'icao4-first', mode: 'custom', moduleIds: mixed ? ['listening', 'opi'] : ['listening'], sectionCounts: [] } } };
}
beforeEach(() => { mockAssetFailure = undefined; jest.clearAllMocks(); mockRouter.canGoBack.mockReturnValue(true); mockSystemBack = undefined; mockAnnotationFlush.mockResolvedValue(true); mockNote = ''; mockEntitlement.snapshot.membership = { active: false, expiresAt: '2020-01-01T00:00:00Z' }; });
it('preserves the exam on save failure and permits leaving only after explicit confirmation', async () => {
  const onReturn = jest.fn();
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  jest.mocked(sqliteLearningStore.addRecord).mockRejectedValueOnce(new Error('storage_failed'));
  const screen = await render(<QuestionBankStudyScreen studyPackage={paper()} onReturn={onReturn} />);
  await waitFor(() => expect(screen.getByText('自动播放题目')).toBeTruthy());
  expect(screen.queryByText('仍然返回')).toBeNull();
  await fireEvent.press(screen.getByText('交卷'));
  await waitFor(() => expect(screen.getByText('学习报告保存失败，请重试。')).toBeTruthy());
  expect(onReturn).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('仍然返回'));
  expect(onReturn).not.toHaveBeenCalled();
  expect(alert.mock.calls[0][1]).toContain('尚未保存的本次作答可能丢失');
  await act(async () => { alert.mock.calls[0][2]?.find(button => button.text === '仍然返回')?.onPress?.(); });
  expect(onReturn).toHaveBeenCalledTimes(1);
  expect(sqliteLearningStore.addRecord).toHaveBeenCalledTimes(1);
  alert.mockRestore();
});
it('keeps mock answers intact on cancelled back, then saves an early exit once', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  try {
    const screen = await render(<QuestionBankStudyScreen studyPackage={paper()} onReturn={() => {}} returnLabel="返回模拟练习" />);
    await waitFor(() => expect(screen.getByText('自动播放题目')).toBeTruthy());
    expect(screen.getByText('第 1 / 21 题')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('返回模拟练习'));
    await waitFor(() => expect(alert).toHaveBeenCalledWith('退出本次模拟练习？', expect.any(String), expect.any(Array)));
    expect(sqliteLearningStore.addRecord).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('下一题'));
    await fireEvent.press(screen.getByLabelText('返回模拟练习'));
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(2));
    await act(async () => { alert.mock.calls[1][2]?.find(button => button.text === '确认退出')?.onPress?.(); });
    await waitFor(() => expect(sqliteLearningStore.addRecord).toHaveBeenCalledTimes(1));
    expect(jest.mocked(sqliteLearningStore.addRecord).mock.calls[0][0].reason).toBe('abort');
  } finally {
    alert.mockRestore();
  }
});

it('runs sequentially with no answer/tool/previous controls, shows listening score, then ends into the same record', async () => {
  const screen = await render(<QuestionBankStudyScreen studyPackage={paper()} onReturn={() => {}} />);
  await waitFor(() => expect(screen.getByText('自动播放题目')).toBeTruthy());
  expect(screen.queryByText('上一题')).toBeNull(); expect(screen.queryByText('答案')).toBeNull(); expect(screen.queryByText('AI工作台')).toBeNull(); expect(screen.queryByText('隐藏题干原文')).toBeNull();
  for (let index = 0; index < 19; index += 1) await fireEvent.press(screen.getByLabelText('下一题'));
  await fireEvent.press(screen.getByLabelText('提交听力'));
  await waitFor(() => expect(screen.getByText('听力成绩')).toBeTruthy());
  expect(screen.getByText('0 / 50')).toBeTruthy(); expect(screen.getByText('2 级')).toBeTruthy(); expect(screen.queryByText('查看本次记录')).toBeNull();
  await fireEvent.press(screen.getByText('进入下一板块'));
  await waitFor(() => expect(screen.getByText('口语作答')).toBeTruthy());
  await fireEvent.press(screen.getByText('交卷'));
  await waitFor(() => expect(screen.getByText('本次模拟考试已结束')).toBeTruthy());
  expect(screen.queryByText('未完成')).toBeNull(); expect(screen.getByText('0 / 50')).toBeTruthy(); expect(screen.getByText('本次学习记录')).toBeTruthy();
  const calls = jest.mocked(sqliteLearningStore.addRecord).mock.calls;
  expect(calls).toHaveLength(2); expect(calls[0][0].id).toBe(calls[1][0].id);
  expect(calls[1][0].reason).toBe('complete');
});
it.each(['提交听力', '交卷'])('uses the submitted listening score as the final screen via %s on the last question', async (button) => {
  const screen = await render(<QuestionBankStudyScreen studyPackage={paper(false)} onReturn={() => {}} />);
  await waitFor(() => expect(screen.getByText('自动播放题目')).toBeTruthy());
  for (let index = 0; index < 19; index += 1) await act(async () => { await fireEvent.press(screen.getByLabelText('下一题')); });
  await fireEvent.press(button === '交卷' ? screen.getByText(button) : screen.getByLabelText(button));
  const saved = jest.mocked(sqliteLearningStore.addRecord).mock.calls.at(-1)![0];
  expect(saved.reason).toBe('complete');
  expect(saved.mockExam?.listeningResult?.correctCount).toBe(0);
  await waitFor(() => expect(screen.getByText('听力成绩')).toBeTruthy());
  expect(screen.queryByText('进入下一板块')).toBeNull(); expect(screen.getByText('本次学习记录')).toBeTruthy(); expect(screen.queryByText('已结束')).toBeNull();
});

it('keeps the source picture visible beside its OPI question without creating an extra exam answer', async () => {
  const input = paper(); const opi = input.items.at(-1)!;
  opi.topic = { ...opi.topic, cards: [{ id: 'picture', taskTitle: 'Picture', kind: 'image', image: '/assets/opi.jpg', imageAlt: 'OPI 场景图片' }, opi.card] };
  input.items = [opi]; input.record.mockExam!.moduleIds = ['opi'];
  const screen = await render(<QuestionBankStudyScreen studyPackage={input} onReturn={() => {}} />);
  await waitFor(() => expect(screen.getByText('OPI 场景图片')).toBeTruthy());
  expect(screen.queryByText('上一题')).toBeNull();
  await fireEvent.press(screen.getByText('交卷'));
  const saved = jest.mocked(sqliteLearningStore.addRecord).mock.calls.at(-1)![0];
  expect(saved.totalCount).toBe(1); expect(saved.studyReview?.items[0].materials?.[0].id).toBe('picture');
});

it('keeps the shared picture beside ordinary daily OPI questions as well', async () => {
  const input = paper(); const opi = input.items.at(-1)!;
  opi.topic = { ...opi.topic, cards: [{ id: 'picture', taskTitle: 'Picture', kind: 'image', image: '/assets/opi.jpg', imageAlt: '日常 OPI 场景图片' }, opi.card] };
  input.items = [opi];
  input.record = { ...input.record, recordType: 'session', mockExam: undefined };
  const screen = await render(<QuestionBankStudyScreen studyPackage={input} onReturn={() => {}} />);
  await waitFor(() => expect(screen.getByText('日常 OPI 场景图片')).toBeTruthy());
  expect(screen.queryByText('自动播放题目')).toBeNull();
});

it('hides expired member question media and references while keeping the attempt answer and current shared note', async () => {
  const input = paper(); const opi = input.items.at(-1)!;
  if (opi.card.kind === 'image') throw new Error('expected OPI text question');
  opi.card = { ...opi.card, referenceText: '付费参考答案' };
  opi.topic = { ...opi.topic, cards: [{ id: 'picture', taskTitle: 'Picture', kind: 'image', image: '/assets/opi.jpg', imageAlt: '付费 OPI 场景图片' }, opi.card] };
  input.items = [opi]; input.record.mockExam!.moduleIds = ['opi'];
  input.studyReviewRecord = { ...input.record, id: 'expired-history', createdAt: input.startedAt, totalCount: 1, completedCount: 1, correctCount: 0, durationSeconds: 10, reason: 'complete', studyReview: captureStudyReview(input.items, {}, { [opi.id]: '这次独立回答' }) };
  mockNote = '当前共享笔记';
  const screen = await render(<QuestionBankStudyScreen studyPackage={input} onReturn={() => {}} />);
  await waitFor(() => expect(screen.getByText('这次独立回答')).toBeTruthy());
  expect(screen.getByText('当前共享笔记')).toBeTruthy();
  expect(screen.queryByText('付费 OPI 场景图片')).toBeNull(); expect(screen.queryByText('自动播放题目')).toBeNull(); expect(screen.queryByText('付费参考答案')).toBeNull();
  expect(screen.queryByText('口语作答')).toBeNull(); expect(screen.queryByText('AI工作台')).toBeNull();
  expect(sqliteLearningStore.addRecord).not.toHaveBeenCalled();
  await screen.unmount();
  mockEntitlement.snapshot.membership = { active: true, expiresAt: '2099-01-01T00:00:00Z' };
  const restored = await render(<QuestionBankStudyScreen studyPackage={input} onReturn={() => {}} />);
  await waitFor(() => expect(restored.getByText('付费 OPI 场景图片')).toBeTruthy());
  await fireEvent.press(restored.getByLabelText('显示答案'));
  expect(restored.getByText('AI工作台')).toBeTruthy();
  expect(sqliteLearningStore.addRecord).not.toHaveBeenCalled();
});

it('history uses ordinary listening choices, lookup and favorites without creating a browsing record', async () => {
  const input = paper(false);
  const first = input.items[0];
  if (first.card.kind === 'image') throw new Error('expected listening choices');
  input.items = [{ ...first, card: { ...first.card, choices: ['Request deviation now', 'Continue approach'] } }];
  input.studyReviewRecord = { ...input.record, id: 'readonly-listening', createdAt: input.startedAt, totalCount: 1, completedCount: 1, correctCount: 0, durationSeconds: 10, reason: 'complete', studyReview: captureStudyReview(input.items, {}, {}) };
  mockEntitlement.snapshot.membership.active = true;
  const screen = await render(<QuestionBankStudyScreen studyPackage={input} onReturn={() => {}} />);
  await waitFor(() => expect(screen.getByLabelText('选项 A：Request deviation now')).toBeTruthy());
  expect(screen.getByTestId('annotation-toolbar')).toBeTruthy();
  await fireEvent(screen.getByLabelText('长按查词：deviation'), 'longPress');
  await waitFor(() => expect(screen.getByLabelText('收藏')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('收藏'));
  expect(mockToggleFavorite).toHaveBeenCalledWith(expect.objectContaining({ word: 'deviation', source: 'bank' }));
  expect(sqliteLearningStore.addRecord).not.toHaveBeenCalled();
});
describe('900 句学习页原音播放进度', () => {
  const dataset = data.find(bank => bank.id === 'sentences900') as QuestionBankDataset;
  const category = dataset.categories[0];
  const topic = { ...category.topics[0], cards: category.topics[0].cards.slice(0, 2) };
  const card = topic.cards[0];
  const completions = () => jest.mocked(sqliteLearningStore.saveCardState).mock.calls
    .filter(([topicId, cardId, state, bankId]) => bankId === 'sentences900' && topicId === topic.id && cardId === card.id && state.completed);

  it('marks one completion only on actual playback, without an answer, recording or grade', async () => {
    const screen = await render(<QuestionBankStudyScreen category={category} dataset={dataset} topic={topic} />);
    await waitFor(() => expect(screen.getByText('请求播放原音')).toBeTruthy());
    expect(screen.queryByText('AI工作台')).toBeNull();
    expect(completions()).toHaveLength(0);
    await fireEvent.press(screen.getByText('请求播放原音'));
    expect(completions()).toHaveLength(0);
    await fireEvent.press(screen.getByText('原音已实际播放'));
    await waitFor(() => expect(completions()).toHaveLength(1));
    await fireEvent.press(screen.getByText('请求播放原音'));
    await fireEvent.press(screen.getByText('原音已实际播放'));
    expect(completions()).toHaveLength(1);
    expect(completions()[0][2].recorded).not.toBe(true);
    expect(screen.queryByText('AI工作台')).toBeNull();
    await fireEvent.press(screen.getByTestId('study-footer-finish'));
    await waitFor(() => expect(sqliteLearningStore.addRecord).toHaveBeenCalledTimes(1));
    expect(jest.mocked(sqliteLearningStore.addRecord).mock.calls[0][0]).toMatchObject({
      studiedCount: 1, answeredCount: 0, correctCount: 0,
    });
  });

  it.each(['readonly', 'history', 'exam'] as const)('does not award playback progress in %s', async (mode) => {
    const studyPackage = paper(false);
    studyPackage.items = [{ id: card.id, dataset, category, topic, card }];
    if (mode === 'exam') studyPackage.record.mockExam!.moduleIds = ['sentences900'];
    else {
      studyPackage.record = { bankId: dataset.id, bankTitle: dataset.title, categoryTitle: category.name, topicTitle: topic.name, recordType: 'session' };
      if (mode === 'readonly') studyPackage.readOnlySnapshot = {
        states: {}, answers: {}, annotations: { version: 2, legacyImported: true, tagDefinitions: [], highlightDefinitions: [], entries: {} },
      };
      else {
        mockEntitlement.snapshot.membership.active = true;
        studyPackage.progressMode = 'persistent';
        studyPackage.studyReviewRecord = {
          ...studyPackage.record, id: 'history-900', createdAt: studyPackage.startedAt, totalCount: 1, completedCount: 0,
          correctCount: 0, durationSeconds: 10, reason: 'complete', studyReview: captureStudyReview(studyPackage.items, {}, {}),
        };
      }
    }
    const screen = await render(<QuestionBankStudyScreen studyPackage={studyPackage} onReturn={() => {}} />);
    await waitFor(() => expect(screen.getByText('原音已实际播放')).toBeTruthy());
    await fireEvent.press(screen.getByText('请求播放原音'));
    await fireEvent.press(screen.getByText('原音已实际播放'));
    expect(sqliteLearningStore.saveCardState).not.toHaveBeenCalled();
    expect(sqliteLearningStore.addRecord).not.toHaveBeenCalled();
    if (mode === 'exam') {
      await fireEvent.press(screen.getByText('交卷'));
      const record = jest.mocked(sqliteLearningStore.addRecord).mock.calls[0][0];
      expect(record.answeredCount).toBe(0);
      expect(record.studyReview?.states[card.id]?.completed).not.toBe(true);
    }
  });
});

it('wraps only the inner workbench on swipes in either direction without changing the question', async () => {
  const input = paper(false);
  const dataset = data.find(bank => bank.id === 'sentences900') as QuestionBankDataset;
  const category = dataset.categories[0], topic = category.topics[0];
  input.items = topic.cards.slice(0, 2).map(card => ({ id: card.id, dataset, category, topic, card }));
  input.record = { ...input.record, recordType: 'session', mockExam: undefined };
  const screen = await render(<QuestionBankStudyScreen studyPackage={input} onReturn={() => {}} />);
  await waitFor(() => expect(screen.getByLabelText('显示答案')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('显示答案'));
  const swipe = (translationX: number) => act(() => fireGestureHandler(getByGestureTestId('study-workbench-swipe'), [
    { state: State.BEGAN, translationX: 0, velocityX: 0 },
    { state: State.ACTIVE, translationX: translationX / 2, velocityX: 0 },
    { state: State.END, translationX, velocityX: 0 },
  ]));
  expect(screen.getByTestId('active-workbench-tab')).toHaveTextContent('mine');
  await swipe(80);
  expect(screen.getByTestId('active-workbench-tab')).toHaveTextContent('notes');
  await swipe(-80);
  expect(screen.getByTestId('active-workbench-tab')).toHaveTextContent('mine');
  expect(mockAnnotationFlush).not.toHaveBeenCalled();
  expect(sqliteLearningStore.addRecord).not.toHaveBeenCalled();
});

it('closes an existing lookup sheet when the screen enters an exam', async () => {
  const input = paper(false);
  const first = input.items[0];
  if (first.card.kind === 'image') throw new Error('expected listening choices');
  input.items = [{ ...first, card: { ...first.card, choices: ['Request deviation now', 'Continue approach'] } }];
  input.record = { ...input.record, recordType: 'session', mockExam: undefined };
  mockEntitlement.snapshot.membership.active = true;
  const screen = await render(<QuestionBankStudyScreen studyPackage={input} onReturn={() => {}} />);
  await waitFor(() => expect(screen.getByLabelText('长按查词：deviation')).toBeTruthy());
  await fireEvent(screen.getByLabelText('长按查词：deviation'), 'longPress');
  await waitFor(() => expect(screen.getByLabelText('收藏')).toBeTruthy());
  const examInput = { ...input, record: { ...input.record, recordType: 'mock_exam' as const } };
  await screen.rerender(<QuestionBankStudyScreen studyPackage={examInput} onReturn={() => {}} />);
  await waitFor(() => expect(screen.queryByLabelText('收藏')).toBeNull());
  expect(screen.queryByLabelText('查词结果')).toBeNull();
  expect(mockToggleFavorite).not.toHaveBeenCalled();
});

it('releases the navigation lock after an annotation save failure so retry and return remain usable', async () => {
  const input = paper(false);
  input.record = { ...input.record, recordType: 'session', mockExam: undefined };
  const onReturn = jest.fn();
  const screen = await render(<QuestionBankStudyScreen studyPackage={input} onReturn={onReturn} />);
  await waitFor(() => expect(screen.getByLabelText('下一题')).toBeTruthy());
  mockAnnotationFlush.mockResolvedValueOnce(false);
  await fireEvent.press(screen.getByLabelText('下一题'));
  await waitFor(() => expect(screen.getByText('笔记或标注保存失败，请重试。')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('下一题'));
  await waitFor(() => expect(screen.getByText('2/20')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('返回题库目录'));
  await waitFor(() => expect(onReturn).toHaveBeenCalledTimes(1));
});
jest.mock('../components/LookupPronunciation', () => ({ LookupPronunciation: () => null }));

it('opens tag and highlight management from the shared study screen on formal Web', async () => {
  const originalPlatform = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
  try {
    const input = paper(false);
    input.record = { ...input.record, recordType: 'session', mockExam: undefined };
    const screen = await render(<QuestionBankStudyScreen studyPackage={input} onReturn={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('annotation-panel-anchor')).toBeTruthy());
    await fireEvent(screen.getByTestId('annotation-panel-anchor'), 'layout', { nativeEvent: { layout: { x: 0, y: 50, width: 400, height: 40 } } });
    await fireEvent.press(screen.getByLabelText('开启标签模式'));
    await fireEvent.press(screen.getByLabelText('管理标注分类'));
    await fireEvent.press(screen.getByLabelText('颜色 yellow 已使用'));
    expect(screen.getByLabelText('标注名称').props.value).toBe('记忆');
    await fireEvent.changeText(screen.getByLabelText('标注名称'), '待保存草稿');
    await fireEvent.press(screen.getByLabelText('取消编辑标注'));
    expect(screen.queryByLabelText('标注名称')).toBeNull();
    expect(mockToggleTag).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('开启高亮模式'));
    await fireEvent.press(screen.getByLabelText('管理标注分类'));
    expect(screen.getByText('管理高亮 · 修改当前颜色名称')).toBeTruthy();
    await screen.unmount();
  } finally { Object.defineProperty(Platform, 'OS', { value: originalPlatform, configurable: true }); }
});

function practiceScreen(returnTo?: 'annotations' | 'radio') {
  const dataset = data[0] as QuestionBankDataset;
  const category = dataset.categories[0];
  const topic = { ...category.topics[0], cards: category.topics[0].cards.slice(0, 1) };
  return <QuestionBankStudyScreen dataset={dataset} category={category} topic={topic} returnTo={returnTo} />;
}

it.each([undefined, 'annotations', 'radio'] as const)('pops the real source once after saving practice from %s', async returnTo => {
  const screen = await render(practiceScreen(returnTo));
  const label = returnTo === 'radio' ? '返回随身听' : returnTo === 'annotations' ? '返回我的标注' : '返回题库目录';
  await waitFor(() => expect(screen.getByLabelText(label)).toBeTruthy());
  await fireEvent.press(screen.getByLabelText(label));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
  expect(mockRouter.replace).not.toHaveBeenCalled();
  expect(mockRouter.dismissTo).not.toHaveBeenCalled();
  expect(mockReportRender).not.toHaveBeenCalled();
});

it.each([undefined, 'annotations', 'radio'] as const)('restores the source after completing practice from %s without saving again', async returnTo => {
  const { useState } = jest.requireActual<typeof import('react')>('react');
  function Host() {
    const [active, setActive] = useState(true);
    mockRouter.back.mockImplementation(() => setActive(false));
    return active ? practiceScreen(returnTo) : <MockText>{returnTo ?? 'catalog'}</MockText>;
  }
  try {
    const view = await render(<Host />);
    await waitFor(() => expect(view.getByTestId('study-footer-finish')).toBeTruthy());
    await fireEvent.press(view.getByTestId('study-footer-finish'));
    await waitFor(() => expect(view.getByText('学习回顾')).toBeTruthy());
    await fireEvent.press(view.getByLabelText('返回'));
    expect(view.queryByText('学习回顾')).toBeNull();
    expect(view.getByText(returnTo ?? 'catalog')).toBeTruthy();
    expect(sqliteLearningStore.addRecord).toHaveBeenCalledTimes(1);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  } finally { mockRouter.back.mockReset(); }
});

it('uses the same save and pop path for a native back gesture', async () => {
  const screen = await render(practiceScreen());
  await waitFor(() => expect(screen.getByLabelText('返回题库目录')).toBeTruthy());
  await act(async () => { mockSystemBack?.(); });
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
  expect(mockRouter.replace).not.toHaveBeenCalled();
});

it('retains the practice screen on save failure during system back', async () => {
  const screen = await render(practiceScreen());
  await waitFor(() => expect(screen.getByLabelText('返回题库目录')).toBeTruthy());
  mockAnnotationFlush.mockResolvedValue(false);
  await act(async () => { mockSystemBack?.(); });
  await waitFor(() => expect(screen.getByText('笔记或标注保存失败，请重试。')).toBeTruthy());
  expect(mockRouter.back).not.toHaveBeenCalled();
  mockAnnotationFlush.mockResolvedValue(true);
  await fireEvent.press(screen.getByLabelText('返回题库目录'));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
});

it('falls back to the catalog only when a deep link has no navigation history', async () => {
  mockRouter.canGoBack.mockReturnValue(false);
  const screen = await render(practiceScreen());
  await waitFor(() => expect(screen.getByLabelText('返回题库目录')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('返回题库目录'));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/question-bank/[bankId]', params: { bankId: 'listening' } }));
  expect(mockRouter.back).not.toHaveBeenCalled();
});


const mockReportRender = jest.fn();
jest.mock('../components/StudyReport.native', () => {
  const { StudyReport: ActualReport } = jest.requireActual('../components/StudyReport.native');
  return { StudyReport: (props: React.ComponentProps<typeof ActualReport>) => {
    mockReportRender();
    return <ActualReport {...props} />;
  } };
});

it.each(['button', 'system', 'embedded'] as const)('Android %s return saves once without mounting the end report during the outgoing transition', async entry => {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  try {
    const input = paper(false);
    input.record = { ...input.record, recordType: 'session', mockExam: undefined };
    const onReturn = jest.fn();
    const screen = await render(entry === 'embedded'
      ? <QuestionBankStudyScreen studyPackage={input} onReturn={onReturn} />
      : practiceScreen());
    await waitFor(() => expect(screen.getByLabelText('返回题库目录')).toBeTruthy());
    if (entry === 'system') await act(async () => { mockSystemBack?.(); });
    else await fireEvent.press(screen.getByLabelText('返回题库目录'));
    await waitFor(() => expect(entry === 'embedded' ? onReturn : mockRouter.back).toHaveBeenCalledTimes(1));
    expect(sqliteLearningStore.addRecord).toHaveBeenCalledTimes(1);
    expect(mockReportRender).not.toHaveBeenCalled();
    expect(screen.queryByText('本次学习已结束')).toBeNull();
    await screen.unmount();
  } finally { Object.defineProperty(Platform, 'OS', { value: original, configurable: true }); }
});

it.each(['ios', 'android'] as const)('%s explicit End still shows the saved report', async platform => {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: platform, configurable: true });
  try {
    const screen = await render(practiceScreen());
    await waitFor(() => expect(screen.getByText('结束')).toBeTruthy());
    await fireEvent.press(screen.getByText('结束'));
    await waitFor(() => expect(screen.getByText('本次学习已结束')).toBeTruthy());
    expect(mockRouter.back).not.toHaveBeenCalled();
    await screen.unmount();
  } finally { Object.defineProperty(Platform, 'OS', { value: original, configurable: true }); }
});


it.each(data.map(bank => [bank.id, bank] as const))('Android %s returns directly for every bank', async (_id, source) => {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  try {
    const dataset = source as QuestionBankDataset;
    const category = dataset.categories[0];
    const topic = { ...category.topics[0], cards: category.topics[0].cards.slice(0, 1) };
    const screen = await render(<QuestionBankStudyScreen dataset={dataset} category={category} topic={topic} />);
    await waitFor(() => expect(screen.getByLabelText('返回题库目录')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('返回题库目录'));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    expect(mockReportRender).not.toHaveBeenCalled();
    expect(sqliteLearningStore.addRecord).toHaveBeenCalledTimes(1);
    await screen.unmount();
  } finally { Object.defineProperty(Platform, 'OS', { value: original, configurable: true }); }
});

it('Android failed return keeps the question and a later explicit End still shows its report', async () => {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  try {
    const screen = await render(practiceScreen());
    await waitFor(() => expect(screen.getByText('结束')).toBeTruthy());
    jest.mocked(sqliteLearningStore.addRecord).mockRejectedValueOnce(new Error('test_write_failure'));
    await fireEvent.press(screen.getByLabelText('返回题库目录'));
    await waitFor(() => expect(screen.getByText('学习记录保存失败，内容仍保留在当前页面，请重试。')).toBeTruthy());
    expect(mockReportRender).not.toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('结束'));
    await waitFor(() => expect(screen.getByText('本次学习已结束')).toBeTruthy());
    await screen.unmount();
  } finally { Object.defineProperty(Platform, 'OS', { value: original, configurable: true }); }
});

jest.mock('@/features/question-bank/static-word-lookup/use-word-lookup', () => ({ useWordLookupUpdates: () => 0 }));

it('retries a busy exam resource in place without clearing the current answer', async () => {
  mockAssetFailure = classifyRequestError({ status: 503 });
  const screen = await render(<QuestionBankStudyScreen studyPackage={paper()} onReturn={jest.fn()} />);
  await waitFor(() => expect(screen.getByText('自动播放题目')).toBeTruthy());
  await fireEvent.press(screen.getByText('重试'));
  expect(mockAssetRetry).toHaveBeenCalledTimes(1);
  expect(mockRouter.push).not.toHaveBeenCalled();
  expect(screen.getByText('自动播放题目')).toBeTruthy();
});
it('saves before opening membership and stays on the exam if saving fails', async () => {
  mockAssetFailure = classifyRequestError({ status: 403, code: 'membership_required' });
  const screen = await render(<QuestionBankStudyScreen studyPackage={paper()} onReturn={jest.fn()} />);
  await waitFor(() => expect(screen.getByText('查看会员')).toBeTruthy());
  mockAnnotationFlush.mockResolvedValueOnce(false);
  await fireEvent.press(screen.getByText('查看会员'));
  await waitFor(() => expect(screen.getByText('本次学习尚未保存成功，内容仍在当前页面，请保存后重试。')).toBeTruthy());
  expect(mockRouter.push).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('查看会员'));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/account/[slug]', params: expect.objectContaining({ slug: 'membership' }) })));
  expect(sqliteLearningStore.addRecord).toHaveBeenCalled();
});
it('opens login with the saved study resume token for an expired resource session', async () => {
  mockAssetFailure = classifyRequestError({ status: 401 });
  const screen = await render(<QuestionBankStudyScreen studyPackage={paper()} onReturn={jest.fn()} />);
  await waitFor(() => expect(screen.getByText('重新登录')).toBeTruthy());
  await fireEvent.press(screen.getByText('重新登录'));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/auth/[slug]', params: expect.objectContaining({ slug: 'login', next: expect.stringContaining('loginResume=') }) })));
  expect(sqliteLearningStore.addRecord).toHaveBeenCalled();
});

it.each(['button', 'system'])('leaves the final report via %s and restores exam setup without saving twice', async (control) => {
  const { useState } = jest.requireActual<typeof import('react')>('react');
  const exam = paper();
  function ExamHost() {
    const [active, setActive] = useState(true);
    return active
      ? <QuestionBankStudyScreen studyPackage={exam} onReturn={() => setActive(false)} returnLabel="返回模拟练习" />
      : <MockText>模拟练习设置</MockText>;
  }
  const view = await render(<ExamHost />);
  await waitFor(() => expect(view.getByText('交卷')).toBeTruthy());
  await fireEvent.press(view.getByText('交卷'));
  await waitFor(() => expect(view.getByText('学习回顾')).toBeTruthy());
  expect(view.queryByText('返回模拟练习')).toBeNull();
  if (control === 'button') await fireEvent.press(view.getByLabelText('返回'));
  else await act(async () => { mockSystemBack?.(); });
  await waitFor(() => expect(view.getByText('模拟练习设置')).toBeTruthy());
  expect(view.queryByText('学习回顾')).toBeNull();
  expect(sqliteLearningStore.addRecord).toHaveBeenCalledTimes(1);
  expect(mockRouter.back).not.toHaveBeenCalled();
});

describe('题库工具栏与更多操作', () => {
  function practice(): QuestionBankStudyPackage {
    const input = paper(false);
    input.record = { ...input.record, recordType: 'session', mockExam: undefined };
    return input;
  }

  it('does not expose study actions or answers in a live mock exam', async () => {
    const screen = await render(<QuestionBankStudyScreen studyPackage={paper()} />);
    await waitFor(() => expect(screen.getByText('交卷')).toBeTruthy());
    expect(screen.queryByLabelText('更多操作')).toBeNull();
    expect(screen.queryByLabelText('打开答题卡')).toBeNull();
    expect(screen.queryByLabelText('正确答案')).toBeNull();
  });

  it('keeps all five controls inline and saves before switching from the current question', async () => {
    const screen = await render(<QuestionBankStudyScreen studyPackage={practice()} />);
    const tools = within(await screen.findByTestId('annotation-toolbar'));
    for (const label of ['显示答案', '开启查词模式', '开启高亮模式', '开启标签模式', '打开答题卡']) {
      expect(tools.getByLabelText(label)).toBeTruthy();
    }
    expect(screen.queryByLabelText('答疑')).toBeNull();
    await fireEvent.press(screen.getByLabelText('下一题'));
    await screen.findByText('2/20');
    await fireEvent.press(screen.getByLabelText('更多操作'));
    expect(screen.getAllByText(/^(学习设置|题库工具|本题帮助)$/).map(x => x.props.children)).toEqual(['学习设置', '题库工具', '本题帮助']);
    expect(screen.getByLabelText('答疑')).toBeTruthy();
    expect(screen.getByLabelText('纠错')).toBeTruthy();
    expect(screen.queryByText('AI 口语对练')).toBeNull();
    expect(screen.queryByText('导出 / 打印 PDF')).toBeNull();
    mockAnnotationFlush.mockResolvedValueOnce(false);
    await fireEvent.press(screen.getByText('打开随身听'));
    await screen.findByText('笔记或标注保存失败，请重试。');
    expect(mockRouter.push).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('返回当前题'));
    await fireEvent.press(screen.getByLabelText('更多操作'));
    await fireEvent.press(screen.getByText('打开随身听'));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/content/[slug]', params: { slug: 'radio', bankId: 'listening' } }));
    expect(screen.getByText('2/20')).toBeTruthy();
    expect(sqliteLearningStore.addRecord).not.toHaveBeenCalled();
  });

  it('keeps the active question and source when sending a correction', async () => {
    const input = practice();
    const screen = await render(<QuestionBankStudyScreen studyPackage={input} sourceRoute="/practice/selected" />);
    await fireEvent.press(await screen.findByLabelText('下一题'));
    await screen.findByText('2/20');
    await fireEvent.press(screen.getByLabelText('更多操作'));
    await fireEvent.press(screen.getByLabelText('纠错'));
    const current = input.items[1];
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/info/[slug]',
      params: expect.objectContaining({
        slug: 'feedback', source: 'study', sourceRoute: '/practice/selected',
        bankId: current.dataset.id, categoryId: current.category.id, topicId: current.topic.id, cardId: current.card.id,
      }),
    }));
    expect(sqliteLearningStore.addRecord).not.toHaveBeenCalled();
  });

  it.each(['ios', 'web'])('opens PDF settings for 900 句 then restores the current question on %s', async (platform) => {
    const original = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: platform, configurable: true });
    try {
      const dataset = data.find(bank => bank.id === 'sentences900') as QuestionBankDataset;
      const category = dataset.categories[0];
      const topic = { ...category.topics[0], cards: category.topics[0].cards.slice(0, 2) };
      const screen = await render(<QuestionBankStudyScreen category={category} dataset={dataset} topic={topic} />);
      await fireEvent.press(await screen.findByLabelText('下一题'));
      await screen.findByText('2/2');
      await fireEvent.press(screen.getByLabelText('更多操作'));
      expect(screen.queryByText('AI 口语对练')).toBeNull();
      expect(screen.queryByText('按等级')).toBeNull();
      await fireEvent.press(screen.getByLabelText('导出900句 PDF'));
      const closeExport = await screen.findByText('关闭导出');
      if (platform === 'web') await act(async () => { mockSystemBack?.(); });
      else await fireEvent.press(closeExport);
      expect(screen.queryByText('关闭导出')).toBeNull();
      expect(screen.getByText('2/2')).toBeTruthy();
      expect(sqliteLearningStore.addRecord).not.toHaveBeenCalled();
    } finally { Object.defineProperty(Platform, 'OS', { value: original, configurable: true }); }
  });

  it.each(['ios', 'web'])('supports long-press and explicit word lookup without recording a choice on %s', async (platform) => {
    const original = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: platform, configurable: true });
    try {
      const input = practice();
      input.items = input.items.map((item) => item.card.kind === 'image' ? item : ({
        ...item, card: { ...item.card, choices: ['Request deviation now.', 'Continue approach.'] },
      }));
      const screen = await render(<QuestionBankStudyScreen studyPackage={input} />);
      await fireEvent(await screen.findByLabelText('长按查词：deviation'), 'longPress');
      await screen.findByLabelText('收藏');
      await fireEvent.press(screen.getByLabelText('关闭查词'));
      await fireEvent.press(screen.getByLabelText('开启查词模式'));
      await fireEvent.press(await screen.findByLabelText('查词：deviation'), { stopPropagation: jest.fn() });
      await screen.findByLabelText('收藏');
      await fireEvent.press(screen.getByLabelText('关闭查词'));
      await fireEvent.press(screen.getByLabelText('关闭查词模式'));
      expect(screen.getByLabelText('长按查词：deviation')).toBeTruthy();
      expect(screen.queryByLabelText('正确答案')).toBeNull();
      await fireEvent.press(screen.getByTestId('study-footer-finish'));
      await waitFor(() => expect(sqliteLearningStore.addRecord).toHaveBeenCalledTimes(1));
      expect(jest.mocked(sqliteLearningStore.addRecord).mock.calls[0][0]).toMatchObject({ answeredCount: 0, correctCount: 0 });
    } finally { Object.defineProperty(Platform, 'OS', { value: original, configurable: true }); }
  });

  it('opens the OPI voice landing route without starting a call or submitting the original study', async () => {
    const dataset = data.find(bank => bank.id === 'opi') as QuestionBankDataset;
    const category = dataset.categories[0];
    const topic = { ...category.topics[0], cards: category.topics[0].cards.slice(0, 2) };
    const screen = await render(<QuestionBankStudyScreen category={category} dataset={dataset} topic={topic} />);
    await fireEvent.press(await screen.findByLabelText('更多操作'));
    expect(screen.queryByText('导出 / 打印 PDF')).toBeNull();
    await fireEvent.press(screen.getByText('AI 口语对练'));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/content/voice-study'));
    expect(sqliteLearningStore.addRecord).not.toHaveBeenCalled();
  });

  it('reveals the right listening choice on each memorized card without answering', async () => {
    const input = practice();
    input.items = input.items.map((item, index) => item.card.kind === 'image' ? item : ({...item, card: {...item.card, correctChoiceIndex: index % 2, choicesZh: ['译文甲', '译文乙']}}));
    const screen = await render(<QuestionBankStudyScreen studyPackage={input} />);
    await fireEvent.press(await screen.findByLabelText('更多操作'));
    await fireEvent(screen.getByLabelText('背题模式'), 'valueChange', true);
    await fireEvent.press(screen.getByLabelText('关闭更多操作'));
    expect(within(screen.getByLabelText('选项 A：正确选项；翻译：译文甲')).getByLabelText('正确答案')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('下一题'));
    await screen.findByText('2/20');
    expect(within(screen.getByLabelText('选项 B：另一个选项；翻译：译文乙')).getByLabelText('正确答案')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('上一题'));
    await screen.findByText('1/20');
    expect(within(screen.getByLabelText('选项 A：正确选项；翻译：译文甲')).getByLabelText('正确答案')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('收起答案'));
    expect(screen.queryByLabelText('正确答案')).toBeNull();
    await fireEvent.press(screen.getByTestId('study-footer-finish'));
    await waitFor(() => expect(sqliteLearningStore.addRecord).toHaveBeenCalledTimes(1));
    expect(jest.mocked(sqliteLearningStore.addRecord).mock.calls[0][0]).toMatchObject({ answeredCount: 0, correctCount: 0, studiedCount: 2 });
  });
});

it('releases the report back handler before replacing a restored study route', async () => {
  const { useState } = jest.requireActual<typeof import('react')>('react');
  const input = paper(false);
  input.record = { ...input.record, recordType: 'session', mockExam: undefined };
  function Host() {
    const [active, setActive] = useState(true);
    mockRouter.replace.mockImplementation(() => {
      if (mockSystemBack) mockSystemBack();
      else setActive(false);
    });
    return active ? <QuestionBankStudyScreen studyPackage={input} onReturn={() => mockRouter.replace('/annotations')} />
      : <MockText>已恢复原标注页</MockText>;
  }
  try {
    const view = await render(<Host />);
    await waitFor(() => expect(view.getByTestId('study-footer-finish')).toBeTruthy());
    await fireEvent.press(view.getByTestId('study-footer-finish'));
    await waitFor(() => expect(view.getByText('学习回顾')).toBeTruthy());
    await fireEvent.press(view.getByLabelText('返回'));
    expect(view.getByText('已恢复原标注页')).toBeTruthy();
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect(sqliteLearningStore.addRecord).toHaveBeenCalledTimes(1);
  } finally { mockRouter.replace.mockReset(); }
});

it('returns from a direct scene report without trapping the pop inside the local back handler', async () => {
  const React = jest.requireActual<typeof import('react')>('react');
  // Resolve the catalog's lazy entry synchronously under Jest's CommonJS runtime.
  const lazy = jest.spyOn(React, 'lazy').mockImplementationOnce(() => QuestionBankStudyScreen as never);
  const { QuestionBankCatalog } = jest.requireActual<typeof import('../components/QuestionBankCatalog.native')>('../components/QuestionBankCatalog.native');
  lazy.mockRestore();
  const { sentenceScenarioPackage } = jest.requireActual<typeof import('../lib/sentence-scenarios')>('../lib/sentence-scenarios');
  const { useState } = jest.requireActual<typeof import('react')>('react');
  const dataset = data.find(bank => bank.id === 'sentences900') as QuestionBankDataset;
  const input = sentenceScenarioPackage(dataset, 'basic');
  jest.requireMock('../lib/catalog-practice.native').loadCatalogPractice.mockResolvedValueOnce(input);
  function SceneHost() {
    const [active, setActive] = useState(true);
    mockRouter.back.mockImplementation(() => {
      if (mockSystemBack) mockSystemBack();
      else setActive(false);
    });
    return active ? <QuestionBankCatalog dataset={dataset} initialScene="basic" /> : <MockText>场景来源</MockText>;
  }
  try {
    const view = await render(<SceneHost />);
    await waitFor(() => expect(view.getByTestId('study-footer-finish')).toBeTruthy(), { timeout: 4000 });
    await fireEvent.press(view.getByTestId('study-footer-finish'));
    await waitFor(() => expect(view.getByText('学习回顾')).toBeTruthy());
    await fireEvent.press(view.getByLabelText('返回'));
    await waitFor(() => expect(view.getByText('场景来源')).toBeTruthy());
    expect(view.queryByText('学习回顾')).toBeNull();
    expect(sqliteLearningStore.addRecord).toHaveBeenCalledTimes(1);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  } finally { mockRouter.back.mockReset(); }
});
