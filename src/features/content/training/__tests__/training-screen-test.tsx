import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { readSessions } from '../sessions';
import { syncTrainingProgress } from '@/features/learning-collaboration/training-sync';
import { TrainingEntry, TrainingScreen } from '../TrainingScreen';
import { saveTrainingMark } from '../progress';

const mockBack = jest.fn();
let mockAccount = { accountId: 'A' };
jest.mock('@/features/learning-collaboration/training-sync', () => ({ syncTrainingProgress: jest.fn(async () => ({})) }));
jest.mock('../sessions', () => ({ ...jest.requireActual('../sessions'), readSessions: jest.fn(async () => ({})), saveSession: jest.fn(async () => undefined) }));
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ account: mockAccount }) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({}), useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]), useRouter: () => ({ back: mockBack, canGoBack: () => true }) }));
jest.mock('../emergency-audio-assets', () => ({ emergencyAudioAssets: {} }));
jest.mock('../audio-assets', () => ({ trainingAudioAssets: { 'frequency-0': 1 } }));
jest.mock('expo-asset', () => ({ Asset: { fromModule: () => ({ downloadAsync: async () => ({ uri: 'file:///frequency-0.m4a' }) }) } }));
jest.mock('../progress', () => ({ savePhrasePosition: jest.fn(async () => undefined), readPhrasePosition: jest.fn(async () => undefined), readTrainingProgress: jest.fn(async () => ({})), saveTrainingMark: jest.fn(async () => ({ 'frequency-0': { understood: true, updatedAt: '2026-12-01T00:00:00Z' } })) }));
jest.mock('@/features/question-bank/components/StudyAudioPlayer', () => ({ StudyAudioPlayer: ({ uri, onPlayed, autoPlayRequest, attemptInitialAutoPlay, playbackKey }: { uri?: string; autoPlayRequest?: number; attemptInitialAutoPlay?: boolean; playbackKey: string; onPlayed: () => void }) => {
  const { Text } = jest.requireActual('react-native'); return <Text accessibilityLabel={uri && attemptInitialAutoPlay && autoPlayRequest === 1 ? playbackKey : undefined} onPress={onPlayed}>{uri ?? 'loading'}</Text>;
} }));

it('plays the supplied asset, reveals only after saving the self-assessment, and resets when the account changes', async () => {
  const screen = await render(<TrainingScreen />);
  await waitFor(() => expect(screen.getByLabelText('打开频率专项')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('打开频率专项'));
  await waitFor(() => expect(screen.getByText('file:///frequency-0.m4a')).toBeTruthy());
  expect(screen.queryByText('118.100')).toBeNull();
  await fireEvent.press(screen.getByText('听清了'));
  expect(saveTrainingMark).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('file:///frequency-0.m4a'));
  await fireEvent.press(screen.getByText('听清了'));
  await waitFor(() => expect(screen.getByText('118.100')).toBeTruthy());
  expect(saveTrainingMark).toHaveBeenCalledWith('A', 'frequency-0', true);
  mockAccount = { accountId: 'B' };
  await screen.rerender(<TrainingScreen />);
  expect(screen.queryByText('118.100')).toBeNull();
  await waitFor(() => expect(screen.getByLabelText('打开频率专项')).toBeTruthy());
});

it('starts the assigned listening topic directly, changes levels, and keeps answers hidden until a self-rating', async () => {
  mockAccount = { accountId: 'B' };
  const screen = await render(<TrainingEntry topicId="runway" />);
  await waitFor(() => expect(screen.getByText('基础')).toBeTruthy());
  expect(screen.getByText('1/12')).toBeTruthy();
  expect(screen.queryByText('Runway 18 left')).toBeNull();
  await fireEvent.press(screen.getByText('挑战'));
  await waitFor(() => expect(screen.getByText('file:///frequency-0.m4a')).toBeTruthy());
  await fireEvent.press(screen.getByText('file:///frequency-0.m4a'));
  await fireEvent.press(screen.getByText('没听清'));
  await waitFor(() => expect(screen.getByText('Runway 08 left')).toBeTruthy());
  expect(saveTrainingMark).toHaveBeenCalledWith('B', 'runway-24', false);
  await fireEvent.press(screen.getByText('下一条'));
  await waitFor(() => expect(screen.getByText('2/12')).toBeTruthy());
  expect(screen.queryByText('Runway 08 left')).toBeNull();
  expect(screen.queryByText('Runway 08 center')).toBeNull();
});

it('completes a resumed round and returns to the assigning screen', async () => {
  jest.mocked(readSessions).mockResolvedValueOnce({
    frequency: { index: 0, ids: ['frequency-0'], mode: '待巩固', answered: {} },
  });
  const screen = await render(<TrainingEntry topicId="frequency" />);
  await waitFor(() => expect(screen.getByText('1/1')).toBeTruthy());
  await fireEvent.press(screen.getByText('file:///frequency-0.m4a'));
  await fireEvent.press(screen.getByText('听清了'));
  await fireEvent.press(screen.getByText('完成练习'));
  await waitFor(() => expect(screen.getByText('本轮练习结束')).toBeTruthy());
  expect(screen.getByText('本轮自评 1 条 · 已掌握 1 条 · 待巩固 0 条')).toBeTruthy();
  await fireEvent.press(screen.getByText('返回专项训练'));
  expect(mockBack).toHaveBeenCalled();
});

it('allows offline practice and retry after sync failure', async () => {
  jest.mocked(syncTrainingProgress).mockRejectedValueOnce(new Error('network'));
  const screen = await render(<TrainingEntry topicId="procedure" />);
  const offline = await screen.findByText('当前显示本机记录，点击重试同步');
  expect(screen.getByText('演示程序代码，仅用于字母与数字听辨。')).toBeTruthy();
  await fireEvent.press(offline);
  await waitFor(() => expect(screen.queryByText('当前显示本机记录，点击重试同步')).toBeNull());
});

it('has distinct recall, listening and recognition modes without leaking the answer or linked sentences', async () => {
  const screen = await render(<TrainingEntry topicId="phrases" />);
  await waitFor(() => expect(screen.getByText('空调系统')).toBeTruthy());
  expect(screen.queryByText('air conditioning system')).toBeNull();
  expect(screen.queryByText('学习该句 ↗')).toBeNull();
  await fireEvent.press(screen.getByText('听音辨义'));
  expect(screen.queryByText('空调系统')).toBeNull();
  expect(screen.queryByText('air conditioning system')).toBeNull();
  await fireEvent.press(screen.getByText('看词记忆'));
  expect(screen.queryByText('空调系统')).toBeNull();
  expect(screen.getByText('air conditioning system')).toBeTruthy();
  await fireEvent.press(screen.getByText('查看答案'));
  expect(screen.getByText('空调系统')).toBeTruthy();
  await fireEvent.press(screen.getByText('词组目录'));
  expect(screen.getByText('225 个词组 · 8 个主题')).toBeTruthy();
  await fireEvent.press(screen.getByText('空调、客舱增压与烟雾火情'));
  await fireEvent.press(screen.getByText('练习所选主题'));
  expect(screen.queryByText('1/225')).toBeNull();
  expect(screen.getByText('空调、客舱增压与烟雾火情')).toBeTruthy();
});

it.each(['中译英', '听音辨义', '看词记忆'])('requests audio on entry and every new phrase in %s', async mode => {
  const screen = await render(<TrainingEntry topicId="phrases" />);
  await fireEvent.press(await screen.findByText(mode));
  await fireEvent.press(await screen.findByLabelText('training:phrases-0'));
  await fireEvent.press(screen.getByText('会了'));
  await fireEvent.press(await screen.findByText('下一条'));
  expect(await screen.findByLabelText('training:phrases-1')).toBeTruthy();
  expect(screen.queryByLabelText('training:phrases-0')).toBeNull();
  await fireEvent.press(screen.getByText('词组目录'));
  expect(screen.queryByLabelText('training:phrases-1')).toBeNull();
  await fireEvent.press(screen.getByText('空调系统'));
  expect(await screen.findByLabelText('training:phrases-0')).toBeTruthy();
});

it.each(['frequency', 'runway', 'distance', 'procedure'])('advances through all 12 items for %s, re-rates and opens only weak items', async topicId => {
  const marks: Record<string, { understood: boolean; updatedAt: string }> = {};
  jest.mocked(saveTrainingMark).mockImplementation(async (_owner, itemId, understood) => {
    marks[itemId] = { understood, updatedAt: '2026-12-16T00:00:00Z' };
    return { ...marks };
  });
  const screen = await render(<TrainingEntry topicId={topicId} />);
  for (let index = 0; index < 12; index++) {
    expect(await screen.findByText(`${index + 1}/12`)).toBeTruthy();
    await fireEvent.press(await screen.findByLabelText(`training:${topicId}-${index}`));
    await fireEvent.press(screen.getByText('听清了'));
    if (index === 0) {
      await fireEvent.press(screen.getByText('重新选择'));
      await fireEvent.press(screen.getByText('没听清'));
    }
    await fireEvent.press(screen.getByText(index === 11 ? '完成练习' : '下一条'));
  }
  expect(screen.getByText('本轮自评 12 条 · 已掌握 11 条 · 待巩固 1 条')).toBeTruthy();
  expect(Object.keys(marks)).toEqual(Array.from({ length: 12 }, (_, i) => `${topicId}-${i}`));
  await fireEvent.press(screen.getByText('复习本专项待巩固（1）'));
  expect(screen.getByText('1/1')).toBeTruthy();
  await fireEvent.press(await screen.findByText('file:///frequency-0.m4a'));
  await fireEvent.press(screen.getByText('听清了'));
  expect(marks[`${topicId}-0`].understood).toBe(true);
});

jest.mock('@react-navigation/native', () => ({ ...jest.requireActual('@react-navigation/native'), usePreventRemove: jest.fn() }));
