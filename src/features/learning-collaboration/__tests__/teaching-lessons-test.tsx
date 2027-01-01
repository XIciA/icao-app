import { lessonClock, lessonCalendarDay } from "../lesson-clock";
import { teachingRecordTitle } from "@icao/contracts/learning-collaboration";
import type { TeachingDashboard } from '@icao/contracts/learning-collaboration';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { TeachingLessons, validateLesson, type LessonDraft } from '../TeachingLessons';
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '10000000-0000-4000-8000-000000000001' }));
const student = '10000000-0000-4000-8000-000000000002';
const teacher = '10000000-0000-4000-8000-000000000003';
const dashboard: TeachingDashboard = { profile: { userId: teacher, role: 'teacher', name: 'Teacher', status: 'approved', inviteCode: 'CODE' }, relations: [{ studentId: student, teacherId: teacher, name: 'Student', sharedAt: null }], items: [] };
const valid: LessonDraft = { id: 'id', studentId: student, date: '2026-11-30', start: '23:30', end: '00:30', number: 1, score: 0, attitude:null, effect:null, lessonImageIds:[], comment: '', note: '' };
it('validates overnight completed lessons and zero/decimal scores without accepting invalid dates or future lessons', () => {
  expect(validateLesson(valid, new Date('2026-12-01T01:00:00+08:00'))).toBeUndefined();
  expect(validateLesson({ ...valid, score: 4.125 }, new Date('2026-12-01T01:00:00+08:00'))).toBeUndefined();
  expect(validateLesson(valid, new Date('2026-12-01T00:00:00+08:00'))).toContain('结束');
  expect(validateLesson({ ...valid, date: '2026-02-30' })).toContain('日期');
  expect(validateLesson({ ...valid, start: '26:00' })).toContain('时间');
  expect(validateLesson({ ...valid, score: NaN })).toContain('评分');
  expect(validateLesson({ ...valid, number: 1.5 })).toContain('正整数');
});
it('allows three unselected ratings and preserves entered fields when the server rejects', async () => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const onCreate = jest.fn().mockRejectedValue(new Error('暂时无法保存'));
  const screen = await render(<TeachingLessons dashboard={dashboard} onBack={jest.fn()} onCreate={onCreate} initialMode="create" />);
  await fireEvent.changeText(screen.getByLabelText('上课日期'), '2020-01-01');
  await fireEvent.changeText(screen.getByLabelText('开始时间'), '09:00');
  await fireEvent.changeText(screen.getByLabelText('结束时间'), '10:00');
  await fireEvent.press(screen.getByText('提交课程单'));
  await waitFor(() => expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({
    score:null, attitude:null, effect:null, lessonImageIds:[],
  })));
  await fireEvent.press(screen.getByLabelText('学习态度 优'));
  await fireEvent.press(screen.getByLabelText('学习态度 良'));
  await fireEvent.press(screen.getByLabelText('课堂学习效果 中'));
  await fireEvent.press(screen.getByLabelText('课堂学习效果 中'));
  await fireEvent.press(screen.getByLabelText('课程类型'));
  await fireEvent.press(screen.getByText('测试课'));
  await fireEvent.changeText(screen.getByLabelText('综合评分'), '0');
  await fireEvent.changeText(screen.getByLabelText('课后评语'), 'Needs practice');
  await fireEvent.press(screen.getByText('提交课程单'));
  await waitFor(() => expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ score: 0, attitude:'良', effect:null, lessonType:'test', comment: 'Needs practice', studentId: student })));
  expect(screen.getByDisplayValue('Needs practice')).toBeTruthy();
  expect(Alert.alert).toHaveBeenCalledWith('课程单未提交', '暂时无法保存');
});
it('student course detail never renders teacher-only score and internal notes', async () => {
  const now = new Date(); const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const studentDashboard: TeachingDashboard = { ...dashboard, profile: { ...dashboard.profile!, role: 'student', userId: student }, items: [{ id: 'lesson', kind: 'lesson', studentId: student, teacherId: teacher, title: '第 1 课时', status: 'completed', createdAt: date, updatedAt: date, data: { date, start: '09:00', end: '10:00', score: 4.7, note: 'private teacher note', comment: 'visible comment' } }] };
  const screen = await render(<TeachingLessons dashboard={studentDashboard} onBack={jest.fn()} onCreate={jest.fn()} />);
  await fireEvent.press(screen.getByText('第 1 课时'));
  expect(screen.getByText('visible comment')).toBeTruthy();
  expect(screen.queryByText('private teacher note')).toBeNull();
  expect(screen.queryByText('综合评分')).toBeNull();
  expect(screen.queryByText('填写课程单')).toBeNull();
});

it('opens a new lesson form instead of a previously viewed lesson', async () => {
  const oldLesson = { id: 'old', kind: 'lesson' as const, studentId: student, teacherId: teacher, title: '旧课程', status: 'completed' as const, createdAt: '2020-01-01', updatedAt: '2020-01-01', data: {} };
  const screen = await render(<TeachingLessons dashboard={{ ...dashboard, items: [oldLesson] }} onBack={jest.fn()} onCreate={jest.fn()} initialMode="create" initialItemId="old" />);
  expect(screen.getByLabelText('上课日期')).toBeTruthy();
  expect(screen.queryByText('旧课程')).toBeNull();
});

it('returns a directly opened new lesson form to its parent', async () => {
  const onBack = jest.fn();
  const screen = await render(<TeachingLessons dashboard={dashboard} onBack={onBack} onCreate={jest.fn()} initialMode="create" />);
  await fireEvent.press(screen.getByLabelText('返回'));
  expect(onBack).toHaveBeenCalledTimes(1);
});

it('refreshes open lesson details and prevents editing when the administrator voids the lesson', async () => {
  const lesson = { id: 'live', kind: 'lesson' as const, studentId: student, teacherId: teacher, title: '课程记录', status: 'completed', createdAt: '', updatedAt: '', data: { comment: '修改前' } };
  const props = { onBack: jest.fn(), onCreate: jest.fn(), onEdit: jest.fn(), initialItemId: 'live' };
  const screen = await render(<TeachingLessons {...props} dashboard={{ ...dashboard, items: [lesson] }} />);
  expect(screen.getByText('修改课程单')).toBeTruthy();
  await screen.rerender(<TeachingLessons {...props} dashboard={{ ...dashboard, items: [{ ...lesson, status: 'void', data: { comment: '最新评语' } }] }} />);
  expect(screen.getByText('最新评语')).toBeTruthy();
  expect(screen.getByText('已作废')).toBeTruthy();
  expect(screen.queryByText('修改课程单')).toBeNull();
});

it('keeps every month in descending course history when browsing the calendar', async () => {
  const items = ['2020-01-01','2024-02-15','2026-01-10'].map((date,i) => ({id:`lesson-${i}`,kind:'lesson' as const,status:'completed',studentId:student,teacherId:teacher,title:`历史课 ${i}`,createdAt:date,updatedAt:i===0?'2099-01-01':date,data:{date,start:'10:00',end:'11:00'}}));
  const screen = await render(<TeachingLessons dashboard={{...dashboard,items}} onBack={jest.fn()} onCreate={jest.fn()}/>);
  expect(screen.getByText('上课记录')).toBeTruthy();
  expect(screen.getAllByText(/Student · 历史课/).map(n=>n.props.children)).toEqual(['Student · 历史课 2','Student · 历史课 1','Student · 历史课 0']);
  await fireEvent.press(screen.getByLabelText('上个月'));
  for (let i=0;i<3;i++) expect(screen.getByText(`Student · 历史课 ${i}`)).toBeTruthy();
  const previous = new Date(new Date().getFullYear(), new Date().getMonth()-1, 1);
  const monthTitle = `${previous.getFullYear()} 年 ${previous.getMonth()+1} 月`;
  await fireEvent.press(screen.getByText('Student · 历史课 0'));
  await fireEvent.press(screen.getByLabelText('返回'));
  expect(screen.getByText(monthTitle)).toBeTruthy();
  expect(screen.getAllByText('填写课程单')).toHaveLength(1);
});

it('returns a lesson opened from the workbench to its originating page', async () => {
 const onBack=jest.fn();
 const lesson={id:'direct',kind:'lesson' as const,studentId:student,teacherId:teacher,title:'首页课程',status:'completed',data:{},createdAt:'',updatedAt:''};
 const screen=await render(<TeachingLessons dashboard={{...dashboard,items:[lesson]}} initialItemId="direct" onBack={onBack} onCreate={jest.fn()}/>);
 await fireEvent.press(screen.getByLabelText('返回'));
 expect(onBack).toHaveBeenCalledTimes(1);
});

it('F08 crosses a calendar year then returns to the empty current month', async () => {
  const screen = await render(<TeachingLessons dashboard={dashboard} onBack={jest.fn()} onCreate={jest.fn()}/>);
  const now = new Date();
  for (let i = 0; i <= now.getMonth(); i++) await fireEvent.press(screen.getByLabelText('上个月'));
  expect(screen.getByText((now.getFullYear() - 1) + ' 年 12 月')).toBeTruthy();
  expect(screen.getByText('本月 0 节')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('下个月'));
  expect(screen.getByText(now.getFullYear() + ' 年 1 月')).toBeTruthy();
  await fireEvent.press(screen.getByText('本月'));
  expect(screen.getByText(now.getFullYear() + ' 年 ' + (now.getMonth() + 1) + ' 月')).toBeTruthy();
});

it('keeps Beijing midnight consistent with the course calendar even while abroad', () => {
  const before = new Date('2026-12-31T15:30:00.000Z');
  const after = new Date('2026-12-31T16:30:00.000Z');
  expect(lessonClock(before)).toEqual({ date: '2026-12-31', time: '23:30' });
  expect(lessonClock(after)).toEqual({ date: '2027-01-01', time: '00:30' });
  expect(lessonCalendarDay(after)).toEqual(new Date(2027, 0, 1));
});

it('keeps historical serials distinct from regular lesson totals', () => {
  const old = { kind: 'lesson' as const, title: '第 2 课时', data: { number: 2 } };
  expect(teachingRecordTitle(old)).toBe('第 2 课时');
  expect(teachingRecordTitle({...old, data: { number: 2, lessonType: 'observation' }})).toBe('旁听课 · 记录 2');
  expect(teachingRecordTitle({...old, data: { number: 2, lessonType: 'test' }})).toBe('测试课 · 记录 2');
  expect(teachingRecordTitle({...old, kind: 'homework'})).toBe(old.title);
});

it('suggests separate serials and remembers teacher edits per lesson type', async () => {
  const old = { id: 'old', kind: 'lesson' as const, studentId: student, teacherId: teacher, title: '第 2 课时', status: 'completed', createdAt: '', updatedAt: '' };
  const items = [{...old, data: {lessonType: 'test' as const, number: 2}}, {...old, id:'regular', data:{number:1}}];
  const screen = await render(<TeachingLessons dashboard={{...dashboard, items}} onBack={jest.fn()} onCreate={jest.fn()} initialMode="create" />);
  const choose = async (name: string) => {
    await fireEvent.press(screen.getByLabelText('课程类型'));
    await fireEvent.press(screen.getByText(name));
  };
  expect(screen.getByLabelText('第几课时').props.value).toBe('2');
  await choose('测试课');
  expect(screen.getByLabelText('测试课记录序号').props.value).toBe('3');
  await fireEvent.changeText(screen.getByLabelText('测试课记录序号'), '8');
  await choose('旁听课');
  expect(screen.getByLabelText('旁听课记录序号').props.value).toBe('1');
  expect(screen.getByText('单独记录，不计入常规课时')).toBeTruthy();
  await choose('测试课');
  expect(screen.getByLabelText('测试课记录序号').props.value).toBe('8');
  await choose('常规课');
  expect(screen.getByLabelText('第几课时').props.value).toBe('2');
});

jest.mock('@react-navigation/native', () => ({ ...jest.requireActual('@react-navigation/native'), usePreventRemove: jest.fn() }));
