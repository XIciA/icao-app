import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { InfoScreen } from '../InfoScreen.tsx';

jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({}) }));
jest.mock('@/features/feedback/FeedbackHistory.native', () => ({
  FeedbackHistory: () => {
    const { Text } = jest.requireActual('react-native');
    return <Text>mock-feedback-history</Text>;
  },
}));
jest.mock('@/features/app-updates/AppUpdatePrompt', () => ({ AppUpdatePrompt: () => null }));

const mockDismissTo = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockSubmit = jest.fn();
let mockParams: Record<string, string> = { slug: 'hub' };
let mockId = 0;

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ canGoBack: () => true, back: jest.fn(), push: mockPush, replace: mockReplace, dismissTo: mockDismissTo }),
}));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: jest.fn(),
  usePreventRemove: jest.fn(),
  useNavigation: () => ({ dispatch: jest.fn() }),
}));
jest.mock('@/features/feedback/feedback-client', () => ({
  createClientSubmissionId: () => `web-id-${++mockId}`,
  submitFeedback: (...args: unknown[]) => mockSubmit(...args),
}));

function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } }}>
      <InfoScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { slug: 'hub' };
  mockId = 0;
});

it.each(['hub', 'unknown-slug', 'help', 'guide'])('routes %s on Web InfoScreen.tsx to UserGuideScreen without legacy 1.x hub/FAQ', async (slug) => {
  mockParams = { slug };
  const view = await renderScreen();
  expect(view.getByText('使用指南')).toBeTruthy();
  expect(view.queryByText('信息与帮助')).toBeNull();
  expect(view.queryByText('帮助中心')).toBeNull();
});

it('renders 2.0 AboutPage without legacy promotional rows on Web InfoScreen.tsx', async () => {
  mockParams = { slug: 'about' };
  const view = await renderScreen();
  expect(view.getByText('关于听你五个')).toBeTruthy();
  expect(view.getByText('云启航科（成都）科技有限公司')).toBeTruthy();
  expect(view.queryByText('给我们评分')).toBeNull();
  expect(view.queryByText('分享给朋友')).toBeNull();
});

it.each([
  ['agreement', '用户协议', '用户服务协议'],
  ['privacy', '隐私政策', '隐私政策'],
  ['services', '第三方服务清单', '第三方服务清单'],
])('renders 2.0 LegalDocumentBody for %s on Web InfoScreen.tsx', async (slug, topTitle, docTitle) => {
  mockParams = { slug };
  const view = await renderScreen();
  expect(view.getAllByText(topTitle).length).toBeGreaterThan(0);
  expect(view.getAllByText(docTitle).length).toBeGreaterThan(0);
});

it('supports 3-tab feedback center, exam_report fields, and history routing on Web InfoScreen.tsx', async () => {
  mockParams = { slug: 'feedback' };
  const historyView = await renderScreen();
  expect(historyView.getByText('mock-feedback-history')).toBeTruthy();
  await historyView.unmount();

  mockParams = { slug: 'feedback', center: '1', compose: '1', source: 'exam_report' };
  mockSubmit.mockResolvedValueOnce({ ticketNumber: 'FB-WEB-01' });
  const view = await renderScreen();
  expect(view.getByText('反馈中心')).toBeTruthy();
  expect(view.getByText('考情反馈')).toBeTruthy();
  expect(view.getByText('意见反馈')).toBeTruthy();
  expect(view.getByText('题目纠错')).toBeTruthy();
  expect(view.getByLabelText('考试时间')).toBeTruthy();
  await fireEvent.changeText(view.getByLabelText('考点名称'), '成都考点');
  await fireEvent.changeText(view.getByPlaceholderText('请描述相关题型的考情。'), '本次 Web 考情反馈内容');
  await fireEvent.press(view.getByTestId('feedback-submit'));
  await waitFor(() => expect(mockSubmit).toHaveBeenCalledWith(expect.objectContaining({
    source: 'exam_report',
    examCenter: '成都考点',
    description: '本次 Web 考情反馈内容',
  })));
  expect(await view.findByText('FB-WEB-01')).toBeTruthy();
});
