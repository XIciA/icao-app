import { fireEvent, render, waitFor, within } from '@testing-library/react-native';

import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Platform } from 'react-native';

import { MembershipPage } from '../MembershipPage.native';

jest.mock('@react-navigation/native', () => ({...jest.requireActual('@react-navigation/native'), useIsFocused:()=>true}));

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockPurchase = jest.fn();
const mockRefresh = jest.fn();
const mockRestore = jest.fn();
let mockParams: { from?: string; next?: string } = {};
let mockCommerce: ReturnType<typeof runtimeValue>;
function runtimeValue(overrides: Record<string, unknown> = {}) {
  return {
    supported: true, phase: 'ready',
    offerings: [7, 31, 93].map((days) => ({ productKey: `membership_${days}d_v1`, displayName: `${days}天会员`, durationDays: days,
      recommended: false, localizedPrice: `HK$${days}.00`, currencyCode: 'HKD' })),
    entitlement: { environment: 'sandbox', membership: { active: false, expiresAt: null }, aiPoints: { available: 999 } },
    purchase: mockPurchase, refresh: mockRefresh, restorePurchases: mockRestore, ...overrides,
  };
}
jest.mock('expo-router', () => ({ useLocalSearchParams: () => mockParams,
  useRouter: () => ({ back: mockBack, canGoBack: () => true, replace: mockReplace }) }));
jest.mock('../CommerceRuntimeProvider', () => ({ useCommerceRuntime: () => mockCommerce }));

function Page() { return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } }}><MembershipPage /></SafeAreaProvider>; }

describe('Native membership purchase page', () => {
  beforeEach(() => {
    jest.clearAllMocks(); mockParams = {};
    mockPurchase.mockResolvedValue({ ok: true }); mockRefresh.mockResolvedValue(undefined); mockRestore.mockResolvedValue({ ok: true });
    mockCommerce = runtimeValue();
  });
  afterEach(() => jest.restoreAllMocks());

  it.each(['ios', 'android'] as const)('shows CNY channel prices above the struck original prices on %s', async (platform) => {
    jest.replaceProperty(Platform, 'OS', platform);
    mockCommerce = runtimeValue({ offerings: [
      { productKey: 'membership_7d_v1', durationDays: 7, localizedPrice: '¥28', currencyCode: 'CNY' },
      { productKey: 'membership_31d_v1', durationDays: 31, localizedPrice: '¥68', currencyCode: 'CNY' },
      { productKey: 'membership_93d_v1', durationDays: 93, localizedPrice: '¥168', currencyCode: 'CNY' },
    ] });
    const screen = await render(<Page />);
    for (const [days, price] of [[7, '¥28'], [31, '¥68'], [93, '¥168']] as const) {
      expect(within(screen.getByRole('radio', { name: `${days}天会员` })).getByText(price)).toBeTruthy();
    }
    for (const original of [68, 158, 358]) {
      expect(screen.getByLabelText(`原价${original}元`)).toHaveStyle({ textDecorationLine: 'line-through' });
      expect(screen.getByLabelText(`原价${original}元`)).toHaveTextContent(`¥${original}`);
    }
    expect(screen.getByText('开通31天会员 · ¥68')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: '7天会员' }));
    expect(screen.getByText('开通7天会员 · ¥28')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('membership-purchase'));
    expect(mockPurchase).toHaveBeenCalledWith('membership_7d_v1');
  });

  it('shows approved USD reference prices without replacing the StoreKit charge', async () => {
    mockCommerce = runtimeValue({ offerings: [
      { productKey: 'membership_7d_v1', durationDays: 7, localizedPrice: '$1.99', currencyCode: 'USD' },
      { productKey: 'membership_31d_v1', durationDays: 31, localizedPrice: '$5.99', currencyCode: 'USD' },
      { productKey: 'membership_93d_v1', durationDays: 93, localizedPrice: '$14.99', currencyCode: 'USD' },
    ] });
    const screen = await render(<Page />);
    for (const price of [10, 23, 53]) expect(screen.getByLabelText(`换算参考价${price}美元`)).toHaveStyle({ textDecorationLine: 'line-through' });
    expect(screen.getByText('开通31天会员 · $5.99')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('membership-purchase'));
    expect(mockPurchase).toHaveBeenCalledWith('membership_31d_v1');
    await fireEvent.press(screen.getByText('购买须知'));
    expect(screen.getByText(/美元划线价按人民币参考价折算/u)).toBeTruthy();
  });

  it('does not compare foreign currency prices with CNY original prices', async () => {
    const screen = await render(<Page />);
    expect(screen.getByText('HK$31.00')).toBeTruthy();
    expect(screen.queryByLabelText(/原价/u)).toBeNull();
  });

  it('shows member-only benefits, three equal choices and one button with the selected StoreKit price', async () => {
    const screen = await render(<Page />);
    for (const title of ['完整会员题库', '每周 AI 学习额度', '随身听会员音频', '模拟考试练习', 'OPI 热点练习', '题库离线下载']) expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByText('会员权益')).toBeTruthy();
    expect(screen.queryByText('权益相同，仅时长不同')).toBeNull();
    expect(screen.getByText('一次购买，到期不自动续费')).toBeTruthy();
    expect(screen.getByText('会员专享权益')).toBeTruthy();
    expect(screen.getByText(/用于 AI 评分/u)).toBeTruthy();
    expect(screen.queryByText(/录音转写/u)).toBeNull();
    expect(screen.getByLabelText('选择会员方案')).toHaveStyle({ flexDirection: 'row' });
    expect(screen.queryByText(/全题库 · AI 考官/u)).toBeNull();
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(screen.getByRole('radio', { name: '31天会员' }).props.accessibilityState.selected).toBe(true);
    expect(screen.queryByText('推荐')).toBeNull();
    expect(screen.queryByText('可用 AI 点数')).toBeNull();
    expect(screen.queryByText('刷新会员与点数')).toBeNull();
    expect(screen.getByText('开通31天会员 · HK$31.00')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: '93天会员' }));
    expect(mockPurchase).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('membership-purchase'));
    expect(mockPurchase).toHaveBeenCalledWith('membership_93d_v1');
  });

  it('keeps purchase terms and Apple restore accessible without a normal manual refresh button', async () => {
    const screen = await render(<Page />);
    await fireEvent.press(screen.getByText('恢复购买'));
    expect(mockRestore).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByText('购买须知'));
    expect(screen.getByText(/有效期内续费将顺延会员时间/u)).toBeTruthy();
    expect(screen.getByText('一次购买，到期不自动续费。')).toBeTruthy();
    expect(screen.queryByText(/权益相同/u)).toBeNull();
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it.each(['purchasing', 'restoring', 'loading', 'reconciling', 'pending'])('blocks another purchase while %s', async (phase) => {
    mockCommerce = runtimeValue({ phase });
    const screen = await render(<Page />);
    await fireEvent.press(screen.getByTestId('membership-purchase'));
    expect(mockPurchase).not.toHaveBeenCalled();
    if (phase === 'pending') {
      await fireEvent.press(screen.getByText('恢复购买'));
      expect(mockRestore).toHaveBeenCalledTimes(1);
    }
  });

  it('offers pending-result recheck without enabling another purchase', async () => {
    mockCommerce = runtimeValue({ phase: 'pending', error: { retryable: false, userMessage: '购买结果确认中，权益到账后会自动更新，你可以继续使用。' } });
    const screen = await render(<Page />);
    expect(screen.getByText(/你可以继续使用/u)).toBeTruthy();
    await fireEvent.press(screen.getByText('检查购买结果'));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('membership-purchase'));
    expect(mockPurchase).not.toHaveBeenCalled();
  });

  it('offers a retry only after a retryable failure and never invents a price', async () => {
    mockCommerce = runtimeValue({ phase: 'error', offerings: [], error: { retryable: true, userMessage: '商品暂时无法读取' } });
    const screen = await render(<Page />);
    expect(screen.getAllByText('—')).toHaveLength(3);
    expect(screen.queryByLabelText(/原价/u)).toBeNull();
    await fireEvent.press(screen.getByTestId('membership-purchase'));
    expect(mockPurchase).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('重新检查'));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('shows renewal dates in the same page and does not return a My-page visitor automatically', async () => {
    mockCommerce = runtimeValue({ entitlement: { membership: { active: true, expiresAt: '2027-01-01T00:00:00Z' } } });
    const screen = await render(<Page />);
    expect(screen.getByText('选择会员方案')).toBeTruthy();
    expect(screen.getByText('会员权益')).toBeTruthy();
    expect(screen.getByText(/续费后预计至.*到期不自动续费/u)).toBeTruthy();
    expect(screen.getByText(/当前有效期至/u)).toBeTruthy();
    expect(screen.getByText(/续费后预计至/u)).toBeTruthy();
    expect(screen.queryByText(/^有效期至/u)).toBeNull();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('never reports active membership while entitlement is still loading and never stays on price-loading copy when unavailable', async () => {
    mockCommerce = runtimeValue({ phase: 'loading', offerings: [], entitlement: undefined });
    const screen = await render(<Page />);
    expect(screen.getByText('状态核对中')).toBeTruthy();
    expect(screen.queryByText('会员续费')).toBeNull();
    expect(screen.queryByText(/已开通/u)).toBeNull();

    mockCommerce = runtimeValue({ supported: false, phase: 'unavailable', offerings: [], entitlement: undefined });
    await screen.rerender(<Page />);
    expect(screen.getByText('当前暂不可购买')).toBeTruthy();
    expect(screen.queryByText(/正在读取套餐价格/u)).toBeNull();
    expect(screen.getAllByText('—')).toHaveLength(3);
  });

  it('returns to the requesting learning page after the shared entitlement becomes active', async () => {
    mockParams = { from: 'learning' };
    const screen = await render(<Page />);
    expect(mockBack).not.toHaveBeenCalled();
    mockCommerce = runtimeValue({ entitlement: { membership: { active: true, expiresAt: '2027-01-01T00:00:00Z' } } });
    await screen.rerender(<Page />);
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
  });
});

it('resumes the chosen member activity after purchase', async () => {
  mockParams = {next:'/content/mock-exam'};
  mockCommerce = runtimeValue();
  const screen = await render(<Page />);
  expect(mockReplace).not.toHaveBeenCalled();
  mockCommerce = runtimeValue({entitlement:{membership:{active:true}}});
  await screen.rerender(<Page />);
  expect(mockReplace).toHaveBeenCalledWith('/content/mock-exam');
});
