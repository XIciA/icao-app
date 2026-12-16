import type { TeachingDashboard, TeachingDossier } from '@icao/contracts/learning-collaboration';
import { fireEvent, render } from '@testing-library/react-native';
import { TeachingDossierScreen } from '../TeachingDossierScreen';
import { collaborationRequest } from '../client';

jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true }) }));
jest.mock('../training-sync', () => ({ getTrainingSharing: jest.fn(async () => ({enabled:false,topics:[]})) }));
jest.mock('../client', () => ({ collaborationRequest: jest.fn() }));
const dossier: TeachingDossier = { studentId: 'student', name: '学员甲', phone: '19900000000', studentNumber: 'FZ-001', course: '四级课程', enrolledAt: '2026-12-01', teacherId: 'teacher', teacherName: '教师甲', historicalLessons: 2, completedLessons: 1, graduated: false, learningSummary: '公开学情', examinations: [], followups: [] };
const dashboard: TeachingDashboard = { profile: { userId: 'student', role: 'student', status: 'approved', name: '学员甲', inviteCode: '' }, relations: [], items: [], dossiers: [dossier] };

it('shows a student dossier with exam-only editing without private notes or duplicate record links', async () => {
  const screen = await render(<TeachingDossierScreen dashboard={dashboard} studentId="student" onBack={jest.fn()} onRefresh={jest.fn()} onSpace={jest.fn()} />);
  expect(screen.getByText('3 课时')).toBeTruthy();
  expect(screen.queryByText('专项训练共享')).toBeNull();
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
  expect(screen.getByText('专项训练共享')).toBeTruthy();
  expect(screen.getByText('学员暂未共享专项训练')).toBeTruthy();
  await fireEvent.press(screen.getByText('修改历史'));
  expect(screen.getByText('老师记录')).toBeTruthy(); expect(screen.getByText('管理员记录')).toBeTruthy();
  await fireEvent.press(screen.getByText('查看学习空间')); expect(onSpace).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByLabelText('编辑学情状态跟进'));
  await fireEvent.changeText(screen.getByLabelText('学情状态跟进'), '新的内部跟进');
  await fireEvent.press(screen.getByText('保存'));
  expect(collaborationRequest).toHaveBeenCalledWith('/dossiers/student/learning',{method:'POST',body:{kind:'summary',text:'新的内部跟进',previous:'公开学情'}});
});
it.each(['teacher','student'] as const)('lets the %s confirm an exam with editable default pass date', async role => {
  const refresh = jest.fn();
  const screen = await render(<TeachingDossierScreen dashboard={{...dashboard,profile:{...dashboard.profile!,role},dossiers:[{...dossier, examDate:'2020-01-01'}]}} studentId="student" onBack={jest.fn()} onRefresh={refresh} onSpace={jest.fn()} />);
  expect(screen.getByText('待出成绩')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('编辑考试信息'));
  await fireEvent.press(screen.getByLabelText('考试状态'));
  await fireEvent.press(screen.getByText('已通过'));
  expect(screen.getByLabelText('通过日期').props.accessibilityValue.text).toBe('2020-01-01');
  await fireEvent.press(screen.getByLabelText('通过日期'));
  await fireEvent.press(screen.getByLabelText('2020-01-03'));
  await fireEvent.press(screen.getByText('确定'));
  await fireEvent.press(screen.getByText('保存考试信息'));
  expect(collaborationRequest).toHaveBeenCalledWith('/dossiers/student/learning',{method:'POST',body:{kind:'exam-status',choice:'passed',date:'2020-01-01',passDate:'2020-01-03',revision:''}});
  expect(refresh).toHaveBeenCalledTimes(1);
});

it('rejects empty dates after registration and lets the student cancel without saving',async()=>{
  jest.clearAllMocks();
  const screen = await render(<TeachingDossierScreen dashboard={dashboard} studentId="student" onBack={jest.fn()} onRefresh={jest.fn()} onSpace={jest.fn()} />);
  expect(screen.getByText('待报名')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('编辑考试信息'));
  await fireEvent.press(screen.getByLabelText('考试状态'));
  await fireEvent.press(screen.getByText('待考试'));
  expect(screen.getByText('请填写有效的考试日期')).toBeTruthy();
  await fireEvent.press(screen.getByText('保存考试信息'));
  await fireEvent.press(screen.getByText('取消'));
  expect(collaborationRequest).not.toHaveBeenCalled();
  expect(screen.getByText('待报名')).toBeTruthy();
});

it('hides a foreign student dossier even when a stale dashboard contains it', async () => {
  const screen = await render(<TeachingDossierScreen dashboard={{...dashboard,profile:{...dashboard.profile!,userId:'other'}}} studentId="student" onBack={jest.fn()} onRefresh={jest.fn()} onSpace={jest.fn()} />);
  expect(screen.queryByLabelText('编辑考试信息')).toBeNull();
  expect(screen.queryByText('3 课时')).toBeNull();
});

it('F03 F05 F07 preserves dates and previous results while distinguishing unknown lesson history from zero', async () => {
  const previous: TeachingDossier = { ...dossier, historicalLessons: 0, historicalLessonsPending: true,
    examResults: [{ date: '2020-01-03', result: '未通过' }] };
  const show = (value: TeachingDossier) => <TeachingDossierScreen dashboard={{ ...dashboard, dossiers: [value] }}
    studentId="student" onBack={jest.fn()} onRefresh={jest.fn()} onSpace={jest.fn()} />;
  const screen = await render(show(previous));
  expect(screen.getByText('2026-12-01')).toBeTruthy();
  expect(screen.getByText('四级课程')).toBeTruthy();
  expect(screen.getByText('1 课时（历史课时待补）')).toBeTruthy();
  expect(screen.getByText('待报名')).toBeTruthy();
  await fireEvent.press(screen.getByText('考试记录'));
  expect(screen.getByText('未通过')).toBeTruthy();
  expect(screen.getByText('2020-01-03')).toBeTruthy();
  await screen.rerender(show({ ...previous, historicalLessonsPending: false, examPassed: true, passDate: '2020-04-20' }));
  expect(screen.getByText('1 课时')).toBeTruthy();
  expect(screen.getByText('2020-04-20')).toBeTruthy();
  expect(screen.queryByText(/已结课/)).toBeNull();
});

it('F06 keeps one private title, cancels without a write and toggles long notes', async () => {
  jest.clearAllMocks();
  const show = (learningSummary: string) => <TeachingDossierScreen dashboard={{ ...dashboard,
    profile: { ...dashboard.profile!, userId: 'teacher', role: 'teacher' }, dossiers: [{ ...dossier, learningSummary }] }}
    studentId="student" onBack={jest.fn()} onRefresh={jest.fn()} onSpace={jest.fn()} />;
  const screen = await render(show(''));
  expect(screen.getByText('暂无学情记录')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('编辑学情状态跟进'));
  expect(screen.getAllByText('学情状态跟进')).toHaveLength(1);
  const input = screen.getByLabelText('学情状态跟进');
  expect(input.props).toMatchObject({ multiline: true, maxLength: 20000 });
  await fireEvent.changeText(input, '不应保存');
  await fireEvent.press(screen.getByText('取消'));
  expect(collaborationRequest).not.toHaveBeenCalled();
  expect(screen.getByText('暂无学情记录')).toBeTruthy();
  const note = '长期学情记录'.repeat(80);
  await screen.rerender(show(note));
  expect(screen.getByText(note).props.numberOfLines).toBe(3);
  await fireEvent.press(screen.getByText('展开'));
  expect(screen.getByText(note).props.numberOfLines).toBeUndefined();
  await fireEvent.press(screen.getByText('收起'));
  expect(screen.getByText(note).props.numberOfLines).toBe(3);
});

it('F07 keeps today pending and preserves the scheduled choice when the exam is rescheduled', () => {
  const { teachingExam, changeExamDate, examPayload, examDraft } = jest.requireActual<typeof import('@icao/contracts/learning-collaboration')>('@icao/contracts/learning-collaboration');
  const today = '2026-12-31';
  expect(teachingExam({ examDate: today }, today).label).toBe('待考试');
  const draft = examDraft({ examDate: today, examRevision: 'before' });
  expect(examPayload(changeExamDate(draft, '2027-01-02'))).toEqual({
    kind: 'exam-status', revision: 'before', choice: 'scheduled', date: '2027-01-02', passDate: '',
  });
});
