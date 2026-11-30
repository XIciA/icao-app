import type { TeachingDashboard, TeachingItem } from '@icao/contracts/learning-collaboration';
import { Alert } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { TeachingHomework, homeworkCompleted } from '../TeachingHomework';
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true }) }));
let mockId = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `id-${++mockId}` }));
jest.mock('../AudioMessageComposer', () => ({ AudioMessageComposer: ({ label, onSubmit }: { label: string; onSubmit: (text: string, ids: string[]) => Promise<void> }) => {
  const { Button } = jest.requireActual('react-native'); return <Button title={label} onPress={() => void onSubmit('new answer', ['audio']).catch(() => undefined)} />;
} }), { virtual: true });
jest.mock('../MediaAttachment', () => ({ MediaAttachment: ({ id }: { id: string }) => { const { Text } = jest.requireActual('react-native'); return <Text>{id}</Text>; } }), { virtual: true });
const work: TeachingItem = { id: 'work', kind: 'homework', studentId: 'student', teacherId: 'teacher', title: '练习作业', status: 'pending', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', data: { tasks: [{ id: 'one', text: '复述第一段', submissions: [{ id: 'old', by: 'student', role: 'student', text: 'previous answer', mediaIds: ['old-audio'], createdAt: '2026-12-01T00:00:00Z' }] }, { id: 'two', text: '练习第二段', submissions: [] }] } };
const dashboard: TeachingDashboard = { profile: { userId: 'student', role: 'student', status: 'approved', name: '学生', inviteCode: 'CODE' }, relations: [{ studentId: 'student', teacherId: 'teacher', name: '老师', sharedAt: null }], items: [work] };
it('keeps all prior submissions visible and retries an unchanged failed submission with the same ID', async () => {
  const onSubmitTask = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  const screen = await render(<TeachingHomework dashboard={dashboard} onBack={jest.fn()} onCreate={jest.fn()} onSubmitTask={onSubmitTask} onFeedback={jest.fn()} onStudentSpace={jest.fn()} onSync={jest.fn()} initialItemId="work" />);
  expect(screen.getByText('previous answer')).toBeTruthy(); expect(screen.getByText('old-audio')).toBeTruthy();
  await fireEvent.press(screen.getByText('再次提交本条作业'));
  await waitFor(() => expect(onSubmitTask).toHaveBeenCalledTimes(1));
  await fireEvent.press(screen.getByText('再次提交本条作业'));
  await waitFor(() => expect(onSubmitTask).toHaveBeenCalledTimes(2));
  expect(onSubmitTask.mock.calls[0]).toEqual(onSubmitTask.mock.calls[1]);
  expect(onSubmitTask.mock.calls[0]).toEqual(['work', 'one', { id: expect.any(String), text: 'new answer', mediaIds: ['audio'] }]);
  expect(screen.queryByText('发布反馈')).toBeNull();
  expect(work.data.tasks![0].submissions).toHaveLength(1);
});
it('only marks an assignment complete after every task has a submission', () => {
  expect(homeworkCompleted(work)).toBe(false);
  expect(homeworkCompleted({ ...work, data: { tasks: [] } })).toBe(false);
  expect(homeworkCompleted({ ...work, data: { tasks: work.data.tasks!.slice(0, 1) } })).toBe(true);
});

it('asks before first sharing from homework and never submits homework as a side effect', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const onSync = jest.fn().mockResolvedValue(undefined); const onSubmitTask = jest.fn();
  const screen = await render(<TeachingHomework dashboard={dashboard} onBack={jest.fn()} onCreate={jest.fn()} onSubmitTask={onSubmitTask} onFeedback={jest.fn()} onStudentSpace={jest.fn()} onSync={onSync} initialItemId="work" />);
  await fireEvent.press(screen.getByText('同步学习状态给老师'));
  expect(onSync).not.toHaveBeenCalled();
  expect(alert).toHaveBeenCalledWith('开启学习共享？', expect.stringContaining('同步不会代替提交作业'), expect.any(Array));
  await act(async () => { alert.mock.calls.at(-1)![2]![1].onPress!(); });
  await waitFor(() => expect(onSync).toHaveBeenCalledWith('teacher'));
  expect(onSubmitTask).not.toHaveBeenCalled(); alert.mockRestore();
});
it('retains the assignment identity when opening the student learning space', async () => {
  const onStudentSpace = jest.fn();
  const screen = await render(<TeachingHomework dashboard={{ ...dashboard, profile: { ...dashboard.profile!, role: 'teacher', userId: 'teacher' } }} onBack={jest.fn()} onCreate={jest.fn()} onSubmitTask={jest.fn()} onFeedback={jest.fn()} onStudentSpace={onStudentSpace} onSync={jest.fn()} initialItemId="work" />);
  await fireEvent.press(screen.getByText('查看该学生学习空间'));
  expect(onStudentSpace).toHaveBeenCalledWith('student', 'work');
});
it('opens a new assignment form even after a previous assignment was viewed', async () => {
  const screen = await render(<TeachingHomework dashboard={{ ...dashboard, profile: { ...dashboard.profile!, role: 'teacher', userId: 'teacher' } }} onBack={jest.fn()} onCreate={jest.fn()} onSubmitTask={jest.fn()} onFeedback={jest.fn()} onStudentSpace={jest.fn()} onSync={jest.fn()} initialItemId="work" initialMode="create" />);
  expect(screen.getByLabelText('作业标题')).toBeTruthy();
  expect(screen.queryByText('previous answer')).toBeNull();
});
