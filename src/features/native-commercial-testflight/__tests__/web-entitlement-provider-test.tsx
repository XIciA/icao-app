import { useContext } from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Platform, Text } from 'react-native';
import { AiAllowanceCard } from '@/features/profile/AiAllowanceCard.native';
import { getNativeCommerceEnvironmentState } from '../commerce-environment.native';
import { WebEntitlementProvider } from '../WebEntitlementProvider';
import { CommerceRuntimeContext } from '../commerce-runtime-context.native';
import { getCommerceEntitlementSnapshot, resetCommerceEntitlementEventsForTests } from '../commerce-entitlement-events';
import type { CommerceRuntimeValue } from '../commerce-runtime-types';

let mockAccountId: string | undefined = 'account-a';
const mockApi = jest.fn();
const mockStorageRead = jest.fn();
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => (() => void) | undefined) => jest.requireActual('react').useEffect(effect, [effect]),
}));
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ accountReady: true,
  account: mockAccountId ? { accountId: mockAccountId } : undefined, session: { accessToken: `token:${mockAccountId}` },
}) }));
jest.mock('@/platform/api-client', () => ({ apiRequest: (...args: unknown[]) => mockApi(...args) }));
jest.mock('@/features/question-bank/data/member-content-cache', () => ({ activateQuestionBankContentAccount: jest.fn(async () => undefined) }));
jest.mock('@/platform/storage', () => ({ getItem: (...args: unknown[]) => mockStorageRead(...args) }));
jest.mock('../membership-expiry.native', () => ({ scheduleMembershipExpiry: jest.fn(() => jest.fn()) }));
let current: CommerceRuntimeValue;
function Probe() { current = useContext(CommerceRuntimeContext)!; return <Text>{current.phase}</Text>; }
function App() { return <WebEntitlementProvider><Probe /></WebEntitlementProvider>; }
const response = (active: boolean) => ({ production: { environment: 'production', serverTime: '2026-09-18T00:00:00Z',
  membership: { active, expiresAt: active ? '2030-01-01T00:00:00Z' : null }, aiPoints: { available: 10, nextGrantAt: null } } });
beforeEach(() => {
  jest.clearAllMocks(); resetCommerceEntitlementEventsForTests(); mockAccountId = 'account-a'; mockApi.mockReset().mockResolvedValue(response(true));
  mockStorageRead.mockReset().mockResolvedValue(null);
  window.addEventListener = jest.fn(); window.removeEventListener = jest.fn();
});

it('retries failed local preparation on demand before reading the allowance or membership', async () => {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  try {
    mockStorageRead.mockRejectedValueOnce(new Error('storage unavailable')).mockRejectedValueOnce(new Error('still unavailable'));
    mockApi.mockImplementation(async (path: string) => path === '/v1/commerce/allowance/current'
      ? { environment: 'production', serverTime: '2026-09-18T00:00:00Z', allowance: { mode: 'trial', remainingPercent: 73 } }
      : response(true));
    const screen = await render(<WebEntitlementProvider><Probe /><AiAllowanceCard /></WebEntitlementProvider>);
    await waitFor(() => expect(current.phase).toBe('error'));
    expect(getNativeCommerceEnvironmentState().status).toBe('inactive');
    expect(mockApi).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: '重试' }));
    await waitFor(() => expect(current.phase).toBe('error'));
    expect(mockStorageRead).toHaveBeenCalledTimes(2);
    expect(mockApi).not.toHaveBeenCalled();
    expect(screen.getByText('暂时无法读取')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '重试' }));
    await waitFor(() => expect(screen.getByText('73%')).toBeTruthy());
    expect(current.phase).toBe('ready');
    expect(mockStorageRead).toHaveBeenCalledTimes(3);
    expect(getNativeCommerceEnvironmentState()).toMatchObject({ status: 'active', accountId: 'account-a', environment: 'production' });
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: original });
  }
});

it('does not loop on a broken local store during background refreshes', async () => {
  jest.useFakeTimers();
  try {
    mockStorageRead.mockRejectedValue(new Error('storage unavailable'));
    const screen = await render(<App />);
    await waitFor(() => expect(current.phase).toBe('error'));
    await act(async () => { jest.advanceTimersByTime(180_000); });
    expect(mockStorageRead).toHaveBeenCalledTimes(1);
    expect(mockApi).not.toHaveBeenCalled();
    await screen.unmount();
  } finally {
    jest.useRealTimers();
  }
});

it('coalesces preparation retries and ignores a late storage read after switching accounts', async () => {
  let finish!: () => void;
  mockStorageRead.mockRejectedValueOnce(new Error('storage unavailable'))
    .mockReturnValueOnce(new Promise<void>((done) => { finish = done; }));
  const screen = await render(<App />);
  await waitFor(() => expect(current.phase).toBe('error'));
  let retry!: Promise<void>;
  await act(async () => { retry = current.refresh(); await current.refresh(); });
  expect(mockStorageRead).toHaveBeenCalledTimes(2);
  expect(mockApi).not.toHaveBeenCalled();
  mockAccountId = 'account-b';
  await screen.rerender(<App />);
  await waitFor(() => expect(current.phase).toBe('ready'));
  await act(async () => { finish(); await retry; });
  expect(mockApi).toHaveBeenCalledTimes(1);
  expect(getNativeCommerceEnvironmentState()).toMatchObject({ status: 'active', accountId: 'account-b' });
  expect(current.entitlementChange?.accountId).toBe('account-b');
});

it('reads production membership while exposing no browser checkout', async () => {
  await render(<App />);
  await waitFor(() => expect(current.phase).toBe('ready'));
  expect(current.entitlement?.membership.active).toBe(true);
  expect(current.supported).toBe(false);
  expect(current.offerings).toEqual([]);
  expect((await current.purchase('membership_7d_v1')).ok).toBe(false);
  expect(mockApi).toHaveBeenCalledTimes(1);
  expect(mockApi).toHaveBeenCalledWith('/v1/commerce/entitlements/current');
});

it('does not publish a delayed response belonging to the previous account', async () => {
  let resolve!: (value: ReturnType<typeof response>) => void;
  mockApi.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  const view = await render(<App />);
  await waitFor(() => expect(mockApi).toHaveBeenCalledTimes(1));
  mockAccountId = 'account-b'; mockApi.mockResolvedValue(response(false));
  await view.rerender(<App />);
  await waitFor(() => expect(current.phase).toBe('ready'));
  await act(async () => resolve(response(true)));
  expect(current.entitlement?.membership.active).toBe(false);
  expect(getCommerceEntitlementSnapshot()?.accountId).toBe('account-b');
  expect(getCommerceEntitlementSnapshot()?.snapshot?.membership.active).toBe(false);
});

it('shows a recoverable network error without replacing an existing member with a false nonmember', async () => {
  await render(<App />); await waitFor(() => expect(current.phase).toBe('ready'));
  mockApi.mockRejectedValueOnce(new Error('offline'));
  await act(async () => current.refresh());
  expect(current.phase).toBe('error'); expect(current.message).toContain('网络');
  expect(current.entitlement?.membership.active).toBe(true);
  mockApi.mockResolvedValue(response(false));
  await act(async () => current.refresh());
  expect(current.phase).toBe('ready'); expect(current.message).toBeUndefined();
  expect(current.entitlement?.membership.active).toBe(false);
});

it('clears membership immediately after logout', async () => {
  const view = await render(<App />); await waitFor(() => expect(current.phase).toBe('ready'));
  mockAccountId = undefined; await view.rerender(<App />);
  expect(current.entitlement).toBeUndefined(); expect(current.phase).toBe('unavailable');
  expect(getCommerceEntitlementSnapshot()?.snapshot).toBeUndefined();
});
