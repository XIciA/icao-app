import { fireEvent, render } from '@testing-library/react-native';
import { TeachingRecordingControl } from '../TeachingRecordingControl';
const mockController = { phase: 'idle', asset: undefined, durationMillis: 0, error: undefined as undefined | { code: string }, permissionDenied: false, pressIn: jest.fn(), pressOut: jest.fn(), retryPermission: jest.fn() };
jest.mock('@/features/question-bank/recording/use-speaking-recording-controller', () => ({ SpeakingRecordingControllerHost: ({ children }: { children: (controller: unknown) => unknown }) => children(mockController) }));
beforeEach(() => { jest.clearAllMocks(); Object.assign(mockController, { phase: 'idle', asset: undefined, durationMillis: 0, error: undefined, permissionDenied: false }); });
it('uses the shared controller to start and stop recording', async () => {
  const onInteractionChange = jest.fn();
  const props = { sessionId: 'teaching-session', onRecorded: jest.fn(), onClear: jest.fn(), onInteractionChange };
  const screen = await render(<TeachingRecordingControl {...props} />);
  await fireEvent.press(screen.getByText('录音'));
  expect(onInteractionChange).toHaveBeenCalledWith(true);
  expect(mockController.pressIn).toHaveBeenCalledTimes(1);
  Object.assign(mockController, { phase: 'recording', durationMillis: 3000 });
  await screen.rerender(<TeachingRecordingControl {...props} />);
  await fireEvent.press(screen.getByText('停止录音 · 3 秒'));
  expect(mockController.pressOut).toHaveBeenCalledTimes(1);
});
it('offers microphone retry without exam-specific next-question instructions', async () => {
  Object.assign(mockController, { error: { code: 'microphone_permission_denied' }, permissionDenied: true });
  const screen = await render(<TeachingRecordingControl sessionId="teaching-session" onRecorded={jest.fn()} onClear={jest.fn()} onInteractionChange={jest.fn()} />);
  expect(screen.getByText('请允许使用麦克风后重试。')).toBeTruthy();
  expect(screen.queryByText(/下一题/)).toBeNull();
  await fireEvent.press(screen.getByText('允许麦克风'));
  expect(mockController.retryPermission).toHaveBeenCalledTimes(1);
});
