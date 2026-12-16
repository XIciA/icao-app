import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AccountScreen } from '../AccountScreen';

const mockSignOut = jest.fn();
const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockRunSync = jest.fn();
const mockSyncStatus = jest.fn();

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ slug: 'settings' }),
  useRouter: () => ({ back: jest.fn(), canGoBack: () => true, push: mockPush, replace: mockReplace }),
}));
jest.mock('@/components/navigation/useAppRouter', () => ({
  useAppRouter: () => ({ back: jest.fn(), canGoBack: () => true, push: mockPush, replace: mockReplace }),
}));
jest.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({
    account: { accountId: 'acc-1', phone: '13800138000', phoneBound: true, hasPassword: true, providers: ['phone'] },
    session: { user: { id: 'u-1', providers: ['phone'], hasPassword: true } },
    signOut: mockSignOut,
  }),
}));
jest.mock('../profile-store.native', () => ({
  useProfile: () => ({ displayName: '学员', target: 'icao4-first' }),
}));
jest.mock('@/features/sync/learning-sync', () => ({
  runLearningSync: (...args: unknown[]) => mockRunSync(...args),
  getLearningSyncStatus: () => mockSyncStatus(),
}));
jest.mock('@/features/question-bank/platform/study-display-preferences', () => ({
  studyDisplayPreferenceOwner: () => 'acc-1',
  readStudyDisplayPreferences: jest.fn().mockResolvedValue({ autoPlay: false }),
  saveStudyDisplayPreferences: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/features/profile/StudyPreferencesSheet.native', () => ({ StudyPreferencesSheet: () => null }));
jest.mock('@/features/profile/ContactRow.native', () => ({ ContactRow: () => null }));
jest.mock('@/features/profile/AiAllowanceCard.native', () => ({ AiAllowanceCard: () => null }));
jest.mock('@/features/profile/StudyStatistics.native', () => ({ StudyStatisticsScreen: () => null }));
jest.mock('@/features/question-bank/downloads/DownloadManagementScreen', () => ({ DownloadManagementScreen: () => null }));
jest.mock('@/features/native-commercial-testflight/MembershipRoutePage', () => ({ MembershipRoutePage: () => null }));
jest.mock('@/features/learning-collaboration/CommunityPrivacySetting', () => ({ CommunityPrivacySetting: () => null }));
jest.mock('@/features/question-bank/platform/learning-store', () => ({ sqliteLearningStore: { getRecords: jest.fn().mockResolvedValue([]) } }));
jest.mock('@/features/ai/ai-client', () => ({ getCachedAiConsentHint: jest.fn().mockResolvedValue(false), hasAiConsent: jest.fn().mockResolvedValue(false), withdrawAiConsent: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../privacy-self-service.native', () => ({ clearLearningData: jest.fn(), deleteAllAiResults: jest.fn() }));
jest.mock('../AccountProfilePage.native', () => ({ AccountProfilePage: () => null }));

function SettingsView() {
  return (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } }}>
      <AccountScreen />
    </SafeAreaProvider>
  );
}

describe('AccountScreen settings logout confirmation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRunSync.mockResolvedValue(undefined);
    mockSyncStatus.mockResolvedValue({ pendingCount: 0 });
    mockSignOut.mockResolvedValue(undefined);
  });

  it('uses native Alert.alert with unsynced + local download warnings and destructive action', async () => {
    mockSyncStatus.mockResolvedValueOnce({ pendingCount: 2 });
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    try {
      const screen = await render(<SettingsView />);
      await fireEvent.press(screen.getByText('退出登录'));

      await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(1));
      const [title, message, buttons] = alertSpy.mock.calls[0]!;
      expect(title).toBe('退出登录');
      expect(message).toContain('还有未同步的记录');
      expect(message).toContain('本机下载将被清除。');
      expect(buttons).toEqual([
        expect.objectContaining({ text: '取消', style: 'cancel' }),
        expect.objectContaining({ text: '退出登录', style: 'destructive' }),
      ]);

      // Cancel does not sign out
      expect(mockSignOut).not.toHaveBeenCalled();

      // Confirm triggers signOut and routes to tabs
      await act(async () => {
        buttons?.[1]?.onPress?.();
      });
      await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
      expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
    } finally {
      alertSpy.mockRestore();
    }
  });

  it('surfaces inline error when signOut fails without navigating away', async () => {
    mockSignOut.mockRejectedValueOnce(new Error('network'));
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    try {
      const screen = await render(<SettingsView />);
      await fireEvent.press(screen.getByText('退出登录'));
      await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(1));
      const confirm = alertSpy.mock.calls[0]?.[2]?.[1];
      await act(async () => {
        confirm?.onPress?.();
      });
      await waitFor(() => expect(screen.getByText('退出失败，请稍后重试。')).toBeTruthy());
      expect(mockReplace).not.toHaveBeenCalled();
    } finally {
      alertSpy.mockRestore();
    }
  });
});
