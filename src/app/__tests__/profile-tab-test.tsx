import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import { loadStudyCatalogProgress } from '@/features/question-bank/lib/study-catalog-progress';
import { useAuth } from '@/features/auth/AuthProvider';
import { APP_DISPLAY_VERSION } from '@/config/app-version';

import ProfileRoute from '../(tabs)/profile';
import { SafeAreaInsetsContext, SafeAreaFrameContext } from 'react-native-safe-area-context';
import { CommerceRuntimeContext } from '@/features/native-commercial-testflight/commerce-runtime-context.native';
import type { CommerceRuntimeValue } from '@/features/native-commercial-testflight/commerce-runtime-types';

const commerce: CommerceRuntimeValue = {
  supported: true, phase: 'loading', offerings: [],
  purchase: async () => ({ ok: false, message: 'not requested by this screen test' }),
  restorePurchases: async () => ({ ok: false, message: 'not requested by this screen test' }),
  refresh: async () => {},
};
function ProfileTab() {
  return <SafeAreaFrameContext.Provider value={{ x: 0, y: 0, width: 390, height: 844 }}>
    <SafeAreaInsetsContext.Provider value={{ top: 47, bottom: 34, left: 0, right: 0 }}>
      <CommerceRuntimeContext.Provider value={commerce}><ProfileRoute /></CommerceRuntimeContext.Provider>
    </SafeAreaInsetsContext.Provider>
  </SafeAreaFrameContext.Provider>;
}


jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
const mockPush = jest.fn();
let mockFocused = true;
const mockProfile = { displayName: '飞行学员', avatarUri: null, target: 'icao4-first' };

jest.mock('lucide-react-native', () => {
  const { View } = jest.requireActual('react-native');
  const Icon = (props: object) => <View {...props} />;
  return {
    Phone: Icon,
    Copy: Icon,
    Bookmark: Icon,
    ChevronRight: Icon,
    History: Icon,
    MessageCircle: Icon,
    Settings: Icon,
    Star: Icon,
    UserRound: Icon,
  };
});
jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const isFocused = mockFocused;
    jest.requireActual('react').useEffect(() => isFocused ? callback() : undefined, [callback, isFocused]);
  },
  usePathname: () => '/profile',
  useRouter: () => ({ push: mockPush }),
}));
jest.mock('@/features/question-bank/lib/study-catalog-progress', () => ({
  loadStudyCatalogProgress: jest.fn(),
}));
let mockCatalog = [
  { id: 'listening', title: '听力', declaredCardCount: 160, categories: [] },
  { id: 'sentences900', title: '900句', declaredCardCount: 120, categories: [] },
  { id: 'radiotelephony', title: '陆空通话', declaredCardCount: 120, categories: [] },
  { id: 'opi', title: 'OPI口语面试', declaredCardCount: 80, categories: [] },
];
jest.mock('@/features/question-bank/hooks/useStudyCatalog.native', () => ({ useStudyCatalog: () => mockCatalog }));
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: jest.fn() }));
jest.mock('@/features/account/profile-store.native', () => ({ useProfile: () => mockProfile }));

function readyAccount(accountId = 'business-account-a') {
  return {
    restoring: false, canAccessApp: true, accountReady: true, account: { accountId },
    session: { user: { id: `provider-${accountId}`, displayName: '已登录' } },
  };
}

describe('<ProfileTab />', () => {
  beforeEach(() => {
    jest.clearAllMocks(); mockFocused = true;
    jest.mocked(loadStudyCatalogProgress).mockResolvedValue({ listening: 0, sentences900: 0, radiotelephony: 0, opi: 0 });
    (useAuth as jest.Mock).mockReturnValue(readyAccount());
  });

  it('matches the empty profile baseline content', async () => {
    const screen = await render(<ProfileTab />);

    expect(screen.getByText('飞行学员')).toBeTruthy();
    expect(screen.queryByText('听你五个账号 · 已登录')).toBeNull();
    expect(screen.getByLabelText(/查看个人资料，.*听你五个账号 · 已登录/u)).toBeTruthy();
    expect(screen.getAllByText('0%')).toHaveLength(4);
    expect(screen.queryByText('ICAO 4 · 初考')).toBeNull();
    expect(screen.getByText('题库进度')).toBeTruthy();
    await fireEvent.press(screen.getByText('今日学习'));
    expect(mockPush).toHaveBeenCalledWith('/account/study-stats');
    expect(screen.queryByText('已完成卡片')).toBeNull();
    expect(screen.queryByText('学习次数')).toBeNull();
    expect(screen.queryByText(`© 2026 听你五个 · ${APP_DISPLAY_VERSION}`)).toBeNull();
  });

  it('shows the current invite-account name in the profile card', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      ...readyAccount(),
      session: { user: { id: 'user-1', displayName: '起落平安' } },
    });

    const screen = await render(<ProfileTab />);

    expect(screen.queryByText('听你五个账号 · 起落平安')).toBeNull();
    expect(screen.getByLabelText(/查看个人资料，.*听你五个账号 · 起落平安/u)).toBeTruthy();
  });

  it('shows restoration status without claiming the existing session is signed out', async () => {
    (useAuth as jest.Mock).mockReturnValue({ restoring: true, accountReady: false, session: undefined });

    const screen = await render(<ProfileTab />);

    expect(screen.getByText('正在恢复登录…')).toBeTruthy();
    expect(screen.queryByText('登录，开启你的学习记录')).toBeNull();
    expect(screen.queryByText('已完成卡片')).toBeNull();
    expect(loadStudyCatalogProgress).not.toHaveBeenCalled();
  });

  it('uses actual card progress independently of history records and refreshes on focus', async () => {
    jest.mocked(loadStudyCatalogProgress).mockResolvedValue({ listening: 5, sentences900: 2, radiotelephony: 0, opi: 0 });
    const screen = await render(<ProfileTab />);
    expect(screen.getByLabelText(/已练习 5 题/u)).toBeTruthy();
    expect(screen.getByLabelText(/已练习 2 题/u)).toBeTruthy();
    expect(loadStudyCatalogProgress).toHaveBeenCalledTimes(1);
    mockFocused = false; await screen.rerender(<ProfileTab />);
    jest.mocked(loadStudyCatalogProgress).mockResolvedValue({ listening: 6, sentences900: 3, radiotelephony: 0, opi: 0 });
    mockFocused = true; await screen.rerender(<ProfileTab />);
    await waitFor(() => expect(screen.getByLabelText(/已练习 6 题/u)).toBeTruthy());
    expect(screen.getByLabelText(/已练习 3 题/u)).toBeTruthy();
    expect(loadStudyCatalogProgress).toHaveBeenCalledTimes(2);
  });

  it('ignores the old business account read while a new account workspace is becoming ready', async () => {
    let resolveOld!: (stats: { listening: number; sentences900: number }) => void;
    jest.mocked(loadStudyCatalogProgress).mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
    const screen = await render(<ProfileTab />);
    (useAuth as jest.Mock).mockReturnValue({ ...readyAccount('business-account-b'), accountReady: false });
    await screen.rerender(<ProfileTab />);
    await act(async () => { resolveOld({ listening: 12, sentences900: 8 }); });
    expect(screen.queryByLabelText(/已练习 12 题/u)).toBeNull();
    expect(screen.getAllByText('—')).toHaveLength(4);
    jest.mocked(loadStudyCatalogProgress).mockResolvedValue({ listening: 3, sentences900: 1 });
    (useAuth as jest.Mock).mockReturnValue(readyAccount('business-account-b'));
    await screen.rerender(<ProfileTab />);
    expect(screen.getByLabelText(/已练习 3 题/u)).toBeTruthy();
    expect(screen.getByLabelText(/已练习 1 题/u)).toBeTruthy();
  });

  it('keeps all visible progress while equivalent or changed catalogs refresh, including a failed refresh', async () => {
    jest.mocked(loadStudyCatalogProgress).mockResolvedValue({ listening: 5, sentences900: 2, radiotelephony: 7, opi: 6 });
    const screen = await render(<ProfileTab />);
    let finish!: (value: { listening: number }) => void;
    jest.mocked(loadStudyCatalogProgress).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    mockCatalog = mockCatalog.map(bank => ({ ...bank }));
    await screen.rerender(<ProfileTab />);
    expect(screen.queryAllByText('—')).toHaveLength(0);
    expect(screen.getByLabelText(/已练习 5 题/u)).toBeTruthy();
    await act(async () => finish({ listening: 9 }));
    expect(screen.getByLabelText(/已练习 9 题/u)).toBeTruthy();
    jest.mocked(loadStudyCatalogProgress).mockRejectedValueOnce(new Error('temporary read failure'));
    mockCatalog = mockCatalog.map(bank => ({ ...bank }));
    await screen.rerender(<ProfileTab />);
    expect(screen.getByLabelText(/已练习 9 题/u)).toBeTruthy();
    expect(screen.getByText('进度读取失败，点击重试')).toBeTruthy();
  });

  it('does not reuse another target progress while its new totals are loading', async () => {
    jest.mocked(loadStudyCatalogProgress).mockResolvedValue({ listening: 55 });
    const screen = await render(<ProfileTab />);
    expect(screen.getByLabelText(/已练习 55 题/u)).toBeTruthy();
    jest.mocked(loadStudyCatalogProgress).mockReturnValueOnce(new Promise(() => {}));
    mockProfile.target = 'icao5-first';
    await screen.rerender(<ProfileTab />);
    expect(screen.queryByLabelText(/已练习 55 题/u)).toBeNull();
    mockProfile.target = 'icao4-first';
  });

  it('opens word favorites from the row below annotations', async () => {
    const screen = await render(<ProfileTab />);

    expect(screen.getByText('我的标注')).toBeTruthy();
    await fireEvent.press(screen.getByText('单词收藏'));

    expect(mockPush).toHaveBeenCalledWith('/word-favorites');
  });

  it('moves the guide to the settings page', async () => {
    const screen = await render(<ProfileTab />);
    expect(screen.queryByText('使用指南')).toBeNull();
    expect(screen.getByText('设置')).toBeTruthy();
  });

  it('opens the real feedback form from the profile menu', async () => {
    const screen = await render(<ProfileTab />);

    await fireEvent.press(screen.getByText('反馈中心'));

    expect(mockPush).toHaveBeenCalledWith('/info/feedback?center=1&compose=1&source=exam_report');
  });
});
