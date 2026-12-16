import { fireEvent, render } from '@testing-library/react-native';
import { TrainingSharing } from '../TrainingSharing';
import { getTrainingSharing, setTrainingSharing } from '../training-sync';

jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('../training-sync', () => ({ getTrainingSharing: jest.fn(), setTrainingSharing: jest.fn() }));
const disabled = { enabled: false, teacherId: 'A', topics: [] };
const shared = { ...disabled, enabled: true, topics: [{ topicId: 'frequency', practiced: 9, weak: 2, weakIds: ['frequency-0', 'frequency-35'] }] };
beforeEach(() => jest.clearAllMocks());

it('T07 shares only after consent, supports revocation and requests fresh consent after a teacher change', async () => {
  jest.mocked(getTrainingSharing).mockResolvedValueOnce(disabled).mockResolvedValueOnce(shared)
    .mockResolvedValueOnce({ ...disabled, teacherId: 'B' });
  jest.mocked(setTrainingSharing).mockResolvedValueOnce(shared).mockResolvedValueOnce(disabled);
  const screen = await render(<TrainingSharing teacherId="A" name="教师甲" />);
  const share = await screen.findByText('同意并共享专项训练');
  expect(setTrainingSharing).not.toHaveBeenCalled();
  await fireEvent.press(share);
  expect(setTrainingSharing).toHaveBeenCalledWith('A', true);
  expect(screen.getByText('待巩固题号 1、36')).toBeTruthy();
  await fireEvent.press(screen.getByText('停止共享专项训练'));
  expect(setTrainingSharing).toHaveBeenCalledWith('A', false);
  expect(screen.queryByText('待巩固题号 1、36')).toBeNull();
  await screen.rerender(<TrainingSharing teacherId="B" name="教师乙" />);
  expect(await screen.findByText('暂时无法确认共享状态，请重新读取。')).toBeTruthy();
  await fireEvent.press(screen.getByText('重新读取'));
  expect(await screen.findByText('同意并共享专项训练')).toBeTruthy();
  expect(setTrainingSharing).toHaveBeenCalledTimes(2);
});
it('T07 teacher sees only the authorized summary and loses stale detail when another student denies access', async () => {
  jest.mocked(getTrainingSharing).mockResolvedValueOnce(shared).mockRejectedValueOnce(new Error('forbidden'));
  const screen = await render(<TrainingSharing studentId="student" />);
  expect(await screen.findByText('频率专项 · 已练 9 条 · 待巩固 2 条')).toBeTruthy();
  expect(screen.getByText('待巩固题号 1、36')).toBeTruthy();
  expect(screen.queryByText('停止共享专项训练')).toBeNull();
  await screen.rerender(<TrainingSharing studentId="other" />);
  expect(await screen.findByText('暂时无法确认共享状态，请重新读取。')).toBeTruthy();
  expect(screen.queryByText('待巩固题号 1、36')).toBeNull();
});
