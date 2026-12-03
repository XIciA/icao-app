import { act, fireEvent, render } from '@testing-library/react-native';
import { SpeakingPracticePanel } from '../components/SpeakingPracticePanel.native';
import type { RecordingAsset } from '../recording/types';

const mockHost = jest.fn();
const mockPlay = jest.fn(async () => true);
jest.mock('../recording/use-speaking-recording-controller', () => ({ SpeakingRecordingControllerHost: (props: unknown) => { mockHost(props); return null; } }));
jest.mock('../recording/use-recording-playback', () => ({ useRecordingPlayback: () => ({ status: { playing: false, isLoaded: true, duration: 3, currentTime: 0, playbackState: 'ready' }, pause: jest.fn(), play: mockPlay, retry: jest.fn() }) }));
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/features/usage-guide/GuideBindings', () => ({ GuideAnchor: () => null, useGuide: () => undefined, useGuideAvailability: jest.fn() }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

it('keeps the original recording controls while disabling the microphone and allowing shared playback', async () => {
  const recording: RecordingAsset = { id: 'shared', cardId: 'q', sessionId: 'shared-session', byteSize: 0, createdAt: '', durationMillis: 3000, format: 'wav', mimeType: 'audio/wav', storageKind: 'web-blob', uri: 'https://media.test/shared.wav' };
  const save = jest.fn();
  const screen = await render(<SpeakingPracticePanel readOnly cardId="q" mode="speaking" sessionId="shared-session" recording={recording} onClear={save} onRecorded={save} variant="integrated" />);
  const microphone = screen.getByTestId('integrated-record-button');
  expect(microphone.props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(microphone);
  await act(async () => { fireEvent.press(screen.getByLabelText('回放我的录音')); });
  expect(mockPlay).toHaveBeenCalledTimes(1);
  expect(mockHost).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});
