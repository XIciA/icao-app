import type { TeachingDashboard, TeachingDossier } from '@icao/contracts/learning-collaboration';
import { fireEvent, render } from '@testing-library/react-native';
import { TeachingDossierScreen } from '../TeachingDossierScreen';

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true }) }));
jest.mock('../client', () => ({ collaborationRequest: jest.fn() }));
const dossier: TeachingDossier = { studentId: 'student', name: '学员甲', phone: '19900000000', studentNumber: 'FZ-001', course: '四级课程', enrolledAt: '2026-12-01', teacherId: 'teacher', teacherName: '教师甲', historicalLessons: 2, completedLessons: 1, graduated: false, learningSummary: '公开学情', examinations: [], followups: [] };
const dashboard: TeachingDashboard = { profile: { userId: 'student', role: 'student', status: 'approved', name: '学员甲', inviteCode: '' }, relations: [], items: [], dossiers: [dossier] };

it('opens records directly and keeps student information read-only', async () => {
  const onLessons = jest.fn(), onHomework = jest.fn(), onSpace = jest.fn();
  const screen = await render(<TeachingDossierScreen dashboard={dashboard} studentId="student" onBack={jest.fn()} onRefresh={jest.fn()} onLessons={onLessons} onHomework={onHomework} onSpace={onSpace} />);
  expect(screen.getByText('3 课时')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('课程记录'));
  await fireEvent.press(screen.getByLabelText('作业记录'));
  expect(onLessons).toHaveBeenCalledTimes(1); expect(onHomework).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByText('学习情况'));
  expect(screen.getByText('公开学情')).toBeTruthy();
  expect(screen.queryByText('编辑')).toBeNull();
  expect(screen.queryByText('新增跟进')).toBeNull();
  expect(screen.queryByLabelText('学习空间')).toBeNull();
});

it('retains teacher learning-space navigation and only edits their own followups', async () => {
  const onSpace = jest.fn();
  const teacherDashboard: TeachingDashboard = { ...dashboard, profile: { ...dashboard.profile!, userId: 'teacher', role: 'teacher' }, dossiers: [{ ...dossier, followups: [
    { id: 'own', text: '老师记录', visibility: 'internal', by: 'teacher', author: '教师甲', at: '2026-12-03T00:00:00Z' },
    { id: 'admin', text: '管理员记录', visibility: 'internal', by: 'admin', author: '管理员', at: '2026-12-03T00:00:00Z' },
  ] }] };
  const screen = await render(<TeachingDossierScreen dashboard={teacherDashboard} studentId="student" onBack={jest.fn()} onRefresh={jest.fn()} onLessons={jest.fn()} onHomework={jest.fn()} onSpace={onSpace} initialSection="学习情况" />);
  expect(screen.getAllByText('修改')).toHaveLength(1);
  await fireEvent.press(screen.getByLabelText('学习空间'));
  expect(onSpace).toHaveBeenCalledTimes(1);
});
