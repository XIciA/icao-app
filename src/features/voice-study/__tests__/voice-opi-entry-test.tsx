import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { VoiceStudyPanel } from '../VoiceStudyPanel';
import { prepareVoiceSessionAudio, startVoiceSession } from '../voice-session';

const mockSnapshot = { status: 'idle', muted: false, mode: 'opi', message: '', transcript: '', recording: false };
jest.mock('../voice-session', () => ({
  subscribeVoiceSession: () => () => {}, voiceSnapshot: () => mockSnapshot,
  prepareVoiceSessionAudio: jest.fn(async () => undefined), startVoiceSession: jest.fn(async () => undefined), stopVoiceSession: jest.fn(async () => true), toggleVoiceMute: jest.fn(),
}));
jest.mock('@/features/ai/ai-client.native', () => ({ hasAiConsent: jest.fn(async () => true), acceptAiConsent: jest.fn(async () => undefined) }));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context/jest/mock').default, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
beforeEach(() => jest.clearAllMocks());

it('opens the requested OPI consent once and never starts a microphone before consent', async () => {
  const screen = await render(<VoiceStudyPanel mode="opi" consentRequestKey="category/topic" />);
  await waitFor(() => expect(screen.getByText('同意并开始')).toBeTruthy());
  expect(prepareVoiceSessionAudio).not.toHaveBeenCalled(); expect(startVoiceSession).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('暂不开启'));
  await screen.rerender(<VoiceStudyPanel compact mode="opi" consentRequestKey="category/topic" />);
  expect(screen.queryByText('同意并开始')).toBeNull();
  expect(startVoiceSession).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('开始通话'));
  await fireEvent.press(screen.getByText('同意并开始'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledWith('opi'));
  expect(startVoiceSession).toHaveBeenCalledTimes(1);
  await screen.rerender(<VoiceStudyPanel mode="opi" consentRequestKey="category/topic" />);
  expect(screen.queryByText('同意并开始')).toBeNull();
});

it('does not auto-open consent for ordinary entry or another mode', async () => {
  const screen = await render(<VoiceStudyPanel mode="opi" />);
  expect(screen.queryByText('同意并开始')).toBeNull();
  await screen.rerender(<VoiceStudyPanel mode="agent" consentRequestKey="category/topic" />);
  expect(screen.queryByText('同意并开始')).toBeNull(); expect(startVoiceSession).not.toHaveBeenCalled();
});
