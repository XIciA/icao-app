import type { TeachingDashboard, TeachingDossier } from '@icao/contracts/learning-collaboration';
import { fireEvent, render } from '@testing-library/react-native';
import { TeachingDossierScreen } from '../TeachingDossierScreen';
import { collaborationRequest } from '../client';

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true }) }));
jest.mock('../client', () => ({ collaborationRequest: jest.fn() }));
const dossier: TeachingDossier = { studentId: 'student', name: '学员甲', phone: '19900000000', studentNumber: 'FZ-001', course: '四级课程', enrolledAt: '2026-12-01', teacherId: 'teacher', teacherName: '教师甲', historicalLessons: 2, completedLessons: 1, graduated: false, learningSummary: '公开学情', examinations: [], followups: [] };
const dashboard: TeachingDashboard = { profile: { userId: 'student', role: 'student', status: 'approved', name: '学员甲', inviteCode: '' }, relations: [], items: [], dossiers: [dossier] };

it('shows one read-only student dossier without private notes or duplicate record links', async () => {
  const screen = await render(<TeachingDossierScreen dashboard={dashboard} studentId="student" onBack={jest.fn()} onRefresh={jest.fn()} onSpace={jest.fn()} />);
  expect(screen.getByText('3 课时')).toBeTruthy();
  expect(screen.getByText('基本信息')).toBeTruthy(); expect(screen.getByText('学习情况')).toBeTruthy();
  for (const text of ['公开学情','学情状态跟进','编辑','修改历史','课程记录','作业记录','查看学习空间']) expect(screen.queryByText(text)).toBeNull();
});
it('lets the linked teacher edit one private note, retains legacy history and opens learning space', async () => {
  const onSpace = jest.fn();
  const teacherDashboard: TeachingDashboard = { ...dashboard, profile: { ...dashboard.profile!, userId: 'teacher', role: 'teacher' }, dossiers: [{ ...dossier, followups: [
    { id: 'own', text: '老师记录', visibility: 'internal', by: 'teacher', author: '教师甲', at: '2026-12-03T00:00:00Z' },
    { id: 'admin', text: '管理员记录', visibility: 'internal', by: 'admin', author: '管理员', at: '2026-12-03T00:00:00Z' },
  ] }] };
  const screen = await render(<TeachingDossierScreen dashboard={teacherDashboard} studentId="student" onBack={jest.fn()} onRefresh={jest.fn()} onSpace={onSpace} />);
  expect(screen.queryByText('老师记录')).toBeNull();
  await fireEvent.press(screen.getByText('修改历史'));
  expect(screen.getByText('老师记录')).toBeTruthy(); expect(screen.getByText('管理员记录')).toBeTruthy();
  await fireEvent.press(screen.getByText('查看学习空间')); expect(onSpace).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByLabelText('编辑学情状态跟进'));
  await fireEvent.changeText(screen.getByLabelText('学情状态跟进'), '新的内部跟进');
  await fireEvent.press(screen.getByText('保存'));
  expect(collaborationRequest).toHaveBeenCalledWith('/dossiers/student/learning',{method:'POST',body:{kind:'summary',text:'新的内部跟进',previous:'公开学情'}});
});
it('edits free-text exam time and pass state without changing basic information', async () => {
  const screen = await render(<TeachingDossierScreen dashboard={{...dashboard,profile:{...dashboard.profile!,role:'teacher'}}} studentId="student" onBack={jest.fn()} onRefresh={jest.fn()} onSpace={jest.fn()} />);
  await fireEvent.press(screen.getByLabelText('编辑考试信息'));
  await fireEvent.changeText(screen.getByLabelText('考试时间'),'明年三月，待定');
  await fireEvent.press(screen.getByText('已通过')); await fireEvent.press(screen.getByText('保存'));
  expect(collaborationRequest).toHaveBeenCalledWith('/dossiers/student/learning',{method:'POST',body:{kind:'exam',time:'明年三月，待定',date:'',passed:true}});
});
