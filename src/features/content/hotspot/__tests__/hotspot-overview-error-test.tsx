import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiClientError, apiRequest } from '@/platform/api-client';
import { HotspotDetailScreen } from '../HotspotDetailScreen.native';
import { loadHotspotBriefs } from '../repository.native';

const mockPush = jest.fn();
const mockLogin = jest.fn();
const mockBack = jest.fn();

jest.mock('@/platform/api-client', () => {
  const actual = jest.requireActual('@/platform/api-client');
  return {
    ...actual,
    apiRequest: jest.fn(),
  };
});

jest.mock('@/features/auth/use-member-action', () => ({ useMemberAction: () => mockPush }));
jest.mock('@/features/auth/use-login-entry', () => ({ useLoginEntry: () => mockLogin }));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({}),
  usePathname: () => '/content/hotspot/test',
  useRouter: () => ({ back: mockBack, canGoBack: () => true, push: mockPush, replace: jest.fn() }),
}));
jest.mock('lucide-react-native', () => {
  const { View } = jest.requireActual('react-native');
  const Icon = (props: object) => <View {...props} />;
  return new Proxy({}, { get: () => Icon });
});

function withSafeArea(screen: React.ReactNode) {
  return (
    <SafeAreaProvider initialMetrics={{ frame: { height: 812, width: 375, x: 0, y: 0 }, insets: { bottom: 34, left: 0, right: 0, top: 47 } }}>
      {screen}
    </SafeAreaProvider>
  );
}

describe('useHotspotOverview + HotspotDetailScreen error classification', () => {
  const brief = loadHotspotBriefs()[0];
  const mockApiRequest = jest.mocked(apiRequest);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('keeps a working back action when the detail request is still pending', async () => {
    mockApiRequest.mockImplementationOnce(() => new Promise(() => {}));
    const screen = await render(withSafeArea(<HotspotDetailScreen briefId={brief.id} />));
    expect(screen.getByText('热点详情')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('返回'));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it.each([
    [new ApiClientError('invalid_session', 401), '请重新登录后继续', '重新登录'],
    [new ApiClientError('content_access_revoked', 403), '当前账号无法访问这部分内容', '返回'],
    [new ApiClientError('hotspot_question_unavailable', 404), '内容不可用', '返回'],
    [new ApiClientError('rate_limited', 429, undefined, 15), '请求过于频繁，请稍后重试', '重试'],
    [new ApiClientError('internal_error', 503), '服务暂时繁忙', '重试'],
    [new TypeError('Network request failed'), '暂时无法连接网络', '重试'],
  ] as const)('classifies overview error %p to %s', async (error, expectedTitle, expectedButton) => {
    mockApiRequest.mockRejectedValueOnce(error);

    const screen = await render(withSafeArea(<HotspotDetailScreen briefId={brief.id} />));
    await waitFor(() => expect(screen.getByText(expectedTitle)).toBeTruthy());
    expect(screen.getByText(expectedButton)).toBeTruthy();

    if (expectedButton === '重新登录') {
      await fireEvent.press(screen.getByText('重新登录'));
      expect(mockLogin).toHaveBeenCalledWith(`/content/hotspot/${encodeURIComponent(brief.id)}`);
    } else if (expectedTitle === '当前账号无法访问这部分内容') {
      expect(screen.queryByText('查看会员')).toBeNull();
      expect(screen.queryByText('重试')).toBeNull();
    }
  });
});
