import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { EmergencyPhraseScreen } from '../EmergencyPhraseScreen';
import { savePhrasePosition } from '../progress';
const mockPush = jest.fn();
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ account: { accountId: 'A' } }) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn(), useRouter: () => ({ push: mockPush, dismissTo: jest.fn() }) }));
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
