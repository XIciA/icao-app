jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
import { teachingHomeworkStatus } from '@icao/contracts/learning-collaboration';
import type { TeachingDashboard, TeachingItem } from '@icao/contracts/learning-collaboration';
import { Alert } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { TeachingHomework, homeworkCompleted } from '../TeachingHomework';
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('../client', () => ({ collaborationRequest: jest.fn() }));
jest.mock('@/features/auth/use-login-entry', () => ({ useLoginEntry: () => jest.fn() }));
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true }) }));
let mockId = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `id-${++mockId}` }));
jest.mock('../AudioMessageComposer', () => ({ AudioMessageComposer: ({ label, onSubmit }: { label: string; onSubmit: (text: string, ids: string[]) => Promise<void> }) => {
  const { Button } = jest.requireActual('react-native'); return <Button title={label} onPress={() => void onSubmit('new answer', ['audio']).catch(() => undefined)} />;
} }));
jest.mock('../MediaAttachment', () => ({ MediaAttachment: ({ id }: { id: string }) => { const { Text } = jest.requireActual('react-native'); return <Text>{id}</Text>; } }));
const work: TeachingItem = { id: 'work', kind: 'homework', studentId: 'student', teacherId: 'teacher', title: '练习作业', status: 'pending', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', data: { tasks: [{ id: 'one', text: '复述第一段', submissions: [{ id: 'old', by: 'student', role: 'student', text: 'previous answer', mediaIds: ['old-audio'], createdAt: '2026-12-01T00:00:00Z' }] }, { id: 'two', text: '练习第二段', submissions: [] }] } };
const dashboard: TeachingDashboard = { profile: { userId: 'student', role: 'student', status: 'approved', name: '学生', inviteCode: 'CODE' }, relations: [{ studentId: 'student', teacherId: 'teacher', name: '老师', sharedAt: null }], items: [work] };
it('keeps the latest submission visible and retries an unchanged failed submission with the same ID', async () => {
  const onSubmitTask = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  const screen = await render(<TeachingHomework dashboard={dashboard} onBack={jest.fn()} onCreate={jest.fn()} onSubmitTask={onSubmitTask} onFeedback={jest.fn()} onStudentSpace={jest.fn()} onSync={jest.fn()} initialItemId="work" />);
  expect(screen.getByText('previous answer')).toBeTruthy(); expect(screen.getByText('old-audio')).toBeTruthy();
  await fireEvent.press(screen.getByText('补交作业'));
  await fireEvent.press(screen.getByText('提交'));
  await waitFor(() => expect(onSubmitTask).toHaveBeenCalledTimes(1));
  await fireEvent.press(screen.getByText('提交'));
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
  await fireEvent.press(screen.getByText('同步学习'));
  expect(onSync).not.toHaveBeenCalled();
  expect(alert).toHaveBeenCalledWith('共享学习记录？', expect.stringContaining('同步不会代替提交作业'), expect.any(Array));
  await act(async () => { alert.mock.calls.at(-1)![2]![1].onPress!(); });
  await waitFor(() => expect(onSync).toHaveBeenCalledWith('teacher'));
  expect(onSubmitTask).not.toHaveBeenCalled(); alert.mockRestore();
});
it('retains the assignment identity when opening the student learning space', async () => {
  const onStudentSpace = jest.fn();
  const screen = await render(<TeachingHomework dashboard={{ ...dashboard, profile: { ...dashboard.profile!, role: 'teacher', userId: 'teacher' } }} onBack={jest.fn()} onCreate={jest.fn()} onSubmitTask={jest.fn()} onFeedback={jest.fn()} onStudentSpace={onStudentSpace} onSync={jest.fn()} initialItemId="work" />);
  await fireEvent.press(screen.getByText('学习空间'));
  expect(onStudentSpace).toHaveBeenCalledWith('student', 'work');
});
it('opens a new assignment form even after a previous assignment was viewed', async () => {
  const screen = await render(<TeachingHomework dashboard={{ ...dashboard, profile: { ...dashboard.profile!, role: 'teacher', userId: 'teacher' } }} onBack={jest.fn()} onCreate={jest.fn()} onSubmitTask={jest.fn()} onFeedback={jest.fn()} onStudentSpace={jest.fn()} onSync={jest.fn()} initialItemId="work" initialMode="create" />);
  expect(screen.getByLabelText('作业标题')).toBeTruthy();
  expect(screen.queryByText('previous answer')).toBeNull();
});
it('folds earlier submissions and revision attachments until explicitly opened', async () => {
  const previous = work.data.tasks![0].submissions[0];
  const revised: TeachingItem = { ...work, data: { tasks: [{ ...work.data.tasks![0], submissions: [previous, { ...previous, id: 'latest', text: 'latest answer', mediaIds: ['latest-audio'] }] }], history: [{ at: work.createdAt, by: 'teacher', data: { title: 'old title', tasks: [{ ...work.data.tasks![0], submissions: [{ ...previous, mediaIds: ['historical-file'] }] }] } }] } };
  const screen = await render(<TeachingHomework dashboard={{ ...dashboard, items: [revised] }} onBack={jest.fn()} onCreate={jest.fn()} onSubmitTask={jest.fn()} onFeedback={jest.fn()} onStudentSpace={jest.fn()} onSync={jest.fn()} initialItemId="work" />);
  expect(screen.getByText('latest answer')).toBeTruthy();
  expect(screen.queryByText('previous answer')).toBeNull();
  expect(screen.queryByText('historical-file')).toBeNull();
  expect(screen.queryByText('提交')).toBeNull();
  await fireEvent.press(screen.getByLabelText('此前提交（1）'));
  expect(screen.getByText('previous answer')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('修改记录（1）'));
  expect(screen.queryByText('historical-file')).toBeNull();
  await fireEvent.press(screen.getByLabelText(/修订 1 ·/));
  expect(screen.getByText('historical-file')).toBeTruthy();
});
it('publishes independently selected students with one stable request ID on retry', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const onCreate = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  const teacherDashboard: TeachingDashboard = { ...dashboard, profile: { ...dashboard.profile!, role: 'teacher', userId: 'teacher' }, relations: [{ studentId: 'student', teacherId: 'teacher', name: '李同学', sharedAt: null }, { studentId: 'student2', teacherId: 'teacher', name: '王同学', sharedAt: null }] };
  const screen = await render(<TeachingHomework dashboard={teacherDashboard} onBack={jest.fn()} onCreate={onCreate} onSubmitTask={jest.fn()} onFeedback={jest.fn()} onStudentSpace={jest.fn()} onSync={jest.fn()} initialMode="create" />);
  await fireEvent.press(screen.getByText('王同学'));
  await fireEvent.changeText(screen.getByLabelText('作业标题'), '课后练习');
  await fireEvent.changeText(screen.getByLabelText('任务 1'), '复习进近通话');
  await fireEvent.press(screen.getByText('发布作业'));
  await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
  await fireEvent.press(screen.getByText('发布作业'));
  await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(2));
  expect(onCreate.mock.calls[0]).toEqual(onCreate.mock.calls[1]);
  expect(onCreate.mock.calls[0][0]).toEqual({ id: expect.any(String), studentIds: ['student', 'student2'], title: '课后练习', tasks: ['复习进近通话'] });
  alert.mockRestore();
});
it('opens teacher feedback only on demand and keeps write actions out of student view', async () => {
  const screen = await render(<TeachingHomework dashboard={{ ...dashboard, profile: { ...dashboard.profile!, role: 'teacher', userId: 'teacher' } }} onBack={jest.fn()} onCreate={jest.fn()} onSubmitTask={jest.fn()} onFeedback={jest.fn()} onStudentSpace={jest.fn()} onSync={jest.fn()} initialItemId="work" />);
  expect(screen.queryByText('发布评语')).toBeNull();
  expect(screen.queryByText('补交作业')).toBeNull();
  await fireEvent.press(screen.getByText('写评语'));
  expect(screen.getByText('发布评语')).toBeTruthy();
});

it('tracks reviews after all tasks, and reopens on resubmission, edited work or changed requirements', () => {
  const submitted: TeachingItem = { ...work, data: { tasks: work.data.tasks!.slice(0, 1) } };
  expect(teachingHomeworkStatus(work)).toBe('pending');
  expect(teachingHomeworkStatus(submitted)).toBe('submitted');
  const reviewed: TeachingItem = { ...submitted, data: { ...submitted.data, messages: [{ id: 'review', by: 'teacher', role: 'teacher', text: '已阅', mediaIds: [], createdAt: '2026-12-02T00:00:00Z' }] } };
  expect(teachingHomeworkStatus(reviewed)).toBe('completed');
  expect(teachingHomeworkStatus({ ...reviewed, status: 'void' })).toBe('void');
  expect(teachingHomeworkStatus({ ...reviewed, data: { ...reviewed.data, requirementsUpdatedAt: '2026-12-03T00:00:00Z' } })).toBe('submitted');
  const revised = { ...reviewed, data: { ...reviewed.data, tasks: [{ ...reviewed.data.tasks![0], submissions: [{ ...reviewed.data.tasks![0].submissions[0], updatedAt: '2026-12-03T00:00:00Z' }] }] } };
  expect(teachingHomeworkStatus(revised)).toBe('submitted');
  expect(teachingHomeworkStatus({ ...revised, data: { ...revised.data, messages: [{ ...reviewed.data.messages![0], updatedAt: '2026-12-04T00:00:00Z' }] } })).toBe('submitted');
});
it('combines student and review-state filters, with templates only in the assignment form', async () => {
  const submitted: TeachingItem = { ...work, id: 'submitted', title: '待批阅的练习', data: { tasks: work.data.tasks!.slice(0, 1) } };
  const reviewed: TeachingItem = { ...submitted, id: 'reviewed', title: '已完成的练习', data: { ...submitted.data, messages: [{ id: 'review', by: 'teacher', role: 'teacher', text: '已阅', mediaIds: [], createdAt: '2026-12-02T00:00:00Z' }] } };
  const screen = await render(<TeachingHomework dashboard={{ ...dashboard, profile: { ...dashboard.profile!, role: 'teacher' }, items: [work, submitted, reviewed] }} onBack={jest.fn()} onCreate={jest.fn()} onSubmitTask={jest.fn()} onFeedback={jest.fn()} onStudentSpace={jest.fn()} onSync={jest.fn()} />);
  expect(screen.queryByText('我的模板')).toBeNull();
  await fireEvent.press(screen.getByRole('tab', { name: '待批阅' }));
  expect(screen.getByText('待批阅的练习')).toBeTruthy();
  expect(screen.queryByText('已完成的练习')).toBeNull();
  expect(screen.queryByText('练习作业')).toBeNull();
  await fireEvent.press(screen.getByText('布置作业'));
  expect(screen.getByText('我的模板')).toBeTruthy();
});
