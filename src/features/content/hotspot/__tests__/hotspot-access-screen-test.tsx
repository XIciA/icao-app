import { fireEvent,render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { HotspotAccessResult } from '../access-state.native';
import { HotspotDetailScreen } from '../HotspotDetailScreen';
import { HotspotStudyScreen } from '../HotspotStudyScreen';
import { loadHotspotBriefs } from '../repository';
jest.mock('@/features/auth/use-member-action', () => ({useMemberAction:()=>mockPush}));
jest.mock('@/features/auth/use-login-entry', () => ({useLoginEntry:()=>mockLogin}));
jest.mock('../use-hotspot-overview.native', () => ({useHotspotOverview:()=>({retry:mockRetry,state:mockState})}));

const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;
let mockCenter: string | undefined;
const mockPush = jest.fn();
const mockLogin = jest.fn();
const mockRetry = jest.fn();
const mockUseHotspotAccess = jest.fn();
let mockState: { status: 'loading' } | HotspotAccessResult;

jest.mock('lucide-react-native', () => {
  const { View } = jest.requireActual('react-native');
  const Icon = (props: object) => <View {...props} />;
  return new Proxy({}, { get: () => Icon });
});

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ center: mockCenter }),
  usePathname: () => '/content/hotspot/test',
  useRouter: () => ({ back: mockBack, canGoBack: () => mockCanGoBack, replace: mockReplace, push: mockPush }),
}));

jest.mock('../use-hotspot-access.native', () => ({
  useHotspotAccess: (briefId: string) => {
    mockUseHotspotAccess(briefId);
    return { retry: mockRetry, state: mockState };
  },
}));

jest.mock('@/features/question-bank/components/QuestionBankStudyScreen', () => {
  const { Text } = jest.requireActual('react-native');
  return { QuestionBankStudyScreen: () => <Text>question-bank-study</Text> };
});

function withSafeArea(screen: React.ReactNode) {
  return (
    <SafeAreaProvider initialMetrics={{ frame: { height: 812, width: 375, x: 0, y: 0 }, insets: { bottom: 34, left: 0, right: 0, top: 47 } }}>
      {screen}
    </SafeAreaProvider>
  );
}

describe('OPI hotspot restricted states', () => {
  const brief = loadHotspotBriefs()[0];

  beforeEach(() => {
    jest.clearAllMocks();
    mockCanGoBack = true;
    mockCenter = undefined;
    mockState = { status: 'loading' };
  });

  it.each([HotspotDetailScreen, HotspotStudyScreen])('keeps one way back while loading %p', async (Component) => {
    const screen = await render(withSafeArea(<Component briefId={brief.id} />));
    expect(screen.getByText(/正在读取热点/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('返回'));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it.each([HotspotDetailScreen, HotspotStudyScreen])('returns direct links to the hotspot list after a load failure in %p', async (Component) => {
    mockCanGoBack = false;
    mockState = { brief, status: 'network-error' };
    const screen = await render(withSafeArea(<Component briefId={brief.id} />));
    await fireEvent.press(screen.getByLabelText('返回'));
    expect(mockReplace).toHaveBeenCalledWith('/content/hotspot');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('uses one membership prompt without exposing restricted questions', async () => {
    mockState = { brief, status: 'membership-required' };

    const screen = await render(withSafeArea(<HotspotDetailScreen briefId={brief.id} />));

    expect(screen.queryByText(brief.title)).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.getByText('会员内容')).toBeTruthy();
    expect(screen.queryByText('membership_required')).toBeNull();
    expect(screen.queryByText('涵盖话题与问题')).toBeNull();

    await fireEvent.press(screen.getByText('查看会员'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/account/[slug]', params: { slug: 'membership', from: 'learning' } });
    expect(screen.queryByText('刷新权益')).toBeNull();
  });

  it('reauthorizes a direct study deep link instead of trusting detail-screen state', async () => {
    mockState = { brief, status: 'membership-required' };

    const screen = await render(withSafeArea(<HotspotStudyScreen briefId={brief.id} />));

    expect(mockUseHotspotAccess).toHaveBeenCalledWith(brief.id);
    expect(screen.getByText('会员内容')).toBeTruthy();
    expect(screen.queryByText('question-bank-study')).toBeNull();
  });

  it('uses the shared failure prompt without exposing diagnostic details', async () => {
    mockState = {
      brief,
      requestId: 'request-safe_3',
      status: 'content-unavailable',
    };

    const screen = await render(withSafeArea(<HotspotDetailScreen briefId={brief.id} />));

    expect(screen.queryByText(/request-safe_3/u)).toBeNull();
    expect(screen.getByText('暂时无法加载')).toBeTruthy();
    expect(screen.queryByText(/https?:\/\//u)).toBeNull();
    expect(screen.queryByText(/content-unavailable|content_unavailable/u)).toBeNull();
  });

  it.each([
    [{ brief, status: 'login-required' }, '请重新登录后继续'],
    [{ brief, status: 'membership-required' }, '会员内容'],
    [{ brief, status: 'permission-denied' }, '当前账号无法访问这部分内容'],
    [{ brief, status: 'offline-authorization-expired' }, '需要联网验证'],
    [{ brief, status: 'rate-limited', retryAfterSeconds: 10 }, '请求过于频繁，请稍后重试'],
    [{ brief, status: 'network-error' }, '暂时无法连接网络'],
    [{ brief, status: 'service-error' }, '服务暂时繁忙'],
    [{ status: 'not-found' }, '内容不可用'],
    [{ brief, status: 'content-unavailable' }, '暂时无法加载'],
    [{ brief, status: 'ready', topics: [], session: {} }, '涵盖话题与问题（0）'],
  ] as const)('renders the full access view for %s', async (state, expectedText) => {
    mockState = state as HotspotAccessResult;

    const screen = await render(withSafeArea(<HotspotDetailScreen briefId={brief.id} />));

    expect(screen.getByText(expectedText)).toBeTruthy();
  });

  it('wires login CTA for login-required and omits retry/membership CTA for permission-denied', async () => {
    mockState = { brief, status: 'login-required' };
    const loginScreen = await render(withSafeArea(<HotspotDetailScreen briefId={brief.id} />));
    await fireEvent.press(loginScreen.getByText('重新登录'));
    expect(mockLogin).toHaveBeenCalledWith(`/content/hotspot/${encodeURIComponent(brief.id)}`);
    await loginScreen.unmount();

    mockState = { brief, status: 'permission-denied' };
    const permScreen = await render(withSafeArea(<HotspotStudyScreen briefId={brief.id} />));
    expect(permScreen.getByText('当前账号无法访问这部分内容')).toBeTruthy();
    expect(permScreen.queryByText('查看会员')).toBeNull();
    expect(permScreen.queryByText('重试')).toBeNull();
    expect(permScreen.getAllByRole('button')).toHaveLength(1);
    await permScreen.unmount();
    jest.clearAllMocks();
  });
});

it('shows full public questions and routes Start learning through the member action', async () => {
  const brief = loadHotspotBriefs()[0];
  const id = brief.topics[0].cardIds[0];
  mockState = {status:'ready',brief,topics:[{...brief.topics[0],cards:[{id,prompt:'How do you avoid severe weather?'}]}]} as unknown as HotspotAccessResult;
  const screen = await render(withSafeArea(<HotspotDetailScreen briefId={brief.id} />));
  expect(screen.getByText('How do you avoid severe weather?')).toBeTruthy();
  expect(screen.queryByText('question-bank-study')).toBeNull();
  await fireEvent.press(screen.getByText(/开始学习/));
  expect(mockPush).toHaveBeenCalledWith(`/content/hotspot/${encodeURIComponent(brief.id)}/study`);
  expect(mockUseHotspotAccess).not.toHaveBeenCalled();
});

it('does not expand an obsolete center selection to all questions', async () => {
  const brief = loadHotspotBriefs()[0];
  mockCenter = 'obsolete-center';
  mockState = { status: 'ready', brief, topics: [], session: { items: [] } } as unknown as HotspotAccessResult;
  const screen = await render(withSafeArea(<HotspotStudyScreen briefId={brief.id} />));
  expect(screen.queryByText('question-bank-study')).toBeNull();
  await fireEvent.press(screen.getByLabelText('\u91cd\u65b0\u9009\u62e9\u8003\u70b9'));
  expect(mockReplace).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/content/hotspot/[briefId]' }));
  mockCenter = undefined;
});
