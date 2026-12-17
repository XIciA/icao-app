import { fireEvent, render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { useQuestionBank } from '@/features/question-bank/hooks/useQuestionBank.native';
import type { useQuestionBankTopic } from '@/features/question-bank/hooks/useQuestionBankTopic.native';
import type { QuestionBankDataset, QuestionBankTopic } from '@/features/question-bank/types';

import NativeQuestionBankStudyRoute from '../question-bank/[bankId]/study/[categoryId]/[topicId].native';
import { retainStudyForLogin, cancelStudyLogin } from '@/features/question-bank/recording/login-continuation.native';

jest.mock('@/features/auth/GuestLearningBoundary.native', () => ({ GuestLearningBoundary: ({children}: {children: React.ReactNode}) => children }));
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ account: { accountId: 'student-a' } }) }));
jest.mock('@/features/auth/use-login-entry', () => ({ useLoginEntry: () => mockPush }));

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockDismissTo = jest.fn();
const mockPush = jest.fn();
const mockBankRetry = jest.fn();
const mockTopicRetry = jest.fn();
let mockCanGoBack = true;
let mockFocused = true;
let mockParams: { bankId: string; categoryId: string; topicId: string; cardId?: string; guide?: string; voice?: string; loginResume?: string; returnTo?: 'radio' | 'annotations' };
let mockStudyProps: any;
let mockVoiceProps: {initialCategoryId?:string;initialTopicId?:string}|undefined;
let mockBankState: Omit<Extract<ReturnType<typeof useQuestionBank>, { status: 'ready' }>, 'catalog'> & { catalog?: QuestionBankDataset } | Exclude<ReturnType<typeof useQuestionBank>, { status: 'ready' }>;
let mockTopicState: ReturnType<typeof useQuestionBankTopic>;

jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(() => mockFocused ? effect() : undefined, [mockFocused]),
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ back: mockBack, replace: mockReplace, dismissTo: mockDismissTo, push: mockPush, canGoBack: () => mockCanGoBack }),
}));
// Route tests assert the selected voice boundary; provider/audio behavior is covered by voice feature tests.
jest.mock('@/features/voice-study/VoiceStudyHomeScreen', () => ({ VoiceStudyHomeScreen: (props: {initialCategoryId?:string;initialTopicId?:string}) => { mockVoiceProps=props;const {View}=jest.requireActual('react-native');return <View testID="voice-call-screen"/>; } }));
jest.mock('@/features/question-bank/hooks/useQuestionBank.native', () => ({ useQuestionBank: () => mockBankState }));
jest.mock('@/features/question-bank/hooks/useQuestionBankTopic.native', () => ({ useQuestionBankTopic: () => mockTopicState }));
jest.mock('@/features/account/profile-store.native', () => ({ useProfile: () => ({ studyScope: 'selected' }) }));
jest.mock('@/features/question-bank/components/QuestionBankStudyScreen.native', () => ({
  QuestionBankStudyScreen: (props: unknown) => {
    mockStudyProps = props;
    const { View } = jest.requireActual<typeof import('react-native')>('react-native');
    return <View testID="existing-study-screen" />;
  },
}));

const topic: QuestionBankTopic = {
  id: 'topic', name: 'Topic', declaredCardCount: 1,
  cards: [{ id: 'card', taskTitle: 'Question', audioText: 'Question text' }],
};
// The route reads only the directory and access state; the existing study screen
// remains responsible for rendering the complete dataset.
const dataset = {
  id: 'opi', declaredCardCount: 1, categories: [{ id: 'category', name: 'Category', topics: [topic] }],
  access: { membershipActive: true },
} as QuestionBankDataset;

function Page() {
  return (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } }}>
      <NativeQuestionBankStudyRoute />
    </SafeAreaProvider>
  );
}

describe('Native study route recovery', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStudyProps=undefined;mockVoiceProps=undefined;
    cancelStudyLogin();
    mockCanGoBack = true;
    mockFocused = true;
    mockParams = { bankId: 'opi', categoryId: 'category', topicId: 'topic' };
    mockBankState = { status: 'ready', data: dataset, catalog: dataset, source: 'remote', retry: mockBankRetry };
    mockTopicState = { status: 'ready', topic, retry: mockTopicRetry };
  });

  it('restores the retained collection instead of loading the complete topic after login', async () => {
    const studyPackage = { id: 'collection-one', startedAt: new Date().toISOString(), progressMode: 'persistent' as const,
      items: [{ id: 'opi:card', card: topic.cards[0], topic, category: dataset.categories[0], dataset }],
      record: { bankId: 'opi' as const, bankTitle: '我的标注', categoryTitle: '收藏', topicTitle: '收藏' } };
    const token = retainStudyForLogin({ key: 'package/collection-one', sessionId: 'collection-one', startedAt: Date.now(),
      accountId: 'student-a', currentItemId: 'opi:card', states: {}, answers: { 'opi:card': 'saved answer' }, recordings: {},
      studyPackage, returnPath: '/annotations' }, { retainSessionForLogin() {}, releaseSessionFromLogin() {} });
    mockParams.loginResume = token;
    mockBankState = { status: 'loading', retry: mockBankRetry };
    mockTopicState = { status: 'loading', retry: mockTopicRetry };
    const screen = await render(<Page />);
    expect(screen.getByTestId('existing-study-screen')).toBeTruthy();
    expect(mockStudyProps.studyPackage).toBe(studyPackage);
    expect(mockStudyProps.loginResume).toBe(token);
    mockStudyProps.onReturn();
    expect(mockReplace).toHaveBeenCalledWith('/annotations');
  });

  it('opens explicit Sentence1 teaching from the raw catalog without changing the daily exam scope', async () => {
    const first = {...topic, cards:[{...topic.cards[0],id:'sentence900-main-001'}]};
    const raw = {...dataset,id:'sentences900',categories:[{...dataset.categories[0],topics:[first]}]} as QuestionBankDataset;
    mockParams = {bankId:'sentences900',categoryId:'category',topicId:'topic',cardId:'sentence900-main-001',guide:'study'};
    mockBankState = {status:'ready',data:{...raw,categories:[]},catalog:raw,source:'remote',retry:mockBankRetry};
    mockTopicState = {status:'ready',topic:first,retry:mockTopicRetry};
    const screen=await render(<Page/>);
    expect(screen.getByTestId('existing-study-screen')).toBeTruthy();
    expect(screen.queryByText('不在当前学习范围')).toBeNull();
  });

  it('returns a reorganized topic-only bookmark to the current directory without a false content error', async () => {
    mockParams.topicId = 'opi-fzy-1679';
    mockTopicState = { status: 'error', retry: mockTopicRetry, error: new Error('question_bank_not_found') };
    const screen = await render(<Page />);
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/question-bank/[bankId]', params: { bankId: 'opi' } });
    expect(screen.queryByText('重新加载')).toBeNull();
  });

  it('keeps the legacy topic usable while the current catalog still contains it', async () => {
    const legacy = {...topic,id:'opi-fzy-1679'};
    const bank = {...dataset,categories:[{...dataset.categories[0],topics:[legacy]}]};
    mockParams.topicId = legacy.id;
    mockBankState = {status:'ready',data:bank,catalog:bank,source:'remote',retry:mockBankRetry};
    mockTopicState = {status:'ready',topic:legacy,retry:mockTopicRetry};
    const screen = await render(<Page />);
    expect(screen.getByTestId('existing-study-screen')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('opens the approved call surface scoped to the explicit OPI category and topic', async () => {
    mockParams.voice='opi';
    const screen=await render(<Page/>);
    expect(screen.getByTestId('voice-call-screen')).toBeTruthy();
    expect(screen.queryByTestId('existing-study-screen')).toBeNull();
    expect(mockVoiceProps).toEqual({initialCategoryId:'category',initialTopicId:'topic'});
  });

  it('ignores the AI route flag outside OPI', async () => {
    mockParams = { ...mockParams, bankId: 'radiotelephony', voice: 'opi' };
    const other = { ...dataset, id: 'radiotelephony' } as QuestionBankDataset;
    mockBankState = { status: 'ready', data: other, catalog: other, source: 'remote', retry: mockBankRetry };
    await render(<Page />);
    expect(mockStudyProps.topic).toBe(topic);
    expect(mockVoiceProps).toBeUndefined();
  });

  it('keeps the existing study screen for available questions', async () => {
    const screen = await render(<Page />);
    expect(screen.getByTestId('existing-study-screen')).toBeTruthy();
    expect(screen.queryByText('题库学习')).toBeNull();
  });

  it.each(['partial', 'outdated'] as const)('keeps the live %s offline lesson mounted when returning from a study tool', async offlineContent => {
    const cached = { ...topic, offlineContent };
    mockParams.cardId = 'card';
    mockTopicState = { status: 'ready', topic: cached, retry: mockTopicRetry };
    const screen = await render(<Page />);
    const lesson = screen.getByTestId('existing-study-screen');
    mockFocused = false;
    await screen.rerender(<Page />);
    mockFocused = true;
    await screen.rerender(<Page />);
    expect(mockTopicRetry).not.toHaveBeenCalled();
    expect(screen.getByTestId('existing-study-screen')).toBe(lesson);
    expect(mockStudyProps.topic).toBe(cached);
  });

  it('retries an unavailable offline target after download and opens the selected card', async () => {
    mockParams.cardId = 'card';
    mockTopicState = { status: 'ready', topic: { ...topic, offlineContent: 'partial', cards: [{ ...topic.cards[0], id: 'other' }] }, retry: mockTopicRetry };
    const screen = await render(<Page />);
    expect(screen.queryByTestId('existing-study-screen')).toBeNull();
    await fireEvent.press(screen.getByText('前往下载管理'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/account/[slug]', params: { slug: 'downloads', bank: 'opi' } });
    mockFocused = false;
    await screen.rerender(<Page />);
    mockFocused = true;
    await screen.rerender(<Page />);
    expect(mockTopicRetry).toHaveBeenCalledTimes(1);
    mockTopicState = { status: 'ready', topic, retry: mockTopicRetry };
    await screen.rerender(<Page />);
    expect(screen.getByTestId('existing-study-screen')).toBeTruthy();
    expect(mockStudyProps.initialCardId).toBe('card');
  });

  it('keeps topic loading free of headers and buttons', async () => {
    mockTopicState = { status: 'loading', retry: mockTopicRetry };
    const screen = await render(<Page />);
    expect(screen.getByText('正在准备学习空间')).toBeTruthy();
    expect(screen.queryByText('题库学习')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('keeps a direct-link wait on the same loading surface before the directory loads', async () => {
    mockCanGoBack = false;
    mockBankState = { status: 'loading', retry: mockBankRetry };
    mockTopicState = { status: 'loading', retry: mockTopicRetry };
    const screen = await render(<Page />);
    expect(screen.getByText('正在准备学习空间')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it.each(['membership-required', 'locked-card'] as const)('offers a return independently of the %s purchase action', async (state) => {
    mockCanGoBack = false;
    if (state === 'membership-required') mockTopicState = { status: state, retry: mockTopicRetry };
    else {
      mockParams.cardId = 'unavailable';
      const lockedTopic = { ...topic, declaredCardCount: 2, scopeCardIds: { all: ['card', 'unavailable'], selected: ['card', 'unavailable'], crash: ['card', 'unavailable'] } };
      mockBankState = { status: 'ready', data: { ...dataset, declaredCardCount: 2, categories: [{ ...dataset.categories[0], topics: [lockedTopic] }], access: { ...dataset.access!, membershipActive: false } }, source: 'remote', retry: mockBankRetry };
    }
    const screen = await render(<Page />);
    await fireEvent.press(screen.getByText('查看会员'));
    expect(mockPush).toHaveBeenCalledWith(`/account/membership?next=${encodeURIComponent('/question-bank/opi/study/category/topic' + (state === 'locked-card' ? '?cardId=unavailable' : ''))}`, '登录后查看会员题库');
    await fireEvent.press(screen.getByRole('button', { name: '返回' }));
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/question-bank/[bankId]', params: { bankId: 'opi' } });
  });

  it('preserves retries after errors and still permits returning to the directory', async () => {
    mockCanGoBack = false;
    mockTopicState = { status: 'error', error: new Error('network'), retry: mockTopicRetry };
    const screen = await render(<Page />);
    await fireEvent.press(screen.getByText('重新加载'));
    expect(mockBankRetry).toHaveBeenCalledTimes(1);
    expect(mockTopicRetry).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: '返回' }));
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/question-bank/[bankId]', params: { bankId: 'opi' } });
  });

  it('offers a retry when a missing body is not proof of deletion', async () => {
    mockCanGoBack = false;
    mockParams.cardId = 'removed';
    mockBankState = { status: 'ready', data: dataset, catalog: { ...dataset, declaredCardCount: 2, categories: [{ ...dataset.categories[0], topics: [{ ...topic, declaredCardCount: 2, scopeCardIds: { all: ['card', 'removed'], selected: ['card', 'removed'], crash: ['card', 'removed'] } }] }] }, source: 'remote', retry: mockBankRetry };
    const screen = await render(<Page />);
    expect(screen.getByText('暂时无法加载')).toBeTruthy();
    await fireEvent.press(screen.getByText('重新加载'));
    expect(mockTopicRetry).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: '返回' }));
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/question-bank/[bankId]', params: { bankId: 'opi' } });
  });

  it('does not suggest paying for a question excluded by the daily scope', async () => {
    mockParams.cardId = 'outside';
    mockBankState = { status: 'ready', data: { ...dataset, declaredCardCount: 2, access: { ...dataset.access!, membershipActive: false } }, source: 'remote', retry: mockBankRetry };
    mockTopicState = { status: 'ready', topic, scopeExcludedCardIds: ['outside'], retry: mockTopicRetry };
    const screen = await render(<Page />);
    expect(screen.getByText('不在当前学习范围')).toBeTruthy();
    expect(screen.queryByText('查看会员')).toBeNull();
    await fireEvent.press(screen.getByText('返回题库首页'));
    expect(mockDismissTo).toHaveBeenCalledWith('/(tabs)');
  });

  it('does not suggest paying for a deleted question when the topic itself is protected', async () => {
    mockParams.cardId = 'deleted';
    const indexed = { ...topic, scopeCardIds: { all: ['card'], selected: ['card'], crash: ['card'] } };
    mockBankState = { status: 'ready', data: { ...dataset, categories: [{ ...dataset.categories[0], topics: [indexed] }], access: { ...dataset.access!, membershipActive: false } }, source: 'remote', retry: mockBankRetry };
    mockTopicState = { status: 'membership-required', retry: mockTopicRetry };
    const screen = await render(<Page />);
    expect(screen.getByText('内容不可用')).toBeTruthy();
    expect(screen.queryByText('查看会员')).toBeNull();
  });

  it('does not suggest paying for an excluded protected topic', async () => {
    mockBankState = { status: 'ready', data: { ...dataset, categories: [{ ...dataset.categories[0], topics: [] }] }, catalog: dataset, source: 'remote', retry: mockBankRetry };
    mockTopicState = { status: 'membership-required', retry: mockTopicRetry };
    const screen = await render(<Page />);
    expect(screen.getByText('不在当前学习范围')).toBeTruthy();
    expect(screen.queryByText('查看会员')).toBeNull();
  });

  it('uses public scope identities when an excluded card belongs to a protected topic', async () => {
    mockParams.cardId = 'outside';
    const indexed = { ...topic, scopeCardIds: { all: ['card', 'outside'], selected: ['card'], crash: ['card'] } };
    mockBankState = { status: 'ready', data: { ...dataset, categories: [{ ...dataset.categories[0], topics: [indexed] }] }, source: 'remote', retry: mockBankRetry };
    mockTopicState = { status: 'membership-required', retry: mockTopicRetry };
    const screen = await render(<Page />);
    expect(screen.getByText('不在当前学习范围')).toBeTruthy();
    expect(screen.queryByText('查看会员')).toBeNull();
  });

  it.each([
    ['radio', '返回随身听', '/content/radio'],
    ['annotations', '返回我的标注', '/annotations'],
  ] as const)('returns empty %s content to its source with no history', async (returnTo, label, destination) => {
    mockCanGoBack = false;
    mockParams.returnTo = returnTo;
    mockTopicState = { status: 'ready', topic: { ...topic, cards: [] }, retry: mockTopicRetry };
    const screen = await render(<Page />);
    await fireEvent.press(screen.getByText(label));
    expect(mockReplace).toHaveBeenCalledWith(destination);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
