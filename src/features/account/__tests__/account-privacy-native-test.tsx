import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AccountScreen } from '../AccountScreen';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockGetCachedAiConsentHint = jest.fn();
const mockHasAiConsent = jest.fn();
const mockWithdrawAiConsent = jest.fn();
const mockGetRecords = jest.fn();
const mockDeleteAllAiResults = jest.fn();
const mockClearLearningData = jest.fn();
let mockAuthState: {
  account?: { accountId: string; phone?: string; phoneBound: boolean; hasPassword?: boolean; providers: ('phone' | 'apple' | 'wechat')[] };
  accountReady?: boolean;
  restoring?: boolean;
  session?: { user: { id: string; providers: ('phone' | 'apple' | 'wechat')[]; hasPassword: boolean } };
};

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ slug: 'privacy' }),
  useRouter: () => ({ back: jest.fn(), canGoBack: () => true, push: mockPush, replace: mockReplace }),
}));
jest.mock('@/components/navigation/useAppRouter', () => ({
  useAppRouter: () => ({ back: jest.fn(), canGoBack: () => true, push: mockPush, replace: mockReplace }),
}));
jest.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({
    ...mockAuthState,
    signOut: jest.fn(),
  }),
}));
jest.mock('../profile-store.native', () => ({
  useProfile: () => ({ displayName: '学员', target: 'icao4-first' }),
}));
jest.mock('@/features/sync/learning-sync', () => ({
  runLearningSync: jest.fn().mockResolvedValue(undefined),
  getLearningSyncStatus: jest.fn().mockResolvedValue({ pendingCount: 0 }),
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
jest.mock('@/features/question-bank/platform/learning-store', () => ({
  sqliteLearningStore: { getRecords: () => mockGetRecords() },
}));
jest.mock('@/features/ai/ai-client', () => ({
  getCachedAiConsentHint: () => mockGetCachedAiConsentHint(),
  hasAiConsent: () => mockHasAiConsent(),
  withdrawAiConsent: () => mockWithdrawAiConsent(),
}));
jest.mock('../privacy-self-service.native', () => ({
  clearLearningData: (...args: unknown[]) => mockClearLearningData(...args),
  deleteAllAiResults: (...args: unknown[]) => mockDeleteAllAiResults(...args),
}));
jest.mock('../AccountProfilePage.native', () => ({ AccountProfilePage: () => null }));

function PrivacyView() {
  return (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } }}>
      <AccountScreen />
    </SafeAreaProvider>
  );
}

describe('AccountScreen PrivacyPage AI consent, count accuracy, and Level 3 confirmations', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthState = {
      account: { accountId: 'acc-1', phone: '+8613800138000', phoneBound: true, hasPassword: true, providers: ['phone'] },
      accountReady: true,
      restoring: false,
      session: { user: { id: 'u-1', providers: ['phone'], hasPassword: true } },
    };
    mockGetCachedAiConsentHint.mockResolvedValue(false);
    mockHasAiConsent.mockResolvedValue(false);
    mockWithdrawAiConsent.mockResolvedValue(undefined);
    mockGetRecords.mockResolvedValue([]);
    mockDeleteAllAiResults.mockResolvedValue({ deletedCount: 2 });
    mockClearLearningData.mockResolvedValue({ deletedCount: 5 });
  });

  it('never falsely renders 未同意 or 0 条 while AI consent and records are still loading', async () => {
    let resolveConsent!: (accepted: boolean) => void;
    let resolveRecords!: (records: { id: string; recordType: string }[]) => void;
    mockHasAiConsent.mockImplementationOnce(() => new Promise<boolean>((resolve) => { resolveConsent = resolve; }));
    mockGetRecords.mockImplementationOnce(() => new Promise((resolve) => { resolveRecords = resolve; }));

    const screen = await render(<PrivacyView />);

    expect(screen.queryByText('未同意')).toBeNull();
    expect(screen.queryByText('0 条')).toBeNull();
    expect(screen.getAllByText('读取中…').length).toBeGreaterThanOrEqual(2);

    // Even if local empty records settle first, 0 条 is withheld until AI consent read settles
    await act(async () => {
      resolveRecords([]);
    });
    expect(screen.queryByText('未同意')).toBeNull();
    expect(screen.queryByText('0 条')).toBeNull();

    await act(async () => {
      resolveConsent(false);
    });
    await waitFor(() => expect(screen.getByText('未同意')).toBeTruthy());
    expect(screen.getByText('0 条')).toBeTruthy();
  });

  it('withholds 未同意 and 0 条 when AI consent read fails and supports manual retry', async () => {
    mockHasAiConsent.mockRejectedValueOnce(new Error('network_offline')).mockResolvedValueOnce(true);
    mockGetRecords.mockResolvedValue([]);

    const screen = await render(<PrivacyView />);

    await waitFor(() => expect(screen.getByText('重新读取')).toBeTruthy());
    expect(screen.queryByText('未同意')).toBeNull();
    expect(screen.queryByText('0 条')).toBeNull();

    await fireEvent.press(screen.getByText('重新读取'));
    await waitFor(() => expect(screen.getByText('已同意')).toBeTruthy());
    expect(screen.getByText('0 条')).toBeTruthy();
  });

  it('requires Level 3 Alert.alert confirmation before revoking AI consent', async () => {
    mockHasAiConsent.mockResolvedValue(true);
    mockGetRecords.mockResolvedValue([
      { id: 'r-1', recordType: 'ai_result' },
      { id: 'r-2', recordType: 'ai_result' },
      { id: 'r-3', recordType: 'session' },
    ]);
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    try {
      const screen = await render(<PrivacyView />);
      await waitFor(() => expect(screen.getByText('撤回 AI 数据处理同意')).toBeTruthy());
      expect(screen.getByText('2 条')).toBeTruthy();

      await fireEvent.press(screen.getByText('撤回 AI 数据处理同意'));
      expect(mockWithdrawAiConsent).not.toHaveBeenCalled();
      expect(alertSpy).toHaveBeenCalledTimes(1);

      const [title, , buttons] = alertSpy.mock.calls[0]!;
      expect(title).toBe('撤回 AI 数据处理同意？');
      expect(buttons).toEqual([
        expect.objectContaining({ text: '取消', style: 'cancel' }),
        expect.objectContaining({ text: '确认撤回', style: 'destructive' }),
      ]);

      await act(async () => {
        buttons?.[1]?.onPress?.();
      });
      await waitFor(() => expect(mockWithdrawAiConsent).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.getByText('未同意')).toBeTruthy());
      expect(screen.getByText('AI 数据处理同意已撤回，不影响非 AI 学习。')).toBeTruthy();
    } finally {
      alertSpy.mockRestore();
    }
  });
});
