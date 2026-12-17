import { fireEvent, render, waitFor } from '@testing-library/react-native';
import type { TeachingDashboard } from '@icao/contracts/learning-collaboration';
import { ApiClientError } from '@/platform/api-client';
import type { QuestionBankStudyItem } from '@/features/question-bank/types';
import { TeachingScreen } from '../TeachingScreen';
import { TeachingStudentSpace } from '../TeachingStudentSpace';
import { CommunityCard } from '../StudyCollaboration';
import { MediaAttachment } from '../MediaAttachment';
import { collaborationRequest } from '../client';

const mockPush = jest.fn();
const mockLogin = jest.fn();
const mockRefresh = jest.fn();
let mockPathname = '/teaching';
let mockSearchParams: Record<string, string | string[] | undefined> = {};
let mockDashboardState: {
  dashboard: TeachingDashboard | null;
  loading: boolean;
  error?: string;
  errorCause?: unknown;
  refresh: typeof mockRefresh;
};
let mockOwner = { accountId: 'teacher-1', generation: 1, status: 'active' };

jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true, usePreventRemove: jest.fn() }));
jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn(async () => undefined),
  setIsAudioActiveAsync: jest.fn(async () => undefined),
  useAudioPlayer: jest.fn(() => ({ play: jest.fn(), pause: jest.fn(), remove: jest.fn() })),
  useAudioRecorder: jest.fn(() => ({ prepareToRecordAsync: jest.fn(), record: jest.fn(), stop: jest.fn() })),
  RecordingPresets: { HIGH_QUALITY: {} },
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/navigation/useAppRouter', () => ({
  useAppRouter: () => ({ back: jest.fn(), canGoBack: () => true, push: mockPush, replace: jest.fn(), setParams: jest.fn() }),
}));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockSearchParams,
  usePathname: () => mockPathname,
  useRouter: () => ({ back: jest.fn(), canGoBack: () => true, push: mockPush, replace: jest.fn() }),
}));
jest.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ account: { accountId: 'teacher-1', phone: '+8613900000000' } }),
}));
jest.mock('@/features/auth/use-login-entry', () => ({ useLoginEntry: () => mockLogin }));
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({
  getNativeCommerceEnvironmentState: () => mockOwner,
  subscribeNativeCommerceEnvironment: () => () => undefined,
}));
jest.mock('@/features/question-bank/data/repository.native', () => ({ getEmbeddedQuestionBanks: () => [] }));
jest.mock('@/features/question-bank/platform/remote-resource-service.native', () => ({
  clientVisibleSignedResourceUrl: (url: string) => url,
}));
jest.mock('@/components/screens/TabPlaceholderScreen.native', () => ({
  QuestionBankHome: ({ title }: { title: string }) => {
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return <Text>{title}</Text>;
  },
}));
jest.mock('../client', () => ({
  useTeachingDashboard: () => mockDashboardState,
  collaborationRequest: jest.fn(),
  syncStudentLearning: jest.fn(),
  refreshTeachingDashboardStrict: () => mockRefresh(),
  captureCollaborationOwner: () => () => undefined,
}));

const mockRequest = jest.mocked(collaborationRequest);

describe('learning-collaboration error classification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = '/teaching';
    mockSearchParams = {};
    mockRefresh.mockResolvedValue(undefined);
    mockOwner = { accountId: 'teacher-1', generation: 1, status: 'active' };
    mockDashboardState = {
      dashboard: null,
      loading: false,
      refresh: mockRefresh,
    };
  });

  it('classifies TeachingScreen dashboard errors without suggesting membership on 403', async () => {
    mockDashboardState = {
      dashboard: null,
      loading: false,
      error: '登录失效',
      errorCause: new ApiClientError('invalid_session', 401),
      refresh: mockRefresh,
    };
    const authScreen = await render(<TeachingScreen />);
    expect(authScreen.getByText('请重新登录后继续')).toBeTruthy();
    await fireEvent.press(authScreen.getByText('重新登录'));
    expect(mockLogin).toHaveBeenCalledWith('/teaching');
    await authScreen.unmount();

    mockDashboardState = {
      dashboard: null,
      loading: false,
      error: '无权访问',
      errorCause: new ApiClientError('forbidden_teaching', 403),
      refresh: mockRefresh,
    };
    const permScreen = await render(<TeachingScreen />);
    expect(permScreen.getByText('当前账号无法访问这部分内容')).toBeTruthy();
    expect(permScreen.queryByText('查看会员')).toBeNull();
    expect(permScreen.queryByText('重试')).toBeNull();
    await permScreen.unmount();

    mockDashboardState = {
      dashboard: null,
      loading: false,
      error: '限流',
      errorCause: new ApiClientError('rate_limited', 429, undefined, 10),
      refresh: mockRefresh,
    };
    const rateScreen = await render(<TeachingScreen />);
    expect(rateScreen.getByText('请求过于频繁，请稍后重试')).toBeTruthy();
    await fireEvent.press(rateScreen.getByText('重试'));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('classifies TeachingStudentSpace catalog failures accurately and handles empty banks', async () => {
    const dashboard: TeachingDashboard = {
      profile: { userId: 'teacher-1', role: 'teacher', name: '李老师', status: 'approved', inviteCode: '' },
      relations: [{ studentId: 'student-1', teacherId: 'teacher-1', name: '王同学', sharedAt: '2026-12-01T00:00:00.000Z' }],
      items: [],
    };

    mockRequest.mockRejectedValueOnce(new ApiClientError('invalid_session', 401));
    const authSpace = await render(<TeachingStudentSpace dashboard={dashboard} studentId="student-1" onBack={jest.fn()} onRefresh={jest.fn()} />);
    await waitFor(() => expect(authSpace.getByText('请重新登录后继续')).toBeTruthy());
    await fireEvent.press(authSpace.getByText('重新登录'));
    expect(mockLogin).toHaveBeenCalledWith('/teaching?view=space&studentId=student-1');
    await authSpace.unmount();

    mockRequest.mockRejectedValueOnce(new ApiClientError('content_access_revoked', 403));
    const permSpace = await render(<TeachingStudentSpace dashboard={dashboard} studentId="student-1" onBack={jest.fn()} onRefresh={jest.fn()} />);
    await waitFor(() => expect(permSpace.getByText('当前账号无法访问这部分内容')).toBeTruthy());
    expect(permSpace.queryByText('查看会员')).toBeNull();
    expect(permSpace.queryByText('重试')).toBeNull();
    await permSpace.unmount();

    mockRequest.mockRejectedValueOnce(new ApiClientError('shared_resource_not_found', 404));
    const notFoundSpace = await render(<TeachingStudentSpace dashboard={dashboard} studentId="student-1" onBack={jest.fn()} onRefresh={jest.fn()} />);
    await waitFor(() => expect(notFoundSpace.getByText('内容不可用')).toBeTruthy());
    expect(notFoundSpace.queryByText('重试')).toBeNull();
    await notFoundSpace.unmount();

    mockRequest.mockRejectedValueOnce(new ApiClientError('internal_error', 503));
    const svcSpace = await render(<TeachingStudentSpace dashboard={dashboard} studentId="student-1" onBack={jest.fn()} onRefresh={jest.fn()} />);
    await waitFor(() => expect(svcSpace.getByText('服务暂时繁忙')).toBeTruthy());
    expect(svcSpace.getByText('重试')).toBeTruthy();
    await svcSpace.unmount();

    mockRequest.mockRejectedValueOnce(new TypeError('Network request failed'));
    const netSpace = await render(<TeachingStudentSpace dashboard={dashboard} studentId="student-1" onBack={jest.fn()} onRefresh={jest.fn()} />);
    await waitFor(() => expect(netSpace.getByText('暂时无法连接网络')).toBeTruthy());
    await netSpace.unmount();

    mockRequest.mockResolvedValueOnce({ syncedAt: '2026-12-01T00:00:00.000Z', banks: [] });
    const emptySpace = await render(<TeachingStudentSpace dashboard={dashboard} studentId="student-1" onBack={jest.fn()} onRefresh={jest.fn()} />);
    await waitFor(() => expect(emptySpace.getByText('王同学的学习空间')).toBeTruthy());
  });

  it('classifies CommunityCard errors and renders empty [] community cleanly', async () => {
    const item = {
      id: 'opi:card-1',
      dataset: { id: 'opi' },
      card: { id: 'card-1', audioText: 'Question', choices: [] },
    } as unknown as QuestionBankStudyItem;

    mockRequest.mockRejectedValueOnce(new ApiClientError('unauthorized', 401));
    const authCard = await render(<CommunityCard item={item} />);
    await waitFor(() => expect(authCard.getByText('重新登录')).toBeTruthy(), { timeout: 2000 });
    await fireEvent.press(authCard.getByText('重新登录'));
    expect(mockLogin).toHaveBeenCalledWith('/question-bank/opi');
    await authCard.unmount();

    mockRequest.mockRejectedValueOnce(new ApiClientError('forbidden_community', 403));
    const permCard = await render(<CommunityCard item={item} />);
    await waitFor(() => expect(permCard.getByText(/当前账号无法访问这部分内容/)).toBeTruthy(), { timeout: 2000 });
    expect(permCard.queryByText('查看会员')).toBeNull();
    expect(permCard.queryByText('重新加载')).toBeNull();
    await permCard.unmount();

    mockRequest.mockResolvedValueOnce({ tags: [], highlights: [], notes: [] });
    const emptyCard = await render(<CommunityCard item={item} />);
    await waitFor(() => expect(emptyCard.getByText('暂无共学标签')).toBeTruthy(), { timeout: 2000 });
    const calls = mockRequest.mock.calls.length;
    await fireEvent.press(emptyCard.getByLabelText('左翻共学卡片'));
    expect(emptyCard.getByText('暂无共学笔记')).toBeTruthy();
    await fireEvent.press(emptyCard.getByLabelText('切换到共学 · 高亮'));
    expect(emptyCard.getByText('暂无共学高亮')).toBeTruthy();
    expect(mockRequest.mock.calls).toHaveLength(calls);
    await emptyCard.unmount();
  });

  it('preserves caller route for MediaAttachment 401 login (e.g. AI history reports) instead of hardcoding /teaching', async () => {
    mockPathname = '/voice-study/report';
    mockSearchParams = { sessionId: 'session-42' };
    mockRequest.mockRejectedValueOnce(new ApiClientError('invalid_session', 401));

    const attachment = await render(<MediaAttachment id="media-1" compact />);
    await waitFor(() => expect(attachment.getByText('重新登录')).toBeTruthy());
    await fireEvent.press(attachment.getByText('重新登录'));
    expect(mockLogin).toHaveBeenCalledWith('/voice-study/report?sessionId=session-42');
    await attachment.unmount();

    mockLogin.mockClear();
    mockRequest.mockRejectedValueOnce(new ApiClientError('invalid_session', 401));
    const customAttachment = await render(<MediaAttachment id="media-2" loginDestination="/teaching?view=questions" />);
    await waitFor(() => expect(customAttachment.getByText('重新登录')).toBeTruthy());
    await fireEvent.press(customAttachment.getByText('重新登录'));
    expect(mockLogin).toHaveBeenCalledWith('/teaching?view=questions');
  });
});
