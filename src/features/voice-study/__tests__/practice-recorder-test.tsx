import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { PracticeRecorder } from '../practice/PracticeRecorder';

const mockRecognize = jest.fn();
const mockLookup = jest.fn();
let mockRecord: (value: RecordingAsset) => Promise<void>;
let mockOperation = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => 'id-' + ++mockOperation }));
jest.mock('@/features/learning-collaboration/client', () => ({ captureCollaborationOwner: () => () => undefined }));
jest.mock('@/features/learning-collaboration/TeachingRecordingControl', () => ({
  TeachingRecordingControl: ({ onRecorded }: { onRecorded: typeof mockRecord }) => { mockRecord = onRecorded; return null; },
}));
jest.mock('@/features/question-bank/recording/recording-repository', () => ({
  recordingRepository: { cleanupSession: jest.fn() },
}));
jest.mock('@/features/question-bank/components/StudyAudioPlayer', () => ({ StudyAudioPlayer: () => null }));
jest.mock('@/features/ai/ai-client.native', () => ({
  hasAiConsent: async () => true, acceptAiConsent: jest.fn(),
  lookupAiOperation: (...args: unknown[]) => mockLookup(...args),
  transcribePracticeRecording: (...args: unknown[]) => mockRecognize(...args),
}));
const asset = { id: 'take', uri: 'file:///student.wav', durationMillis: 1300 } as RecordingAsset;
beforeEach(() => {
  mockLookup.mockReset();
  mockRecognize.mockReset().mockResolvedValue({ transcript: 'My answer.' });
});
async function ready(save: jest.Mock) {
  const screen = await render(<PracticeRecorder onSave={save} label="再次回答" />);
  await fireEvent.press(screen.getByText('同意并开启录音'));
  await waitFor(() => expect(screen.queryByText('同意并开启录音')).toBeNull());
  return screen;
}

it('retries a failed save without submitting an already recognized recording again', async () => {
  const save = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  const screen = await ready(save);
  await act(async () => { await mockRecord(asset).catch(() => undefined); });
  await fireEvent.press(screen.getByText('重试保存'));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(save).toHaveBeenLastCalledWith(asset, 'My answer.');
  expect(mockRecognize).toHaveBeenCalledTimes(1);
  expect(mockLookup).not.toHaveBeenCalled();
});
it('recovers a settled operation after a lost response without a second upload', async () => {
  const save = jest.fn().mockResolvedValue(undefined);
  mockRecognize.mockRejectedValueOnce(new Error('lost_response'));
  mockLookup.mockResolvedValueOnce({ state: 'completed', capability: 'transcription', result: { transcript: 'Recovered.' } });
  const screen = await ready(save);
  await act(async () => { await mockRecord(asset).catch(() => undefined); });
  await fireEvent.press(screen.getByText('重试保存'));
  await waitFor(() => expect(save).toHaveBeenCalledWith(asset, 'Recovered.'));
  expect(mockLookup.mock.calls[0][0]).toBe(mockRecognize.mock.calls[0][2]);
  expect(mockRecognize).toHaveBeenCalledTimes(1);
});
it.each(['released', 'pending', 'missing'])('changes the operation key only for a released reservation (%s)', async state => {
  const save = jest.fn().mockResolvedValue(undefined);
  mockRecognize.mockRejectedValueOnce(new Error('unknown'));
  mockLookup.mockResolvedValueOnce({ state });
  const screen = await ready(save);
  await act(async () => { await mockRecord(asset).catch(() => undefined); });
  await fireEvent.press(screen.getByText('重试保存'));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(mockRecognize.mock.calls[0][2] === mockRecognize.mock.calls[1][2]).toBe(state !== 'released');
});
