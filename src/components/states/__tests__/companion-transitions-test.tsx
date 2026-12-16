import { act, fireEvent, render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AccountRestoreState } from '@/features/auth/AccountRestoreState.native';
import { ResourceEditorialScreen } from '@/features/editorial/ResourceEditorialScreen.native';
import { EditorialArticleScreen } from '@/features/editorial/EditorialArticleScreen';
import { GuestLearningBoundary } from '@/features/auth/GuestLearningBoundary.native';
import { colors } from '@/theme';

const mockLogin = jest.fn();
const mockBack = jest.fn();
const mockRetry = jest.fn();
const mockLoadState = jest.fn();
const mockSwitchToGuest = jest.fn();
jest.mock('@/features/editorial/use-editorial', () => ({
  useResourceEditorial: () => mockLoadState(),
  useEditorialArticle: () => mockLoadState(),
}));
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ canAccessApp: false }) }));
jest.mock('@/features/sync/learning-sync.native', () => ({ switchLearningSyncToGuest: () => mockSwitchToGuest() }));
jest.mock('@/features/auth/use-login-entry', () => ({ useLoginEntry: () => mockLogin }));
jest.mock('@/components/navigation/useAppRouter', () => ({
  useAppRouter: () => ({ canGoBack: () => true, back: mockBack }),
}));

const shortScreen = {
  frame: { width: 568, height: 320, x: 0, y: 0 },
  insets: { top: 20, bottom: 20, left: 0, right: 0 },
};

function resources() {
  return <SafeAreaProvider initialMetrics={shortScreen}><ResourceEditorialScreen /></SafeAreaProvider>;
}
beforeEach(() => jest.clearAllMocks());

it('keeps one header and back action when resources finish loading with no articles', async () => {
  mockLoadState.mockReturnValue({ status: 'loading' });
  const view = await render(resources());
  expect(view.getByText('资源分享')).toBeTruthy();
  expect(view.getByLabelText('正在加载资源…')).toBeTruthy();
  mockLoadState.mockReturnValue({ status: 'empty' });
  await view.rerender(resources());
  expect(view.getByText('资源分享')).toBeTruthy();
  expect(view.getByText('暂无资源文章')).toBeTruthy();
  expect(view.getAllByRole('button')).toHaveLength(1);
  await fireEvent.press(view.getByLabelText('返回'));
  expect(mockBack).toHaveBeenCalledTimes(1);
});

it.each([
  { cause: { status: 401 }, title: '请重新登录后继续', action: '重新登录', target: '/content/resources' },
  { cause: { code: 'membership_required' }, title: '会员内容', action: '查看会员', target: '/account/membership' },
  { cause: { status: 403 }, title: '当前账号无法访问这部分内容' },
  { cause: { status: 404 }, title: '内容不可用' },
  { cause: { status: 410 }, title: '内容不可用' },
  { cause: { status: 408 }, title: '暂时无法连接网络', action: '重试' },
  { cause: { status: 429 }, title: '请求过于频繁，请稍后重试', action: '重试' },
  { cause: { status: 503 }, title: '服务暂时繁忙', action: '重试' },
  { cause: { message: 'private_details' }, title: '暂时无法加载', action: '重试' },
])('keeps the resource header and correct actions for $title', async ({ cause, title, action, target }) => {
  mockLoadState.mockReturnValue({ status: 'error', error: cause, retry: mockRetry });
  const view = await render(resources());
  expect(view.getByText('资源分享')).toBeTruthy();
  expect(view.getByText(title)).toBeTruthy();
  expect(view.queryByText(/private_details/)).toBeNull();
  expect(view.getAllByLabelText('返回')).toHaveLength(1);
  expect(view.getAllByRole('button')).toHaveLength(action ? 2 : 1);
  if (action) await fireEvent.press(view.getByText(action));
  if (target) expect(mockLogin).toHaveBeenCalledWith(target);
  else expect(mockLogin).not.toHaveBeenCalled();
  expect(mockRetry).toHaveBeenCalledTimes(action === '重试' ? 1 : 0);
  expect(mockBack).not.toHaveBeenCalled();
});

it('preserves both account recovery paths, temporarily disables both while checking and re-enables them on failure', async () => {
  let rejectAttempt!: (error: Error) => void;
  const retry = jest.fn(() => new Promise<void>((_, reject) => { rejectAttempt = reject; }));
  const signOut = jest.fn(async () => undefined);
  const view = await render(
    <SafeAreaProvider initialMetrics={shortScreen}>
      <AccountRestoreState retry={retry} signOut={signOut} />
    </SafeAreaProvider>,
  );
  expect(view.getByText('暂时无法确认账号状态')).toBeTruthy();
  expect(view.getAllByRole('button')).toHaveLength(2);
  expect(view.getByRole('button', { name: '退出登录' })).toHaveStyle({ backgroundColor: colors.card });
  await fireEvent.press(view.getByText('重新检查'));
  expect(retry).toHaveBeenCalledTimes(1);
  expect(view.getByRole('button', { name: '重新检查' })).toBeDisabled();
  expect(view.getByRole('button', { name: '退出登录' })).toBeDisabled();
  await act(async () => { rejectAttempt(new Error('private_details')); });
  expect(view.queryByText(/private_details/)).toBeNull();
  expect(view.getByRole('button', { name: '重新检查' })).toBeEnabled();
  await fireEvent.press(view.getByText('退出登录'));
  expect(signOut).toHaveBeenCalledTimes(1);
});

function article() {
  return <SafeAreaProvider initialMetrics={shortScreen}><EditorialArticleScreen slug="local article" /></SafeAreaProvider>;
}

it('keeps the article header when an article is removed during loading', async () => {
  mockLoadState.mockReturnValue({ status: 'loading' });
  const view = await render(article());
  expect(view.getByText('备考文章')).toBeTruthy();
  expect(view.getByLabelText('正在加载文章…')).toBeTruthy();
  mockLoadState.mockReturnValue({ status: 'empty' });
  await view.rerender(article());
  expect(view.getByText('备考文章')).toBeTruthy();
  expect(view.getByText('内容不可用')).toBeTruthy();
  expect(view.getAllByRole('button')).toHaveLength(1);
  await fireEvent.press(view.getByLabelText('返回'));
  expect(mockBack).toHaveBeenCalledTimes(1);
});

it('keeps retry and the original article login destination distinct', async () => {
  mockLoadState.mockReturnValue({ status: 'error', error: { status: 408 }, retry: mockRetry });
  const view = await render(article());
  await fireEvent.press(view.getByText('重试'));
  expect(mockRetry).toHaveBeenCalledTimes(1);
  mockLoadState.mockReturnValue({ status: 'error', error: { status: 401 }, retry: mockRetry });
  await view.rerender(article());
  expect(view.getAllByRole('button')).toHaveLength(2);
  await fireEvent.press(view.getByText('重新登录'));
  expect(mockLogin).toHaveBeenCalledWith('/content/resources/local%20article');
  expect(mockBack).not.toHaveBeenCalled();
});

it('keeps guest content hidden through failure and retry until the workspace is ready', async () => {
  let finish!: () => void;
  mockSwitchToGuest.mockRejectedValueOnce(new Error('private_details'))
    .mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  const view = await render(
    <SafeAreaProvider initialMetrics={shortScreen}>
      <GuestLearningBoundary><Text>访客内容</Text></GuestLearningBoundary>
    </SafeAreaProvider>,
  );
  expect(view.queryByText('访客内容')).toBeNull();
  expect(view.queryByText(/private_details/)).toBeNull();
  expect(view.getByRole('button', { name: '返回' })).toHaveStyle({ backgroundColor: colors.card });
  await fireEvent.press(view.getByText('重新检查'));
  expect(view.getByTestId('global-loading-screen')).toBeTruthy();
  expect(view.queryByText('访客内容')).toBeNull();
  await act(async () => { finish(); });
  expect(view.getByText('访客内容')).toBeTruthy();
  expect(mockSwitchToGuest).toHaveBeenCalledTimes(2);
});
