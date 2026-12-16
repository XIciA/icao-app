import { fireEvent, render } from '@testing-library/react-native';
import { Platform, Text as MockText } from 'react-native';
import AccountRoute from '../account/[slug]';
import DownloadPage from '../download';

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockCanGoBack = jest.fn();
let mockSignedIn = true;
let mockSlug = 'downloads';
const initialOS = Platform.OS;
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ slug: mockSlug }),
  Redirect: ({ href }: { href: string }) => <MockText>{href}</MockText>,
}));
jest.mock('@/components/navigation/useAppRouter', () => ({
  useAppRouter: () => ({ canGoBack: mockCanGoBack, back: mockBack, replace: mockReplace }),
}));
jest.mock('@/config/web-runtime', () => ({ isEdgeOneProductionWeb: () => true }));
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ canAccessApp: mockSignedIn }) }));
jest.mock('@/features/native-commercial-testflight/GuestMembershipPage', () => ({ GuestMembershipPage: () => <MockText>会员登录</MockText> }));
jest.mock('@/features/account/AccountScreen', () => ({ AccountScreen: () => <MockText>账号页面</MockText> }));
jest.mock('@/features/content/AppDownloadScreen', () => ({
  AppDownloadScreen: ({ onBack }: { onBack: () => void }) => <MockText onPress={onBack}>返回</MockText>,
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockSignedIn = true;
  mockSlug = 'downloads';
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
});
afterEach(() => { Object.defineProperty(Platform, 'OS', { configurable: true, value: initialOS }); });

it('sends formal Web download-management links to the app download page', async () => {
  const view = await render(<AccountRoute />);
  expect(view.getByText('/download')).toBeTruthy();
  mockSignedIn = false;
  mockSlug = 'membership';
  await view.rerender(<AccountRoute />);
  expect(view.getByText('会员登录')).toBeTruthy();
});

it.each(['ios', 'android'])('keeps download management on the native account route for %s', async os => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: os });
  const view = await render(<AccountRoute />);
  expect(view.getByText('账号页面')).toBeTruthy();
  await view.rerender(<DownloadPage />);
  expect(view.getByText('/')).toBeTruthy();
});

it.each([true, false])('returns Web visitors to the source when history exists (signed in %s)', async signedIn => {
  mockSignedIn = signedIn;
  mockCanGoBack.mockReturnValue(true);
  const view = await render(<DownloadPage />);
  await fireEvent.press(view.getByText('返回'));
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(mockReplace).not.toHaveBeenCalled();
});

it.each([true, false])('keeps the direct Web link fallback without history (signed in %s)', async signedIn => {
  mockSignedIn = signedIn;
  mockCanGoBack.mockReturnValue(false);
  const view = await render(<DownloadPage />);
  await fireEvent.press(view.getByText('返回'));
  expect(mockReplace).toHaveBeenCalledWith(signedIn ? '/(tabs)/discover' : '/auth/login');
  expect(mockBack).not.toHaveBeenCalled();
});
