import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { EmergencyPhraseScreen } from '../EmergencyPhraseScreen';
import { readPhrasePosition, readTrainingProgress, savePhrasePosition } from '../progress';
const mockPush = jest.fn();
jest.mock('@/features/learning-collaboration/training-sync', () => ({ syncTrainingProgress: jest.fn(async () => ({})) }));
jest.mock('../sessions', () => ({ ...jest.requireActual('../sessions'), readSessions: jest.fn(async () => ({})), saveSession: jest.fn(async () => undefined) }));
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ account: { accountId: 'A' } }) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({}), useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]), useRouter: () => ({ push: mockPush, dismissTo: jest.fn() }) }));
jest.mock('../audio-assets', () => ({ trainingAudioAssets: {} }));
jest.mock('../emergency-audio-assets', () => ({ emergencyAudioAssets: {} }));
jest.mock('expo-asset', () => ({ Asset: { fromModule: () => ({ downloadAsync: async () => ({ uri: 'file:///phrase.m4a' }) }) } }));
jest.mock('../progress', () => ({
  readTrainingProgress: jest.fn(async () => ({})),
  readPhrasePosition: jest.fn(async () => ({ id: 'phrases-55', revealed: true, expanded: true, listening: false })),
  savePhrasePosition: jest.fn(async () => undefined),
  saveTrainingMark: jest.fn(async () => ({ 'phrases-55': { understood: true, updatedAt: '2026-12-06T00:00:00Z' } })),
}));
jest.mock('@/features/question-bank/components/StudyAudioPlayer', () => ({ StudyAudioPlayer: () => null }));

it('restores the exact phrase, saves its context before opening a real question, and keeps assessment independent', async () => {
  const screen = await render(<EmergencyPhraseScreen />);
  await waitFor(() => expect(screen.getByText('electrical arcing')).toBeTruthy());
  expect(screen.getByText('电弧')).toBeTruthy();
  await fireEvent.press(screen.getAllByText('学习该句 ↗')[0]);
  expect(savePhrasePosition).toHaveBeenCalledWith('A', { id: 'phrases-55', revealed: true, expanded: true, listening: false });
  expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({ params: expect.objectContaining({ bankId: 'sentences900', returnTo: 'training', cardId: expect.stringMatching(/^sentence900-main-/) }) }));
  expect(screen.getByText('这个词组掌握得怎么样？')).toBeTruthy();
});

it('restores pre-correction progress and shows the corrected phrase when opening its original sentence', async () => {
  jest.mocked(readPhrasePosition).mockResolvedValueOnce({ id: 'phrases-104', revealed: true, expanded: true, listening: false });
  jest.mocked(readTrainingProgress).mockResolvedValueOnce({ 'phrases-104': { understood: true, updatedAt: '2026-12-06T00:00:00Z' } });
  const screen = await render(<EmergencyPhraseScreen />);
  await waitFor(() => expect(screen.getByText('minimum safe altitude')).toBeTruthy());
  expect(screen.queryByText('minimum safe altitude (MEA)')).toBeNull();
  expect(screen.getByText('已标记：认识')).toBeTruthy();
  expect(screen.getByText('105/225')).toBeTruthy();
  await fireEvent.press(screen.getAllByText('学习该句 ↗')[0]);
  expect(savePhrasePosition).toHaveBeenLastCalledWith('A', { id: 'phrases-104', revealed: true, expanded: true, listening: false });
  expect(mockPush).toHaveBeenLastCalledWith(expect.objectContaining({ params: expect.objectContaining({ cardId: 'sentence900-main-467', returnTo: 'training' }) }));
});

jest.mock('@react-navigation/native', () => ({ ...jest.requireActual('@react-navigation/native'), usePreventRemove: jest.fn() }));
