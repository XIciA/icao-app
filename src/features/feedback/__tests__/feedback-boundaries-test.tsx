import { Alert } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { InfoScreen } from '../../info/InfoScreen.native';

jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({}) }));
jest.mock('@/features/feedback/FeedbackHistory.native', () => ({ FeedbackHistory: () => null }));
jest.mock('@/features/app-updates/AppUpdatePrompt', () => ({ AppUpdatePrompt: () => null }));
const mockDismissTo = jest.fn();
const mockSubmit = jest.fn();
const mockParams: Record<string, string> = { slug: 'feedback', source: 'profile', compose: '1' };
let mockId = 0;
jest.mock('expo-router', () => ({ useLocalSearchParams: () => mockParams, useRouter: () => ({ canGoBack: () => true, back: jest.fn(), replace: jest.fn(), dismissTo: mockDismissTo }) }));
jest.mock('@react-navigation/native', () => ({ useFocusEffect: jest.fn(), usePreventRemove: jest.fn(), useNavigation: () => ({ dispatch: jest.fn() }) }));
jest.mock('expo-image-picker', () => ({ requestMediaLibraryPermissionsAsync: jest.fn(), launchImageLibraryAsync: jest.fn() }));
jest.mock('@/features/feedback/feedback-client.native', () => ({ createClientSubmissionId: () => `id-${++mockId}`, submitFeedback: (...args: unknown[]) => mockSubmit(...args) }));
jest.mock('@/features/app-content/repository.native', () => ({ builtinAppContent: { help: [], legal: {} }, loadAppContent: jest.fn() }));
function screen() {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } }}><InfoScreen /></SafeAreaProvider>;
}


afterEach(() => jest.restoreAllMocks());
it('M04 validates trimmed feedback, minimum length and the 500-character boundary', async () => {
  const view = await render(screen());
  const submit = view.getByTestId('feedback-submit');
  const input = view.getByPlaceholderText('请详细描述你的建议或遇到的问题。');
  expect(input.props.maxLength).toBe(500);
  for (const value of ['', '      ', '  一二三四  ']) {
    await fireEvent.changeText(input, value);
    expect(submit).toBeDisabled();
    await fireEvent.press(submit);
    expect(mockSubmit).not.toHaveBeenCalled();
  }
  await fireEvent.changeText(input, '一二三四五');
  expect(submit).toBeEnabled();
  await fireEvent.changeText(input, '测'.repeat(500));
  expect(view.getByText('500 / 500')).toBeTruthy();
  expect(submit).toBeEnabled();
});
it('M04 limits attachments to three, accepts 5 MB exactly and removes a selected preview', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const asset = (n: number, extra = 0) => ({ uri: 'file:///demo-' + n + '.png', width: 10, height: 10,
    mimeType: 'image/png', fileSize: 5 * 1024 * 1024 + extra });
  jest.mocked(ImagePicker.requestMediaLibraryPermissionsAsync).mockResolvedValue({
    granted: true, status: 'granted', expires: 'never', canAskAgain: true,
  } as ImagePicker.MediaLibraryPermissionResponse);
  const pick = jest.mocked(ImagePicker.launchImageLibraryAsync)
    .mockResolvedValueOnce({ canceled: false, assets: [asset(1), asset(2, 1), asset(3)] })
    .mockResolvedValueOnce({ canceled: false, assets: [asset(4), asset(5)] });
  const view = await render(screen());
  await fireEvent.press(view.getByLabelText('添加反馈图片'));
  expect(await view.findByText('2 / 3 · 每张不超过 5 MB')).toBeTruthy();
  expect(alert).toHaveBeenCalledWith('部分图片未添加', expect.stringContaining('5 MB'));
  await fireEvent.press(view.getByLabelText('添加反馈图片'));
  expect(await view.findByText('3 / 3 · 每张不超过 5 MB')).toBeTruthy();
  expect(pick).toHaveBeenLastCalledWith(expect.objectContaining({ selectionLimit: 1 }));
  expect(view.queryByLabelText('添加反馈图片')).toBeNull();
  await fireEvent.press(view.getByLabelText('移除反馈图片 1'));
  expect(view.getByLabelText('反馈图片 1').props.source.uri).toBe(asset(3).uri);
  expect(view.getByLabelText('添加反馈图片')).toBeTruthy();
});
