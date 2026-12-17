import { fireEvent, render, waitFor } from '@testing-library/react-native';
import type { TeachingDashboard } from '@icao/contracts/learning-collaboration';
import { teachingTimeLabel } from '@icao/contracts/learning-collaboration';
import { TeachingQuestions } from '../TeachingQuestions';
import { collaborationRequest, refreshTeachingDashboardStrict } from '../client';
jest.mock('expo-crypto', () => ({ randomUUID: () => 'request-id' }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true, usePreventRemove: jest.fn() }));
jest.mock('../client', () => ({ collaborationRequest: jest.fn(), captureCollaborationOwner: () => () => undefined, refreshTeachingDashboardStrict: jest.fn().mockResolvedValue(undefined) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true }) }));
jest.mock('../recording-archive', () => ({ flushStudentRecordings: jest.fn(() => { throw new Error('direct questions must not sync learning'); }) }));
jest.mock('@/features/sync/learning-sync.native', () => ({ runLearningSync: jest.fn() }));
jest.mock('../SharedQuestionView', () => ({ SharedQuestionView: () => { const { Text } = jest.requireActual('react-native'); return <Text>题目快照</Text>; } }));
jest.mock('../MediaAttachment', () => ({ MediaAttachment: () => null }));
jest.mock('../AudioMessageComposer', () => ({ AudioMessageComposer: ({ label, onSubmit }: { label: string; onSubmit: (text: string, ids: string[]) => Promise<void> }) => { const { Button } = jest.requireActual('react-native'); return <Button title={label} onPress={() => void onSubmit('怎么复习？', []).catch(() => undefined)} />; } }));
const item = { id:'question',kind:'question' as const,title:'怎么复习',status:'pending',studentId:'student',teacherId:'teacher',createdAt:'2026-12-05T08:00:00Z',updatedAt:'2026-12-05T08:00:00Z',data:{messages:[{id:'message',by:'student',role:'student' as const,text:'怎么复习？',mediaIds:[],createdAt:'2026-12-05T08:00:00Z'}]}};
const dashboard:TeachingDashboard={profile:{userId:'student',role:'student',name:'李同学',status:'approved',inviteCode:''},relations:[{studentId:'student',teacherId:'teacher',name:'李老师',sharedAt:null}],items:[]};
beforeEach(()=>jest.clearAllMocks());
it('creates a question with no title/bank selection and sends followups without bank sync',async()=>{
 const request=jest.mocked(collaborationRequest).mockResolvedValue(item), refresh=jest.fn().mockResolvedValue(undefined);
 const screen=await render(<TeachingQuestions dashboard={dashboard} onBack={jest.fn()} onRefresh={refresh}/>);
 await fireEvent.press(screen.getByText('提问'));await fireEvent.press(screen.getByText('发送提问'));
 await waitFor(()=>expect(refresh).toHaveBeenCalled());
 expect(request).toHaveBeenCalledWith('/questions',{method:'POST',body:{id:expect.any(String),teacherId:'teacher',message:{id:expect.any(String),text:'怎么复习？',mediaIds:[]}}});
 await screen.rerender(<TeachingQuestions dashboard={{...dashboard,items:[item]}} onBack={jest.fn()} onRefresh={refresh}/>);
 expect(screen.queryByText('题目快照')).toBeNull();await fireEvent.press(screen.getByText('发送追问'));
 await waitFor(()=>expect(request).toHaveBeenCalledWith('/items/question/messages',expect.objectContaining({method:'POST'})));
});
it('acknowledges only the opened question revision, never reading the list or other items',async()=>{
 jest.mocked(collaborationRequest).mockResolvedValue({read:true});
 const teacher={...dashboard,profile:{...dashboard.profile!,userId:'teacher',role:'teacher' as const},items:[{...item,unread:true,unreadVersion:2},{...item,id:'another',title:'另一个问题',unread:true,unreadVersion:1}]};
 const screen=await render(<TeachingQuestions dashboard={teacher} onBack={jest.fn()} onRefresh={jest.fn()}/>);
 expect(collaborationRequest).not.toHaveBeenCalled();expect(screen.getAllByLabelText('有新内容')).toHaveLength(2);
 await fireEvent.press(screen.getByLabelText('怎么复习，有新内容'));
 await waitFor(()=>expect(collaborationRequest).toHaveBeenCalledWith('/items/question/read',{method:'POST',body:{version:2}}));
 expect(collaborationRequest).toHaveBeenCalledTimes(1);expect(refreshTeachingDashboardStrict).toHaveBeenCalledTimes(1);
 expect(screen.queryByText('提问')).toBeNull();
});
it('formats times consistently in Beijing time and preserves years across calendar boundaries',()=>{
 const now=new Date('2026-12-05T08:00:00Z');
 expect(teachingTimeLabel('2026-12-05T08:17:32Z',now)).toBe('今天 16:17');
 expect(teachingTimeLabel('2026-12-04T15:00:00Z',now)).toBe('12月4日 23:00');
 expect(teachingTimeLabel('2025-12-04T15:00:00Z',now)).toBe('2025年12月4日 23:00');
});

it('F13 teacher replies to the selected question and sees completion after refresh', async () => {
  const request = jest.mocked(collaborationRequest).mockResolvedValue(item);
  const refresh = jest.fn().mockResolvedValue(undefined);
  const data: TeachingDashboard = { ...dashboard, profile: { ...dashboard.profile!, role: 'teacher', userId: 'teacher' }, items: [item] };
  const screen = await render(<TeachingQuestions dashboard={data} onRefresh={refresh} onBack={jest.fn()}/>);
  await fireEvent.press(screen.getByLabelText('怎么复习'));
  await fireEvent.press(screen.getByText('发送回复'));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(request).toHaveBeenCalledWith('/items/question/messages', {
    method: 'POST', body: { id: 'request-id', text: '怎么复习？', mediaIds: [] },
  });
  await screen.rerender(<TeachingQuestions dashboard={{ ...data, items: [{ ...item, status: 'replied' }] }} onRefresh={refresh} onBack={jest.fn()}/>);
  expect(screen.getByText('已完成')).toBeTruthy();
});

it('F13 shows legacy completed questions as answered and reopens them after a student follow-up', async () => {
  const show = (status: string) => <TeachingQuestions dashboard={{ ...dashboard, items: [{ ...item, status }] }}
    onBack={jest.fn()} onRefresh={jest.fn()} />;
  const screen = await render(show('completed'));
  expect(screen.getByText('已完成')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('怎么复习'));
  expect(screen.getByText('已完成')).toBeTruthy();
  await screen.rerender(show('pending'));
  expect(screen.getByText('待回答')).toBeTruthy();
  await screen.rerender(show('replied'));
  expect(screen.getByText('已完成')).toBeTruthy();
});
