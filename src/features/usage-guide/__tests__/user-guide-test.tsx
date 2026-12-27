import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { UserGuideScreen } from '../UserGuideScreen';

const mockBrowser = jest.fn();
const mockRouter = { back: jest.fn(), canGoBack: jest.fn(), replace: jest.fn() };
jest.mock('expo-web-browser', () => ({ openBrowserAsync: (...args: unknown[]) => mockBrowser(...args) }));
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => mockRouter }));

function guide() {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } }}>
    <UserGuideScreen />
  </SafeAreaProvider>;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRouter.canGoBack.mockReturnValue(true);
});

it('opens the HTML guide once and returns to the existing screen on native', async () => {
  const screen = await render(guide());
  await screen.rerender(guide());
  expect(mockBrowser).toHaveBeenCalledWith('https://readyoufife.com/app-guide/index.html', expect.any(Object));
  expect(mockBrowser).toHaveBeenCalledTimes(1);
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  expect(mockRouter.replace).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', {name:'题库学习'})).toBeNull();
});

it('retries after a failed open and falls back to Discover for cold deep links', async () => {
  mockBrowser.mockRejectedValueOnce(new Error('unavailable'));
  mockRouter.canGoBack.mockReturnValue(false);
  const screen = await render(guide());
  expect(await screen.findByText('暂时无法打开使用指南')).toBeTruthy();
  expect(mockRouter.replace).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('重试'));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)/discover'));
  expect(mockBrowser).toHaveBeenCalledTimes(2);
  expect(mockRouter.back).not.toHaveBeenCalled();
});

it('replaces the web deep link with the local HTML guide without a native browser', async () => {
  const platform = Platform.OS;
  const location = Object.getOwnPropertyDescriptor(window, 'location');
  const replace = jest.fn();
  try {
    Platform.OS = 'web';
    Object.defineProperty(window, 'location', { configurable: true, value: { replace } });
    await render(guide());
    expect(replace).toHaveBeenCalledWith('/app-guide/index.html');
    expect(mockBrowser).not.toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
  } finally {
    Platform.OS = platform;
    if (location) Object.defineProperty(window, 'location', location);
    else Reflect.deleteProperty(window, 'location');
  }
});
