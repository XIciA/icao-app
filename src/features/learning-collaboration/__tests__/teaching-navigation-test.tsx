import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import type { TeachingDashboard, TeachingItem } from '@icao/contracts/learning-collaboration';
import { TeachingScreen } from '../TeachingScreen';
import { trainingTopics } from '../../content/training/catalog';

jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));

type Route = { view?: string; studentId?: string; section?: string; itemId?: string };
let mockHistory: Route[] = [{}];
let mockDashboard: TeachingDashboard;
const mockRequest = jest.fn();
const mockSync = jest.fn();
const mockRefresh = jest.fn();
const mockRouter = {
  push: jest.fn(({ params }: { params: Route }) => { mockHistory.push(params); }),
  setParams: jest.fn((params: Route) => { mockHistory[mockHistory.length - 1] = { ...mockHistory.at(-1), ...params }; }),
  back: jest.fn(() => { mockHistory.pop(); }),
  canGoBack: () => mockHistory.length > 1,
  replace: jest.fn(() => { mockHistory[mockHistory.length - 1] = {}; }),
};
let mockHomeworkDashboard: TeachingDashboard;
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => mockRouter }));
jest.mock('expo-router', () => ({ useLocalSearchParams: () => mockHistory.at(-1), useRouter: () => mockRouter }));
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ account: { accountId: 'test-account', phone: '+8613900000000' } }) }));
jest.mock('../client', () => ({
  useTeachingDashboard: () => ({ dashboard: mockDashboard, loading: false, refresh: mockRefresh }),
  collaborationRequest: (...args: unknown[]) => mockRequest(...args),
  syncStudentLearning: (...args: unknown[]) => mockSync(...args),
  refreshTeachingDashboardStrict: () => mockRefresh(),
}));
jest.mock('../TeachingLessons', () => ({
  studentColor: () => '#34C98A',
  TeachingLessons: ({ onBack }: { initialStudentId?: string; onBack: () => void }) => {
    const { Button } = jest.requireActual('react-native');
    return <Button title="离开课表" onPress={onBack} />;
  },
}));
jest.mock('../TeachingHomework', () => ({ TeachingHomework: ({ dashboard, initialItemId, onBack, onStudentSpace }: { dashboard: TeachingDashboard; initialItemId?: string; onBack: () => void; onStudentSpace: (id: string, item: string) => void }) => {
  mockHomeworkDashboard = dashboard;
  const { Button, Text, View } = jest.requireActual('react-native');
  return <View><Text>{initialItemId || '全部作业列表'}</Text><Button title="学生A学习空间" onPress={() => onStudentSpace('student-a', 'homework-a')} /><Button title="离开作业" onPress={onBack} /></View>;
} }));
jest.mock('@/features/profile/ProfileLearningCard.native', () => ({ ProfileLearningCard: () => null }));
jest.mock('../TeachingStudentSpace', () => ({ TeachingStudentSpace: ({ onBack }: { onBack: () => void }) => {
  const { Button } = jest.requireActual('react-native'); return <Button title="离开学习空间" onPress={onBack} />;
} }));
jest.mock('../TeachingDossierScreen', () => ({ TeachingDossierScreen: ({ onSpace, onBack }: { onSpace: () => void; onBack: () => void }) => {
  const { Button, View } = jest.requireActual('react-native'); return <View><Button title="查看学习空间" onPress={onSpace} /><Button title="离开档案" onPress={onBack} /></View>;
} }));
jest.mock('../TeachingQuestions', () => ({ TeachingQuestions: () => null }));

const teacherDashboard: TeachingDashboard = {
  profile: { userId: 'teacher', role: 'teacher', status: 'approved', name: '老师', inviteCode: 'legacy' },
  relations: [
    { studentId: 'student-a', teacherId: 'teacher', name: '学生甲', sharedAt: null },
    { studentId: 'student-b', teacherId: 'teacher', name: '学生乙', sharedAt: null },
  ],
  items: [],
};
beforeEach(() => {
  jest.clearAllMocks(); mockHistory = [{}]; mockDashboard = teacherDashboard;
  mockRefresh.mockResolvedValue(undefined); mockRequest.mockResolvedValue(undefined); mockSync.mockResolvedValue(undefined);
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

it('uses one home function area, with homework creation inside homework management', async () => {
  const screen = await render(<TeachingScreen />);
  for (const name of ['查看记录', '作业管理', '填写课程单', '答疑待办', '我的学生', '筛选课程，学生甲', '筛选课程，学生乙']) expect(screen.getByRole('button', { name })).toBeTruthy();
  expect(screen.queryByText('布置作业')).toBeNull(); expect(screen.queryByText('近期作业')).toBeNull(); expect(screen.queryByText('最近课程')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '作业管理' }));
  expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/teaching', params: { view: 'homework', studentId: '' } });
});

it('opens a student dossier via the roster and returns through learning space to the same roster', async () => {
  const screen = await render(<TeachingScreen />);
  await fireEvent.press(screen.getByRole('button', { name: '我的学生' })); await screen.rerender(<TeachingScreen />);
  expect(mockHistory.at(-1)).toEqual({ view: 'students', studentId: '' });
  await fireEvent.press(screen.getByRole('button', { name: '学生甲的档案' })); await screen.rerender(<TeachingScreen />);
  expect(mockHistory.at(-1)).toEqual({ view: 'dossier', studentId: 'student-a' });
  await fireEvent.press(screen.getByText('查看学习空间')); await screen.rerender(<TeachingScreen />);
  expect(mockHistory.at(-1)).toEqual({view:'space',studentId:'student-a'});
  await fireEvent.press(screen.getByText('离开学习空间')); await screen.rerender(<TeachingScreen />);
  expect(mockHistory.at(-1)).toEqual({ view: 'dossier', studentId: 'student-a' });
  await fireEvent.press(screen.getByText('离开档案')); await screen.rerender(<TeachingScreen />);
  expect(screen.getByText('学生甲')).toBeTruthy(); expect(screen.getByText('学生乙')).toBeTruthy();
});

it('preserves the originating homework detail without leaking the student-space scope into its list', async () => {
  mockHistory = [{}, { view: 'homework', studentId: '' }];
  const screen = await render(<TeachingScreen />);
  await fireEvent.press(screen.getByText('学生A学习空间')); await screen.rerender(<TeachingScreen />);
  expect(mockHistory.at(-2)).toEqual({ view: 'homework', studentId: '', itemId: 'homework-a' });
  expect(mockHistory.at(-1)).toEqual({ view: 'space', studentId: 'student-a' });
  await fireEvent.press(screen.getByText('离开学习空间')); await screen.rerender(<TeachingScreen />);
  expect(screen.getByText('homework-a')).toBeTruthy();
  expect(mockHomeworkDashboard.relations.map(relation => relation.studentId)).toEqual(['student-a', 'student-b']);
});

it('requires first-share confirmation and sends no request when it is cancelled', async () => {
  mockDashboard = { ...teacherDashboard, profile: { ...teacherDashboard.profile!, userId: 'student-a', role: 'student' }, relations: [{ ...teacherDashboard.relations[0], name: '老师' }] };
  const screen = await render(<TeachingScreen />);
  await fireEvent.press(screen.getByRole('button', { name: '共享学习空间' }));
  await screen.rerender(<TeachingScreen />);
  expect(screen.getByText('未开启共享')).toBeTruthy();
  expect(mockSync).not.toHaveBeenCalled(); expect(mockRequest).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '开启并同步' }));
  const buttons = jest.mocked(Alert.alert).mock.calls.at(-1)![2]!;
  expect(buttons[0].text).toBe('取消'); expect(buttons[0].style).toBe('cancel');
  await act(async () => { buttons[0].onPress?.(); });
  expect(mockSync).not.toHaveBeenCalled(); expect(mockRequest).not.toHaveBeenCalled();
  await act(async () => { buttons[1].onPress?.(); });
  await waitFor(() => expect(mockSync).toHaveBeenCalledWith('teacher'));
  expect(mockRefresh).toHaveBeenCalledTimes(1); expect(mockRequest).not.toHaveBeenCalled();
});

it('never opens the teacher-only reader when a student follows a foreign student link', async () => {
  mockHistory = [{ view: 'space', studentId: 'student-b' }];
  mockDashboard = { ...teacherDashboard, profile: { ...teacherDashboard.profile!, userId: 'student-a', role: 'student' },
    relations: [{ ...teacherDashboard.relations[0], name: '王老师', sharedAt: '2026-09-01T00:00:00Z' }] };
  const screen = await render(<TeachingScreen />);
  expect(screen.getByText('已开启共享')).toBeTruthy();
  expect(screen.queryByText('离开学习空间')).toBeNull();
  expect(mockSync).not.toHaveBeenCalled(); expect(mockRequest).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '同步给老师' }));
  await waitFor(() => expect(mockSync).toHaveBeenCalledWith('teacher'));
  expect(mockRequest).not.toHaveBeenCalled();
});

it('presents role as one field and submits the chosen identity with the other application fields', async () => {
  mockDashboard = { profile: null, relations: [], items: [] };
  const screen = await render(<TeachingScreen />);
  expect(screen.queryByText('飞猪教师')).toBeNull();
  await fireEvent.press(screen.getByRole('tab', { name: '申请认证教师' }));
  expect(screen.getByRole('tab', { name: '申请认证教师' }).props.accessibilityState.selected).toBe(true);
  await fireEvent.changeText(screen.getByLabelText('姓名'), '新老师');
  await fireEvent.changeText(screen.getByLabelText('申请备注'), '教师申请');
  await fireEvent.press(screen.getByText('提交申请'));
  await waitFor(() => expect(mockRequest).toHaveBeenCalledWith('/apply', { method: 'POST', body: { role: 'teacher', name: '新老师', phone: '+8613900000000', applicationNote: '教师申请' } }));
});

// The same training route is available to both approved teaching roles.
it.each(['teacher', 'student'] as const)('opens specialist training from the %s workspace', async role => {
  mockDashboard = { ...teacherDashboard, profile: { ...teacherDashboard.profile!, role } };
  const screen = await render(<TeachingScreen />);
  expect(screen.getByText(`听辨与词组 · ${trainingTopics.length} 项`)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '专项训练' }));
  expect(mockRouter.push).toHaveBeenLastCalledWith('/content/training');
});
it.each(['teacher', 'student'] as const)('only displays rejected replies to a %s', async role => {
  const profile = { ...teacherDashboard.profile!, role, reviewReply: '审核说明' };
  mockDashboard = { ...teacherDashboard, profile };
  const screen = await render(<TeachingScreen />);
  expect(screen.queryByText('查看审核回复')).toBeNull();
  mockHistory = [{ view: 'account' }];
  for (const status of ['rejected', 'pending', 'approved'] as const) {
    mockDashboard = { ...teacherDashboard, profile: { ...profile, status } };
    await screen.rerender(<TeachingScreen />);
    expect(Boolean(screen.queryByText('审核回复：审核说明'))).toBe(status === 'rejected');
  }
  expect(screen.getByRole('button', { name: role === 'teacher' ? '进入我的教学' : '进入我的课程' })).toBeTruthy();
});

it('shows only the signed-in teacher’s regular lessons in totals and filters the roster by exam result and course', async () => {
  const lesson = { studentId: 'student-a', teacherId: 'teacher', kind: 'lesson' as const, status: 'completed', title: '课程', data: {}, createdAt: '', updatedAt: '' };
  mockDashboard = {
    ...teacherDashboard,
    dossiers: [{
      studentId: 'student-b', name: '学生乙', phone: '', studentNumber: 'A02', course: 'ICAO 5', enrolledAt: '',
      historicalLessons: 123, completedLessons: 0, examPassed: true, graduated: false, learningSummary: '', examinations: [], followups: [],
    }],
    items: [
      { ...lesson, id: '1' }, { ...lesson, id: '2', teacherId: 'previous' }, { ...lesson, id: '3', status: 'void' },
      { ...lesson, id: '4', data: { lessonType: 'observation' } },
    ],
  };
  const screen = await render(<TeachingScreen />);
  expect(screen.getByRole('button', {name: '累计课时，1'})).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '筛选课程，学生甲' }));
  expect(screen.getByRole('button', { name: '筛选课程，学生甲' }).props.accessibilityState.selected).toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: '已通过学生，1' }));
  await screen.rerender(<TeachingScreen />);
  expect(screen.getByText('学生乙')).toBeTruthy();
  expect(screen.queryByText('学生甲')).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('搜索学生'), 'ICAO 4');
  expect(screen.getByText('未找到匹配学生')).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('搜索学生'), 'icao 5');
  expect(screen.getByText('学生乙')).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('搜索学生'), '');
  await fireEvent.press(screen.getByText('在读学生 (2)'));
  await screen.rerender(<TeachingScreen />);
  expect(screen.getByText('学生甲')).toBeTruthy();
  expect(screen.getByText('学生乙')).toBeTruthy();
  await fireEvent.press(screen.getByText('已结课 (0)'));
  expect(screen.queryByText('学生乙')).toBeNull();
  expect(screen.queryByText('学生甲')).toBeNull();
});

it('does not expose classroom or roster links to an approved but suspended account', async () => {
  mockHistory = [{ view: 'students' }];
  mockDashboard = { ...teacherDashboard, profile: { ...teacherDashboard.profile!, accessSuspended: true } };
  const screen = await render(<TeachingScreen />);
  expect(screen.getByText(/教学权限已暂停/)).toBeTruthy();
  expect(screen.queryByText('学生甲')).toBeNull();
  expect(screen.queryByText('进入我的教学')).toBeNull();
});

it('F07 reflects the active exam and pass date on the student home without presenting unknown as failure', async () => {
  const dossier = {
    studentId: 'student-a', name: '学生甲', phone: '', studentNumber: 'A01', course: 'ICAO 4', enrolledAt: '',
    historicalLessons: 0, completedLessons: 0, graduated: false, learningSummary: '', examinations: [], followups: [],
  };
  mockDashboard = { ...teacherDashboard, profile: { ...teacherDashboard.profile!, userId:'student-a', role:'student' },
    relations: [{ ...teacherDashboard.relations[0], name: '老师' }], dossiers: [dossier] };
  const screen = await render(<TeachingScreen />);
  expect(screen.getByText('待报名')).toBeTruthy();
  expect(screen.queryByText('未通过')).toBeNull();
  mockDashboard.dossiers = [{...dossier, examDate:'2099-03-20'}];
  await screen.rerender(<TeachingScreen />);
  expect(screen.getByText('待考试')).toBeTruthy();
  expect(screen.getByText('2099-03-20')).toBeTruthy();
  mockDashboard.dossiers = [{...dossier, examDate:'2020-01-01'}];
  await screen.rerender(<TeachingScreen />);
  expect(screen.getByText('待出成绩')).toBeTruthy();
  mockDashboard.dossiers = [{...dossier, examPassed:true, examDate:'2020-01-01', passDate:'2020-01-02'}];
  await screen.rerender(<TeachingScreen />);
  expect(screen.getByText('已通过')).toBeTruthy();
  expect(screen.getByText('通过于 2020-01-02')).toBeTruthy();
  expect(screen.queryByText('2020-01-01')).toBeNull();
  await fireEvent.press(screen.getByText('考试安排'));
  expect(mockHistory.at(-1)?.view).toBe('dossier');
});

it('F01 blocks blank and malformed fields, preserves input after a failed request, allows an empty note and blocks double submit', async () => {
  mockDashboard = { profile: null, relations: [], items: [] };
  const screen = await render(<TeachingScreen />);
  expect(screen.getByText('申请资料')).toBeTruthy();
  for (const [name, phone] of [[' ', '13900000000'], ['学生甲', '  '], ['学生甲', 'abc']]) {
    await fireEvent.changeText(screen.getByLabelText('姓名'), name);
    await fireEvent.changeText(screen.getByLabelText('联系手机号'), phone);
    await fireEvent.press(screen.getByText('提交申请'));
  }
  expect(mockRequest).not.toHaveBeenCalled();
  expect(Alert.alert).toHaveBeenCalledTimes(3);
  await fireEvent.changeText(screen.getByLabelText('联系手机号'), '13900000000');
  mockRequest.mockRejectedValueOnce(new Error('网络异常'));
  await fireEvent.press(screen.getByText('提交申请'));
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('未能提交', expect.any(String)));
  expect(screen.getByLabelText('姓名').props.value).toBe('学生甲');
  expect(screen.getByLabelText('联系手机号').props.value).toBe('13900000000');
  let finish!: () => void;
  mockRequest.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
  await fireEvent.press(screen.getByText('提交申请'));
  const submitting = screen.getByRole('button', { busy: true });
  expect(submitting).toBeDisabled();
  await fireEvent.press(submitting);
  expect(mockRequest).toHaveBeenCalledTimes(2);
  expect(mockRequest).toHaveBeenLastCalledWith('/apply', { method: 'POST', body: {
    role: 'student', name: '学生甲', phone: '13900000000', applicationNote: '',
  } });
  await act(async () => finish());
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});

it('F01 pending is read-only, rejection permits correction and approved accounts re-enter teaching', async () => {
  const profile = { ...teacherDashboard.profile!, phone: '13900000000', applicationNote: '保留备注' };
  mockDashboard = { ...teacherDashboard, profile: { ...profile, status: 'pending' } };
  const screen = await render(<TeachingScreen />);
  expect(screen.queryByLabelText('姓名')).toBeNull();
  expect(screen.queryByText('修改申请')).toBeNull();
  await fireEvent.press(screen.getByText('刷新审核状态'));
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  mockDashboard.profile = { ...profile, status: 'rejected', rejectionReason: '修改姓名' };
  await screen.rerender(<TeachingScreen />);
  await fireEvent.press(screen.getByText('修改申请'));
  expect(screen.getByLabelText('申请备注').props.value).toBe('保留备注');
  await fireEvent.changeText(screen.getByLabelText('姓名'), '修正姓名');
  await fireEvent.press(screen.getByText('提交申请'));
  expect(mockRequest).toHaveBeenCalledWith('/apply', expect.objectContaining({ body: expect.objectContaining({ name: '修正姓名' }) }));
  mockHistory = [{ view: 'account' }];
  mockDashboard.profile = profile;
  await screen.rerender(<TeachingScreen />);
  await fireEvent.press(screen.getByText('进入我的教学'));
  expect(mockRouter.replace).toHaveBeenCalledWith('/teaching');
  await screen.rerender(<TeachingScreen />);
  expect(screen.getByText('教学功能')).toBeTruthy();
});

it('F03 assigned and unassigned students can return from their own dossier and open homework', async () => {
  mockDashboard = { ...teacherDashboard, profile: { ...teacherDashboard.profile!, role: 'student', userId: 'student-a' }, relations: [] };
  const screen = await render(<TeachingScreen />);
  expect(screen.getByText('待分配教师')).toBeTruthy();
  mockDashboard.relations = [{ ...teacherDashboard.relations[0], name: '合成教师' }];
  await screen.rerender(<TeachingScreen />);
  expect(screen.getByText('合成教师')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '我的档案' }));
  expect(mockHistory.at(-1)?.view).toBe('dossier');
  await screen.rerender(<TeachingScreen />);
  await fireEvent.press(screen.getByText('离开档案'));
  await screen.rerender(<TeachingScreen />);
  expect(screen.getByText('学习功能')).toBeTruthy();
  await fireEvent.press(screen.getByText('提交作业'));
  expect(mockHistory.at(-1)?.view).toBe('homework');
});

it('F04 handles empty and single rosters, disambiguates identical names by number and keeps graduates in history', async () => {
  mockHistory = [{ view: 'students' }];
  mockDashboard = { ...teacherDashboard, relations: [] };
  const screen = await render(<TeachingScreen />);
  expect(screen.getByText('暂无学生')).toBeTruthy();
  const relations = teacherDashboard.relations.map(r => ({ ...r, name: '同名学员' }));
  const dossiers = relations.map(({ studentId, name }, n) => ({
    studentId, name, phone: '', studentNumber: 'AB0' + n, course: '', enrolledAt: '',
    historicalLessons: 0, completedLessons: 1, graduated: false, learningSummary: '', examinations: [], followups: [],
  }));
  mockDashboard = { ...teacherDashboard, relations: relations.slice(0, 1), dossiers: dossiers.slice(0, 1) };
  await screen.rerender(<TeachingScreen />);
  expect(screen.getByText('同名学员')).toBeTruthy();
  mockDashboard = { ...teacherDashboard, relations, dossiers };
  await screen.rerender(<TeachingScreen />);
  await fireEvent.changeText(screen.getByLabelText('搜索学生'), '同名');
  expect(screen.getAllByText('同名学员')).toHaveLength(2);
  await fireEvent.changeText(screen.getByLabelText('搜索学生'), 'ab01');
  expect(screen.queryByText('AB00')).toBeNull();
  await fireEvent.press(screen.getByText('AB01'));
  expect(mockHistory.at(-1)).toMatchObject({ view: 'dossier', studentId: 'student-b' });
  mockHistory.pop();
  await fireEvent.changeText(screen.getByLabelText('搜索学生'), '');
  mockDashboard = { ...mockDashboard, dossiers: dossiers.map(d => ({ ...d, graduated: d.studentId === 'student-b' })) };
  await screen.rerender(<TeachingScreen />);
  expect(screen.queryByText('AB01')).toBeNull();
  await fireEvent.press(screen.getByText('已结课 (1)'));
  expect(screen.getByText('AB01')).toBeTruthy();
  expect(screen.queryByText('AB00')).toBeNull();
});


it.each(['teacher', 'student'] as const)('shows only current work on the %s landing page, including an empty first visit', async role => {
  const teacher = role === 'teacher';
  const at = '2026-12-16T00:00:00.000Z';
  const homework: TeachingItem = {
    id: 'work', kind: 'homework', teacherId: 'teacher', studentId: 'student-a', status: 'pending',
    title: '练习', createdAt: at, updatedAt: at, data: { tasks: [{ id: 'task', text: '任务', submissions: [] }] },
  };
  const question: TeachingItem = { ...homework, id: 'question', kind: 'question', title: '问题', data: {} };
  mockDashboard = {
    profile: { ...teacherDashboard.profile!, role, userId: teacher ? 'teacher' : 'student-a' },
    relations: [{ ...teacherDashboard.relations[0], name: teacher ? '学生甲' : '老师' }],
    items: [],
  };
  const screen = await render(<TeachingScreen />);
  const noPending = teacher ? '暂无待批阅' : '暂无待提交';
  expect(screen.getByText(noPending)).toBeTruthy();
  expect(screen.getByText(teacher ? '暂无待回答' : '直接提问或追问')).toBeTruthy();
  expect(screen.queryByText(/已全部提交|全部已批阅/)).toBeNull();

  mockDashboard = { ...mockDashboard, items: [homework, question] };
  await screen.rerender(<TeachingScreen />);
  expect(screen.getByText(teacher ? noPending : '待提交')).toBeTruthy();
  expect(screen.getByText(teacher ? '待回答' : '直接提问或追问')).toBeTruthy();

  const submitted: TeachingItem = {
    ...homework, status: 'submitted', data: { tasks: [{
      id: 'task', text: '任务',
      submissions: [{ id: 'reply', by: 'student-a', role: 'student', text: '完成', mediaIds: [], createdAt: at }],
    }] },
  };
  mockDashboard = { ...mockDashboard, items: [submitted, { ...question, status: 'replied', unread: !teacher }] };
  await screen.rerender(<TeachingScreen />);
  expect(screen.getByText(teacher ? '待批阅' : noPending)).toBeTruthy();
  expect(screen.getByText(teacher ? '暂无待回答' : '老师有新回复')).toBeTruthy();

  mockDashboard = { ...mockDashboard, items: [{ ...submitted, status: 'void' }, { ...question, status: 'void', unread: true }] };
  await screen.rerender(<TeachingScreen />);
  expect(screen.getByText(noPending)).toBeTruthy();
  expect(screen.getByText(teacher ? '暂无待回答' : '直接提问或追问')).toBeTruthy();
});
