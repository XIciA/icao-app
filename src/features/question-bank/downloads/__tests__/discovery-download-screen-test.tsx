import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { DiscoveryDownloads } from '../DiscoveryDownloads.native';

const mockAccount = { accountId: 'a' };
const mockOpen = jest.fn();
const mockPush = jest.fn();
const mockStart = jest.fn();
const mockDelete = jest.fn();
const mockPause = jest.fn();
const mockLegacy = { kind: 'editorial', title: '备考', id: 'tips', bytes: 2048, version: '1' };
const mockATC = { kind: 'listen', title: '进近', id: 'ground', version: 'a' };
const mockState = { saved: { 'editorial-tips': mockLegacy }, jobs: {} as Record<string, unknown> };
const mockCatalog = {
  version: 'a',
  sections: [{ items: [mockATC, { kind: 'read', title: '精读', id: 'fuel' },
    { kind: 'article', title: '天气', id: 'metar' }, { kind: 'article', title: '外链', id: 'link', href: 'https://example.test' },
    { kind: 'video', title: '不缓存的视频', id: 'video' }] }],
};
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => ({ push: mockPush }) }));
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ account: mockAccount }) }));
jest.mock('@/features/native-commercial-testflight/commerce-environment', () => ({
  nativeCommerceEnvironmentSnapshot: () => 'a', subscribeNativeCommerceEnvironment: () => () => undefined,
}));
jest.mock('../../data/member-content-cache.native', () => ({ currentQuestionBankContentAccountId: () => 'a' }));
jest.mock('@/features/discovery-next/catalog', () => ({ useDiscoveryCatalog: () => ({ catalog: mockCatalog, loaded: true }) }));
jest.mock('@/features/discovery-next/navigation', () => ({ useOpenResource: () => mockOpen }));
jest.mock('@/features/editorial/use-editorial.native', () => ({
  useResourceEditorial: () => ({ status: 'ready', value: [{ title: '备考', slug: 'tips', version: 1 }], verified: true }),
}));
jest.mock('../discovery-library.native', () => ({
  discoveryOwner: () => 'owner',
  downloadKey: ({ kind, id }: { kind: string; id: string }) => (kind === 'editorial' ? 'editorial-' : 'item-') + id,
}));
jest.mock('../discovery-offline.native', () => ({
  subscribeDiscoveryDownloads: () => () => undefined, discoveryDownloads: () => mockState,
  inspectDiscoveryDownloads: async () => undefined, startDiscoveryDownload: (...args: unknown[]) => mockStart(...args),
  pauseDiscoveryDownload: (...args: unknown[]) => mockPause(...args), deleteDiscoveryDownload: (...args: unknown[]) => mockDelete(...args),
}));
jest.mock('expo-network', () => ({ getNetworkStateAsync: async () => ({ type: 'CELLULAR' }), NetworkStateType: { CELLULAR: 'CELLULAR' } }));
jest.mock('@react-navigation/native', () => ({ useFocusEffect: (fn: () => void) => jest.requireActual('react').useEffect(fn, [fn]) }));

afterEach(() => { jest.restoreAllMocks(); mockAccount.accountId = 'a'; mockState.jobs = {}; });
test('groups both article sources together, opens a local article and confirms deletion', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const page = await render(<DiscoveryDownloads />);
  await fireEvent.press(page.getByLabelText('普通文章，已下载 1/2'));
  expect(page.getByLabelText('下载 天气')).toBeTruthy();
  expect(page.queryByText('外链')).toBeNull();
  expect(page.queryByText('不缓存的视频')).toBeNull();
  await fireEvent.press(page.getByLabelText('备考'));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/content/resources/[articleSlug]', params: { articleSlug: 'tips' } });
  await fireEvent.press(page.getByLabelText('删除 备考'));
  expect(mockDelete).not.toHaveBeenCalled();
  alert.mock.calls[0][2]![1].onPress!();
  expect(mockDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'tips' }), 'owner');
});

test('cellular requires confirmation, and the pause button does not enqueue another download', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockState.jobs = { 'item-fuel': { status: '下载中', progress: 0.25 } };
  const page = await render(<DiscoveryDownloads />);
  await fireEvent.press(page.getByText('陆空通话精听'));
  await fireEvent.press(page.getByLabelText('下载 进近'));
  await waitFor(() => expect(alert).toHaveBeenCalled());
  expect(mockStart).not.toHaveBeenCalled();
  alert.mock.calls[0][2]![1].onPress!();
  expect(mockStart).toHaveBeenCalledWith(mockATC, 'owner', true);
  await fireEvent.press(page.getByText('航空英语精读'));
  await fireEvent.press(page.getByLabelText('暂停 精读'));
  expect(mockPause).toHaveBeenCalledTimes(1);
  expect(mockStart).toHaveBeenCalledTimes(1);
});

test('does not display another account’s files during provider handover', async () => {
  mockAccount.accountId = 'b';
  const page = await render(<DiscoveryDownloads />);
  expect(page.queryByText('普通文章')).toBeNull();
});
