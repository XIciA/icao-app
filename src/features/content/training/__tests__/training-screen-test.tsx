import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { TrainingScreen } from '../TrainingScreen';
import { saveTrainingMark } from '../progress';

let mockAccount = { accountId: 'A' };
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ account: mockAccount }) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true }) }));
jest.mock('../audio-assets', () => ({ trainingAudioAssets: { 'frequency-0': 1 } }));
jest.mock('expo-asset', () => ({ Asset: { fromModule: () => ({ downloadAsync: async () => ({ uri: 'file:///frequency-0.m4a' }) }) } }));
jest.mock('../progress', () => ({ readTrainingProgress: jest.fn(async () => ({})), saveTrainingMark: jest.fn(async () => ({ 'frequency-0': { understood: true, updatedAt: '2026-12-01T00:00:00Z' } })) }));
jest.mock('@/features/question-bank/components/StudyAudioPlayer', () => ({ StudyAudioPlayer: ({ uri }: { uri?: string }) => {
  const { Text } = jest.requireActual('react-native'); return <Text>{uri ?? 'loading'}</Text>;
} }));

it('plays the supplied asset, reveals only after saving the self-assessment, and resets when the account changes', async () => {
  const screen = await render(<TrainingScreen />);
  await waitFor(() => expect(screen.getByLabelText('打开频率专项')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('打开频率专项'));
  await waitFor(() => expect(screen.getByText('file:///frequency-0.m4a')).toBeTruthy());
  expect(screen.queryByText('118.100')).toBeNull();
  await fireEvent.press(screen.getByText('听清了'));
  await waitFor(() => expect(screen.getByText('118.100')).toBeTruthy());
  expect(saveTrainingMark).toHaveBeenCalledWith('A', 'frequency-0', true);
  mockAccount = { accountId: 'B' };
  await screen.rerender(<TrainingScreen />);
  expect(screen.queryByText('118.100')).toBeNull();
  await waitFor(() => expect(screen.getByLabelText('打开频率专项')).toBeTruthy());
});
