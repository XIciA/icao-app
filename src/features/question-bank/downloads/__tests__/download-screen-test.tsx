import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import type { OfflineManifest } from '@icao/contracts';
import { DownloadManagementScreen } from '../DownloadManagementScreen.native';
const mockState: Record<string, unknown> = {};
const mockManifest = jest.fn(); const mockStart = jest.fn(); const mockDelete = jest.fn(); const mockCancel = jest.fn();
const mockListeners = new Set<() => void>();
jest.mock('../DiscoveryDownloads.native', () => ({ DiscoveryDownloads: () => null }));
jest.mock('../release-metadata', () => ({ readDownloadReleaseMetadata: async () => [], refreshDownloadReleaseMetadata: async () => [], downloadPublicationDate: () => '2026-10-31' }));
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({}) }));
jest.mock('@/features/account/profile-store.native', () => ({ useProfile: () => ({ target: 'icao4_initial', studyScope: 'selected' }) }));
jest.mock('@/platform/audio/audio-session-orchestrator', () => ({ audioSessionOrchestrator: { getActiveOwner: () => undefined } }));
jest.mock('expo-network', () => ({ getNetworkStateAsync: async () => ({ isConnected: true, type: 'WIFI' }), NetworkStateType: { CELLULAR: 'CELLULAR' } }));
jest.mock('@/components/navigation/TopBar', () => ({ TopBar: ({ title, right }: any) => { const { Text, View } = jest.requireActual('react-native'); return <View><Text>{title}</Text>{right}</View>; } }));
jest.mock('@/components/ui', () => {
  const { Text, View, Pressable } = jest.requireActual('react-native');
  return { AppText: ({ children, ...props }: any) => <Text {...props}>{children}</Text>, Screen: ({ header, children }: any) => <View>{header}{children}</View>, Button: ({ children, onPress, disabled }: any) => <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}><Text>{children}</Text></Pressable> };
});
jest.mock('../download-manager.native', () => ({
  downloadSnapshot: () => mockState, subscribeDownloads: (fn: () => void) => { mockListeners.add(fn); return () => mockListeners.delete(fn); },
  prepareDownloads: async () => undefined, checkDownloadUpdates: async () => '已是最新',
  loadDownloadManifest: (...args: unknown[]) => mockManifest(...args), startDownload: (...args: unknown[]) => mockStart(...args),
  deleteDownload: (...args: unknown[]) => mockDelete(...args), cancelDownload: (...args: unknown[]) => mockCancel(...args),
  packageIncludes: (item: any, scope: string) => item?.saved?.scope === scope,
  remainingDownloadBytes: async () => 1000000,
}));
const manifest = (bankId: string, scope: string) => ({ bankId, scope, version: 1, checksum: 'a'.repeat(64), fingerprint: 'one', sizeBytes: scope === 'all' ? 2000000 : 1000000, resources: [], topics: [] }) as OfflineManifest;
beforeEach(() => { for (const key of Object.keys(mockState)) delete mockState[key]; mockManifest.mockReset().mockImplementation(async (bank, scope) => manifest(bank, scope)); mockStart.mockReset().mockResolvedValue(undefined); mockDelete.mockReset().mockResolvedValue(undefined); mockCancel.mockReset().mockResolvedValue(undefined); });
test('always shows all banks and consistent size before downloading; range changes do not download', async () => {
  await render(<DownloadManagementScreen />);
  for (const name of ['听力', '900 句', '陆空通话', 'OPI', '故事复诵']) expect(screen.getByText(name)).toBeTruthy();
  await waitFor(() => expect(screen.getByText('1.0 MB')).toBeTruthy());
  expect(screen.queryByText('下载大小')).toBeNull();
  const range = screen.getByLabelText('选择下载范围：精选题库');
  await fireEvent.press(range);
  expect(screen.getByText('1.0 MB').props.variant).toBe('micro');
  await fireEvent.press(screen.getByText('最全题库'));
  await waitFor(() => expect(screen.getByText('2.0 MB')).toBeTruthy());
  expect(mockStart).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('900 句'));
  await waitFor(() => expect(screen.getByText('四级')).toBeTruthy());
  const level = screen.getByLabelText('选择下载范围：四级');
  await fireEvent.press(level);
  expect(screen.getByText('五级')).toBeTruthy();
});
test('download uses a button and completed content keeps size without a success popup', async () => {
  await render(<DownloadManagementScreen />);
  await waitFor(() => expect(screen.getByLabelText('下载')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('下载'));
  await waitFor(() => expect(mockStart).toHaveBeenCalledWith(expect.objectContaining({ scope: 'selected' })));
});
test('downloaded and progress data use the same small text; deletion needs one confirmation', async () => {
  mockState.listening = { saved: manifest('listening', 'selected'), target: manifest('listening', 'all'), phase: 'paused', completed: 6, total: 10 };
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await render(<DownloadManagementScreen />);
  await waitFor(() => expect(screen.getByText('60%')).toBeTruthy());
  expect(screen.queryByText('下载进度')).toBeNull();
  expect(screen.getByText('60%').props.variant).toBe('micro');
  await fireEvent.press(screen.getByLabelText('删除下载'));
  expect(alert).toHaveBeenCalledTimes(1); expect(mockDelete).not.toHaveBeenCalled();
  const buttons = alert.mock.calls[0][2]!;
  expect(buttons.map(button => button.text)).toEqual(['取消', '删除']);
  await act(async () => { buttons[1].onPress?.(); });
  expect(mockDelete).toHaveBeenCalledWith('listening'); alert.mockRestore();
});

test('displays only saved manifests in the offline summary, including independent vocabulary books', async () => {
  mockState.listening = { saved: manifest('listening', 'selected'), target: manifest('listening', 'all'), phase: 'paused', completed: 6, total: 10 };
  mockState['vocabulary:preview'] = { saved: manifest('vocabulary', 'preview'), phase: 'idle', completed: 10, total: 10 };
  mockState['vocabulary:icao4'] = { saved: manifest('vocabulary', 'icao4'), phase: 'idle', completed: 10, total: 10 };
  await render(<DownloadManagementScreen />);
  await waitFor(() => expect(screen.getByText('3.0 MB')).toBeTruthy());
  expect(screen.getByText('3 / 8 已下载')).toBeTruthy();
});
test('sixth card reuses the same fixed row and switches three independent vocabulary books', async () => {
  await render(<DownloadManagementScreen />);
  await fireEvent.press(screen.getByText('单词'));
  await waitFor(() => expect(screen.getByLabelText('选择下载范围：ICAO考前预习')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('选择下载范围：ICAO考前预习'));
  await fireEvent.press(screen.getByText('ICAO 4 必会'));
  await waitFor(() => expect(mockManifest).toHaveBeenCalledWith('vocabulary', 'icao4'));
  await fireEvent.press(screen.getByLabelText('下载'));
  await waitFor(() => expect(mockStart).toHaveBeenCalledWith(expect.objectContaining({ bankId: 'vocabulary', scope: 'icao4' })));
});

test('uses byte progress and reserves complete presentation until validation finishes', async () => {
  const target = manifest('listening', 'selected');
  mockState.listening = { target, phase: 'downloading', completed: 0, total: 10, downloadedBytes: 250000, totalBytes: 1000000 };
  const view = await render(<DownloadManagementScreen />);
  await waitFor(() => expect(screen.getByText('25%')).toBeTruthy());
  await act(async () => { mockState.listening = { target, phase: 'verifying', completed: 10, total: 10, downloadedBytes: 1000000, totalBytes: 1000000 }; mockListeners.forEach(fn => fn()); });
  await view.rerender(<DownloadManagementScreen key="verifying" />);
  expect(screen.getByText('99%')).toBeTruthy(); expect(screen.queryByText('已下载')).toBeNull();
});

test.each(['saved', 'paused'])('retains the %s package on failed deletion, exposes the error and clears it on a successful retry', async kind => {
  mockState.listening = { saved: manifest('listening', 'selected'), phase: 'idle',
    ...(kind === 'paused' ? { target: manifest('listening', 'all'), phase: 'paused', completed: 6, total: 10 } : {}) };
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockDelete.mockRejectedValueOnce(new Error('local_remove_failed')).mockImplementationOnce(async () => { delete mockState.listening; });
  try {
    const view = await render(<DownloadManagementScreen />);
    const remove = async () => {
      await fireEvent.press(screen.getByLabelText('删除下载'));
      await act(async () => { alert.mock.calls.at(-1)?.[2]?.find(b => b.style === 'destructive')?.onPress?.(); });
    };
    await remove();
    expect(await screen.findByText('删除失败')).toBeTruthy();
    expect(screen.getByText('1 / 8 已下载')).toBeTruthy();
    expect(screen.getByLabelText('删除下载')).toBeEnabled();
    await remove();
    await view.rerender(<DownloadManagementScreen />);
    expect(mockDelete).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('删除失败')).toBeNull();
    expect(screen.getByText('0 / 8 已下载')).toBeTruthy();
  } finally { alert.mockRestore(); }
});

test('a failed vocabulary deletion stays on the affected book when switching scopes', async () => {
  mockState['vocabulary:preview'] = { saved: manifest('vocabulary', 'preview'), phase: 'idle' };
  mockState['vocabulary:icao4'] = { saved: manifest('vocabulary', 'icao4'), phase: 'idle' };
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockDelete.mockRejectedValueOnce(new Error('local_remove_failed'));
  try {
    await render(<DownloadManagementScreen />);
    await fireEvent.press(screen.getByText('单词'));
    await fireEvent.press(screen.getByLabelText('删除下载'));
    await act(async () => { alert.mock.calls[0][2]?.find(b => b.style === 'destructive')?.onPress?.(); });
    expect(mockDelete).toHaveBeenCalledWith('vocabulary:preview');
    expect(await screen.findByText('删除失败')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('选择下载范围：ICAO考前预习'));
    await fireEvent.press(screen.getByText('ICAO 4 必会'));
    expect(screen.queryByText('删除失败')).toBeNull();
    expect(screen.getByText('已下载')).toBeTruthy();
  } finally { alert.mockRestore(); }
});

test('exposes pause failure feedback when cancelDownload rejects and clears it on retry', async () => {
  const target = manifest('listening', 'selected');
  mockState.listening = { target, phase: 'downloading', completed: 3, total: 10, downloadedBytes: 300000, totalBytes: 1000000 };
  mockCancel.mockRejectedValueOnce(new Error('pause_persist_failed')).mockImplementationOnce(async () => {
    mockState.listening = { target, phase: 'paused', completed: 3, total: 10, downloadedBytes: 300000, totalBytes: 1000000 };
  });
  const view = await render(<DownloadManagementScreen />);
  await fireEvent.press(screen.getByLabelText('暂停下载'));
  expect(await screen.findByText('暂停失败')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('暂停下载'));
  await view.rerender(<DownloadManagementScreen />);
  expect(mockCancel).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('暂停失败')).toBeNull();
  expect(screen.getByText('已暂停')).toBeTruthy();
});
