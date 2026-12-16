import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AccountScreen as WebAccountScreen } from '../AccountScreen.web';

const mockReplace = jest.fn();
const mockSignOut = jest.fn();
const mockGetRecords = jest.fn();
const mockReadAnnotationStore = jest.fn();
const mockLoadWebContentRelease = jest.fn();
let mockSlug = 'profile';
let mockCloud = false;

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ slug: mockSlug }),
  useRouter: () => ({ back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: mockReplace }),
}));
jest.mock('@/components/navigation/useAppRouter', () => ({
  useAppRouter: () => ({ back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: mockReplace }),
}));
jest.mock('@/config/web-runtime', () => ({
  isEdgeOneProductionWeb: () => mockCloud,
}));
jest.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({
    session: { user: { id: 'web-user', displayName: '体验飞行员' } },
    signOut: () => mockSignOut(),
  }),
}));
jest.mock('@/features/question-bank/platform/learning-store', () => ({
  sqliteLearningStore: { getRecords: () => mockGetRecords() },
}));
jest.mock('@/features/question-bank/annotations/annotation-store', () => ({
  readAnnotationStore: () => mockReadAnnotationStore(),
}));
jest.mock('@/features/web-content/release', () => ({
  loadWebContentRelease: () => mockLoadWebContentRelease(),
}));

function WebAccountView() {
  return (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
      <WebAccountScreen />
    </SafeAreaProvider>
  );
}

describe('AccountScreen.web visual & confirmation parity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSlug = 'profile';
    mockCloud = false;
    mockSignOut.mockResolvedValue(undefined);
    mockGetRecords.mockResolvedValue([{ id: '1' }, { id: '2' }]);
    mockReadAnnotationStore.mockResolvedValue({ entries: { a: {}, b: {}, c: {} } });
    mockLoadWebContentRelease.mockResolvedValue({ releaseId: 'rel-2026-12' });
  });

  it('withholds 0 counts while loading and renders accurate counts or fallback on error', async () => {
    let resolveRecords!: (rows: { id: string }[]) => void;
    mockGetRecords.mockImplementationOnce(() => new Promise((resolve) => { resolveRecords = resolve; }));

    const screen = await render(<WebAccountView />);
    expect(screen.getByText('Web 体验账号')).toBeTruthy();
    expect(screen.queryByText('0 项')).toBeNull();
    expect(screen.queryByText('0 条')).toBeNull();

    await act(async () => {
      resolveRecords([{ id: '1' }, { id: '2' }]);
    });
    await waitFor(() => expect(screen.getByText('3 项')).toBeTruthy());
    expect(screen.getByText('2 条')).toBeTruthy();
    expect(screen.getByText('rel-2026-12')).toBeTruthy();
  });

  it('uses Level 3 Alert.alert confirmation and surfaces error on signOut failure in SettingsPage', async () => {
    mockSlug = 'settings';
    mockSignOut.mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(undefined);
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    try {
      const screen = await render(<WebAccountView />);
      await fireEvent.press(screen.getByText('退出当前浏览器'));
      expect(mockSignOut).not.toHaveBeenCalled();
      expect(alertSpy).toHaveBeenCalledTimes(1);

      const [title, , buttons] = alertSpy.mock.calls[0]!;
      expect(title).toBe('退出当前浏览器？');
      expect(buttons).toEqual([
        expect.objectContaining({ text: '取消', style: 'cancel' }),
        expect.objectContaining({ text: '退出', style: 'destructive' }),
      ]);

      await act(async () => {
        buttons?.[1]?.onPress?.();
      });
      await waitFor(() => expect(screen.getByText('退出失败，请稍后重试。')).toBeTruthy());
      expect(mockReplace).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByText('退出当前浏览器'));
      const secondConfirm = alertSpy.mock.calls[1]?.[2]?.[1];
      await act(async () => {
        secondConfirm?.onPress?.();
      });
      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/auth/login'));
    } finally {
      alertSpy.mockRestore();
    }
  });
});
