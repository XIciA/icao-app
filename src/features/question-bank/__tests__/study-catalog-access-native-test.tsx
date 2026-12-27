import { act, renderHook, waitFor } from '@testing-library/react-native';
import {
  beginCommerceEntitlementGeneration, publishCommerceEntitlementChange, resetCommerceEntitlementEventsForTests,
} from '@/features/native-commercial-testflight/commerce-entitlement-events';
import { getEmbeddedQuestionBanks, loadQuestionBank, subscribeQuestionBankCatalog } from '../data/repository.native';
import publicData from '../data/question-bank-public.json';
import { usePublicStudyCatalog, useStudyCatalog } from '../hooks/useStudyCatalog.native';
import type { QuestionBankDataset } from '../types';

jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => void) => jest.requireActual('react').useEffect(callback, [callback]),
}));
jest.mock('@/features/account/profile-store.native', () => ({
  useProfile: () => ({ target: 'icao5-first', studyScope: 'all' }),
}));
jest.mock('@/features/native-commercial-testflight/commerce-environment', () => ({
  nativeCommerceEnvironmentSnapshot: () => 'unchanged-owner',
  subscribeNativeCommerceEnvironment: () => () => undefined,
}));
jest.mock('../data/repository.native', () => ({
  getEmbeddedQuestionBanks: jest.fn(), loadQuestionBank: jest.fn(), subscribeQuestionBankCatalog: jest.fn(() => () => undefined),
}));

afterEach(() => {
  resetCommerceEntitlementEventsForTests();
  jest.clearAllMocks();
});

it('ignores the previous member directory if the guest home mounts before logout finishes', async () => {
  const bank = (publicData as QuestionBankDataset[]).find(item => item.id === 'opi')!;
  beginCommerceEntitlementGeneration('previous-owner');
  jest.mocked(getEmbeddedQuestionBanks).mockReturnValue([bank]);
  jest.mocked(loadQuestionBank).mockResolvedValue({
    dataset: { ...bank, title: 'previous owner', access: { ...bank.access!, membershipActive: true } },
    source: 'cache',
  });
  const { result } = await renderHook(() => usePublicStudyCatalog(true));
  expect(loadQuestionBank).toHaveBeenCalledTimes(1);
  expect(result.current[0].title).toBe(bank.title);
  expect(result.current[0].access?.membershipActive).toBe(false);
});

it('drops stale membership on expiry, reloads on restore, and ignores balance-only changes', async () => {
  const bank = (publicData as QuestionBankDataset[]).find(item => item.id === 'opi')!;
  const member = { ...bank, access: { ...bank.access!, membershipActive: true } };
  jest.mocked(getEmbeddedQuestionBanks).mockReturnValue([bank]);
  const load = jest.mocked(loadQuestionBank);
  const owner = beginCommerceEntitlementGeneration('test-owner');
  const publish = (active: boolean, available = 0) => publishCommerceEntitlementChange({
    ...owner, reason: active ? 'restore' : 'membership-expired',
    snapshot: {
      environment: 'production', serverTime: '2026-12-01T00:00:00Z',
      membership: { active, expiresAt: active ? '2027-01-01T00:00:00Z' : null },
      aiPoints: { available, nextGrantAt: null },
    },
  });
  publish(true);
  load.mockResolvedValue({ dataset: member, source: 'remote' });
  const { result } = await renderHook(() => useStudyCatalog());
  await waitFor(() => expect(result.current[0].access?.membershipActive).toBe(true));
  await act(() => { publish(true, 40); });
  expect(load).toHaveBeenCalledTimes(1);
  let finishExpiry!: (result: Awaited<ReturnType<typeof loadQuestionBank>>) => void;
  load.mockReturnValueOnce(new Promise(resolve => { finishExpiry = resolve; }));
  await act(() => { publish(false); });
  expect(result.current[0].access?.membershipActive).toBe(false);
  expect(load).toHaveBeenCalledTimes(2);
  await act(async () => { publish(true); });
  await waitFor(() => expect(result.current[0].access?.membershipActive).toBe(true));
  expect(load).toHaveBeenCalledTimes(3);
  await act(async () => { finishExpiry({ dataset: bank, source: 'cache' }); });
  expect(result.current[0].access?.membershipActive).toBe(true);
});

it('keeps equal catalog references while accepting a nested update with unchanged identifiers', async () => {
  const bank = (publicData as QuestionBankDataset[]).find(item => item.id === 'opi')!;
  jest.mocked(getEmbeddedQuestionBanks).mockReturnValue([bank]);
  jest.mocked(loadQuestionBank).mockResolvedValue({ dataset: bank, source: 'cache' });
  const { result } = await renderHook(() => useStudyCatalog());
  const publish = jest.mocked(subscribeQuestionBankCatalog).mock.calls.at(-1)![0];
  const original = result.current;
  const copy = JSON.parse(JSON.stringify(bank)) as QuestionBankDataset;
  await act(() => { publish(copy); });
  expect(result.current).toBe(original);
  copy.categories[0]!.topics[0]!.name = 'Updated topic';
  await act(() => { publish(copy); });
  expect(result.current[0]!.categories[0]!.topics[0]!.name).toBe('Updated topic');
});
