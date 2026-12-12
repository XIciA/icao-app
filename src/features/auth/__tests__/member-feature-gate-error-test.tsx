import { fireEvent, render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { ApiClientError } from '@/platform/api-client';
import { MemberFeatureGate } from '../MemberFeatureGate.native';

const mockLogin = jest.fn();
const mockReplace = jest.fn();
const mockRefresh = jest.fn();
let mockCommerce: {
  phase: string;
  errorCause?: unknown;
  entitlement?: { membership: { active: boolean; expiresAt?: string } };
  refresh: typeof mockRefresh;
};

jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('../AuthProvider', () => ({ useAuth: () => ({ canAccessApp: true }) }));
jest.mock('../use-login-entry', () => ({ useLoginEntry: () => mockLogin }));
jest.mock('@/components/navigation/useAppRouter', () => ({
  useAppRouter: () => ({ replace: mockReplace, canGoBack: () => false }),
}));
jest.mock('@/features/native-commercial-testflight/CommerceRuntimeProvider', () => ({
  useCommerceRuntime: () => mockCommerce,
}));
jest.mock('expo-router', () => ({
  usePathname: () => '/content/radio',
  useLocalSearchParams: () => ({}),
}));

describe('MemberFeatureGate error classification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCommerce = { phase: 'error', refresh: mockRefresh };
  });

  it('routes 401 errorCause to login CTA', async () => {
    mockCommerce.errorCause = new ApiClientError('invalid_session', 401);
    const screen = await render(<MemberFeatureGate><Text>protected</Text></MemberFeatureGate>);
    expect(screen.getByText('请重新登录后继续')).toBeTruthy();
    await fireEvent.press(screen.getByText('重新登录'));
    expect(mockLogin).toHaveBeenCalledWith('/content/radio', undefined, { replace: true, returnTo: '/(tabs)/discover' });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('routes confirmed membership_required errorCause to membership entry with destination', async () => {
    mockCommerce.errorCause = new ApiClientError('membership_required', 403);
    const screen = await render(<MemberFeatureGate><Text>protected</Text></MemberFeatureGate>);
    expect(screen.getByText('会员内容')).toBeTruthy();
    await fireEvent.press(screen.getByText('查看会员'));
    expect(mockReplace).toHaveBeenCalledWith('/account/membership?next=%2Fcontent%2Fradio');
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it('renders permission state without retry or purchase CTA on non-membership 403', async () => {
    mockCommerce.errorCause = new ApiClientError('content_access_revoked', 403);
    const screen = await render(<MemberFeatureGate><Text>protected</Text></MemberFeatureGate>);
    expect(screen.getByText('当前账号无法访问这部分内容')).toBeTruthy();
    expect(screen.queryByText('重试')).toBeNull();
    expect(screen.queryByText('查看会员')).toBeNull();
  });

  it.each([
    [new ApiClientError('rate_limited', 429, undefined, 20), '请求过于频繁，请稍后重试'],
    [new ApiClientError('internal_error', 503), '服务暂时繁忙'],
    [new TypeError('Network request failed'), '暂时无法连接网络'],
  ] as const)('classifies %p to %s with working retry', async (errorCause, expectedTitle) => {
    mockCommerce.errorCause = errorCause;
    const screen = await render(<MemberFeatureGate><Text>protected</Text></MemberFeatureGate>);
    expect(screen.getByText(expectedTitle)).toBeTruthy();
    await fireEvent.press(screen.getByText('重试'));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });
});
