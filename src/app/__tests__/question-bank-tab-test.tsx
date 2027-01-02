import { fireEvent, render } from '@testing-library/react-native';
import { DEFAULT_PROFILE, type ExamGoal } from '@/features/account/profile-model';

import { getEmbeddedQuestionBanks, loadQuestionBank } from '@/features/question-bank/data/repository.native';
import QuestionBankTab from '../(tabs)';

const mockPush = jest.fn();
let mockCanAccessApp = true;
const mockRememberPendingPath = jest.fn();
const mockUseProfile = jest.fn(() => mockProfile);
let mockProfile = { ...DEFAULT_PROFILE };

// The release runner has live API URLs. Keep the initial catalogue deterministic
// and exercise a newer server count separately, without contacting either backend.
jest.mock('@/features/question-bank/data/repository.native', () => ({
  ...jest.requireActual('@/features/question-bank/data/repository.native'),
  loadQuestionBank: jest.fn(),
}));

jest.mock('@/features/account/profile-store.native', () => ({ useProfile: () => mockUseProfile() }));
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ canAccessApp: mockCanAccessApp, rememberPendingPath: mockRememberPendingPath }) }));

jest.mock('lucide-react-native', () => {
  const { View } = jest.requireActual('react-native');
  const Icon = (props: object) => <View {...props} />;

  return {
    BookOpenText: Icon,
    Check: Icon,
    X: Icon,
    ChevronDown: Icon,
    Info: Icon,
    ChevronRight: Icon,
    Headphones: Icon,
    MessageSquareQuote: Icon,
    Mic2: Icon,
    RadioTower: Icon,
    UserRound: Icon,
  };
});

jest.mock('expo-router', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: mockPush }),
  useFocusEffect: (callback: () => void) => jest.requireActual('react').useEffect(callback, [callback]),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

describe('<QuestionBankTab />', () => {
  beforeEach(() => {
    jest.mocked(loadQuestionBank).mockReset().mockResolvedValue(undefined);
    mockPush.mockClear();
    mockCanAccessApp = true;
    mockRememberPendingPath.mockClear();
    mockUseProfile.mockClear();
    mockProfile = { ...DEFAULT_PROFILE, studyScope: 'all' };
  });

  it('shows the public five-bank catalogue without reading any previous account profile', async () => {
    mockCanAccessApp = false;
    mockProfile = { ...mockProfile, target: 'icao4-recert', avatarUri: 'https://private.example/avatar.png' };
    const screen = await render(<QuestionBankTab />);
    expect(screen.getAllByLabelText(/，打开$/)).toHaveLength(5);
    expect(screen.getByText('故事复诵')).toBeTruthy();
    expect(mockUseProfile).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('切换学习范围')).toBeNull();
    await fireEvent.press(screen.getByLabelText('900 句，打开'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/question-bank/[bankId]', params: { bankId: 'sentences900' } });
    expect(mockRememberPendingPath).not.toHaveBeenCalled();
  });

  it('opens login explicitly from the public avatar', async () => {
    mockCanAccessApp = false;
    const screen = await render(<QuestionBankTab />);
    await fireEvent.press(screen.getByLabelText('登录 / 注册'));
    expect(mockRememberPendingPath).toHaveBeenCalledWith('/account/profile');
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/auth/[slug]', params: { slug: 'login', next: '/account/profile', returnTo: '/' } });
  });

  it('defaults to ICAO 4 first-exam banks without adding an onboarding choice or another profile entrance', async () => {
    const screen = await render(<QuestionBankTab />);

    expect(screen.getByRole('button', { name: '备考设置：ICAO 4 初考 · 最全题库' })).toBeTruthy();
    expect(screen.getByLabelText('10 秒航空英语，597 题')).toBeTruthy();
    expect(screen.getByText('听力')).toBeTruthy();
    expect(screen.getByLabelText('听力，打开').props.accessibilityHint).toBe('4 题组 / 1502 题');
    expect(screen.getByText('900 句')).toBeTruthy();
    expect(screen.getAllByText('陆空通话').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText('陆空通话，打开').props.accessibilityHint).toBe('310 场景＋9 专项 / 5750 卡');
    expect(screen.getByText('OPI')).toBeTruthy();
    expect(screen.getByLabelText('OPI，打开').props.accessibilityHint).toBe('223 话题 / 2361 卡');
    expect(screen.queryByText('故事复诵')).toBeNull();
    await fireEvent.press(screen.getByLabelText('打开个人资料'));
    expect(mockPush).toHaveBeenCalledWith('/account/profile');
    expect(screen.getByLabelText('用户头像')).toBeTruthy();
    expect(screen.queryByText('可练习')).toBeNull();
    expect(screen.queryByLabelText('选择备考课程')).toBeNull();
    expect(screen.queryByText('ICAO 4 复考')).toBeNull();
    expect(screen.queryByText('ICAO 4 首考')).toBeNull();
    expect(screen.queryByText('ICAO 5 首考')).toBeNull();
    expect(screen.queryByText('跟着课程计划，逐个攻克核心模块。')).toBeNull();
  });

  it('updates the cover and total together when a refreshed catalogue changes the embedded count', async () => {
    const bank = getEmbeddedQuestionBanks().find(item => item.id === 'listening')!;
    const [first, ...rest] = bank.categories;
    const topic = first.topics[0];
    const scope = topic.scopeCardIds!;
    const refreshed = {
      ...bank, declaredCardCount: 1501,
      categories: [{
        ...first, declaredCardCount: 596,
        topics: [{ ...topic, declaredCardCount: 596, scopeCardIds: { ...scope, all: scope.all.slice(0, 596) } }],
      }, ...rest],
    };
    jest.mocked(loadQuestionBank).mockImplementation(async id =>
      id === bank.id ? { source: 'remote', dataset: refreshed } : undefined);
    const screen = await render(<QuestionBankTab />);
    expect(await screen.findByLabelText('10 秒航空英语，596 题')).toBeTruthy();
    expect(screen.queryByLabelText('10 秒航空英语，597 题')).toBeNull();
    expect(screen.getByLabelText('听力，打开').props.accessibilityHint).toBe('4 题组 / 1501 题');
  });

  it('opens the stable scoped topic directly from a cover and keeps settings accessible', async () => {
    const screen = await render(<QuestionBankTab />);
    await fireEvent.press(screen.getByLabelText('10 秒陆空通话，290 题'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/question-bank/[bankId]/study/[categoryId]/[topicId]',
      params: { bankId: 'listening', categoryId: 'listening-category-04', topicId: 'listening-topic-04' } });
    await fireEvent.press(screen.getByLabelText('备考设置：ICAO 4 初考 · 最全题库'));
    expect(screen.getByText('目标等级')).toBeTruthy();
    expect(screen.getByText('考试类型')).toBeTruthy();
  });

  it.each<[ExamGoal, string[]]>([
    ['icao4-first', ['听力', '900 句', '陆空通话', 'OPI']],
    ['icao4-recert', ['陆空通话', 'OPI']],
    ['icao5-first', ['听力', '900 句', '陆空通话', '故事复诵', 'OPI']],
    ['icao5-recert', ['陆空通话', '故事复诵', 'OPI']],
  ])('shows the confirmed module set for %s', async (target, expected) => {
    mockProfile = { ...mockProfile, target };
    const screen = await render(<QuestionBankTab />);
    expect(screen.getAllByLabelText(/，打开$/).map(node => node.props.accessibilityLabel)).toEqual(expected.map(title => `${title}，打开`));
  });

  it('reflects a profile goal change and keeps the selected bank navigation', async () => {
    const screen = await render(<QuestionBankTab />);
    expect(screen.queryByLabelText('故事复诵，打开')).toBeNull();
    mockProfile = { ...mockProfile, target: 'icao5-first' };
    await screen.rerender(<QuestionBankTab />);
    await fireEvent.press(screen.getByLabelText('故事复诵，打开'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/question-bank/[bankId]',
      params: { bankId: 'storytelling' },
    });
  });
});
