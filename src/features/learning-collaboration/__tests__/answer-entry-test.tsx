import { createRef } from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AskTeacherButton } from '../StudyCollaboration';
import type { QuestionBankStudyItem } from '@/features/question-bank/types';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
const mockPush=jest.fn(), mockLogin=jest.fn(), mockQueue=jest.fn(), mockCapture=jest.fn();
const mockRefresh = jest.fn();
let mockOwner={accountId:'member',generation:1,status:'active'};
let mockDashboard:any={profile:null,relations:[]};
jest.mock('@/components/navigation/useAppRouter',()=>({useAppRouter:()=>({push:mockPush})}));
jest.mock('@/features/auth/use-login-entry',()=>({useLoginEntry:()=>mockLogin}));
jest.mock('@/features/native-commercial-testflight/commerce-environment.native',()=>({getNativeCommerceEnvironmentState:()=>mockOwner,subscribeNativeCommerceEnvironment:()=>()=>{}}));
jest.mock('../client',()=>({useTeachingDashboard:()=>({dashboard:mockDashboard,refresh:mockRefresh}),captureCollaborationOwner:()=>()=>{},collaborationRequest:jest.fn()}));
jest.mock('../recording-archive',()=>({queueStudentRecording:(...args:unknown[])=>mockQueue(...args),flushStudentRecordings:async()=>{}}));
jest.mock('../question-state',()=>({captureCollaborationQuestion:(...args:unknown[])=>mockCapture(...args)}));
jest.mock('../SharedQuestionView',()=>({SharedQuestionView:()=>null}));
jest.mock('../AudioMessageComposer',()=>({AudioMessageComposer:()=>null}));
const item={id:'opi:q',dataset:{id:'opi'},card:{id:'q'}} as QuestionBankStudyItem;
beforeEach(()=>{jest.clearAllMocks();mockOwner={accountId:'member',generation:1,status:'active'};mockDashboard={profile:null,relations:[]};mockCapture.mockResolvedValue({});});
it('shows 答疑 to a nonstudent and opens the existing application directly without uploading',async()=>{
 const screen=await render(<AskTeacherButton item={item}/>);await fireEvent.press(screen.getByLabelText('答疑'));
 expect(mockPush).toHaveBeenCalledWith('/teaching?view=account');expect(mockQueue).not.toHaveBeenCalled();expect(mockCapture).not.toHaveBeenCalled();
});
it('sends guests through the existing login continuation',async()=>{
 mockOwner={...mockOwner,accountId:'',status:'guest'};const screen=await render(<AskTeacherButton item={item}/>);await fireEvent.press(screen.getByLabelText('答疑'));
 expect(mockLogin).toHaveBeenCalledWith('/teaching?view=account');
});
it.each(['pending','rejected'])('keeps the %s application status in the existing application screen',async(status)=>{
 mockDashboard={profile:{role:'student',status},relations:[]};const screen=await render(<AskTeacherButton item={item}/>);await fireEvent.press(screen.getByLabelText('答疑'));expect(mockPush).toHaveBeenCalledWith('/teaching?view=account');
});
it('does not ask an approved teacher to apply as a student',async()=>{
 mockDashboard={profile:{role:'teacher',status:'approved'},relations:[]};const screen=await render(<AskTeacherButton item={item}/>);await fireEvent.press(screen.getByLabelText('答疑'));expect(mockPush).toHaveBeenCalledWith('/teaching?view=questions');
});
it('keeps an approved unassigned student from submitting and explains the missing teacher',async()=>{
 mockDashboard={profile:{role:'student',status:'approved'},relations:[]};const screen=await render(<AskTeacherButton item={item}/>);await fireEvent.press(screen.getByLabelText('答疑'));expect(screen.getByText('尚未分配老师，请联系管理员。')).toBeTruthy();expect(mockCapture).not.toHaveBeenCalled();
});
it('captures the current question for an assigned approved student',async()=>{
 mockDashboard={profile:{role:'student',status:'approved'},relations:[{teacherId:'t',name:'老师'}]};const screen=await render(<AskTeacherButton item={item}/>);await fireEvent.press(screen.getByLabelText('答疑'));await waitFor(()=>expect(mockCapture).toHaveBeenCalledWith(item,undefined,undefined));
 expect(screen.getByText('同时分享本题的作答、录音、标签、高亮和笔记。')).toBeTruthy();
 expect(screen.getByText('接收老师：老师')).toBeTruthy();
 expect(screen.getByLabelText('关闭答疑')).toBeTruthy();
 await fireEvent.press(screen.getByLabelText('关闭答疑'));
});
it('opens from the study menu with the latest question, answer and recording', async () => {
  mockDashboard = { profile: { role: 'student', status: 'approved' }, relations: [{ teacherId: 't', name: '老师' }] };
  const triggerRef = createRef<() => void>();
  const view = await render(<AskTeacherButton item={item} triggerRef={triggerRef} />);
  expect(view.queryByLabelText('答疑')).toBeNull();
  const next = { ...item, id: 'opi:next' };
  const recording = { id: 'latest' } as RecordingAsset;
  await view.rerender(<AskTeacherButton item={next} triggerRef={triggerRef} answerText="my answer" recording={recording} />);
  await act(async () => { triggerRef.current?.(); });
  await waitFor(() => expect(mockCapture).toHaveBeenCalledWith(next, 'my answer', undefined));
  expect(mockQueue).toHaveBeenCalledWith(recording, next);
  expect(view.getByLabelText('关闭答疑')).toBeTruthy();
});

it('prepares from the refreshed dashboard on the first retry', async () => {
  mockDashboard = null;
  mockRefresh.mockImplementationOnce(async () => {
    mockDashboard = { profile: { role: 'student', status: 'approved' }, relations: [{ teacherId: 't', name: '新老师' }] };
  });
  const view = await render(<AskTeacherButton item={item} />);
  await fireEvent.press(view.getByLabelText('答疑'));
  await fireEvent.press(view.getByText('重试'));
  expect(await view.findByText('接收老师：新老师')).toBeTruthy();
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  expect(mockCapture).toHaveBeenCalledTimes(1);
});

it.each(['close', 'switch'])('abandons a delayed retry on %s', async action => {
  mockDashboard = null;
  let resolve!: () => void;
  mockRefresh.mockReturnValueOnce(new Promise<void>(done => { resolve = done; }));
  const view = await render(<AskTeacherButton item={item} />);
  await fireEvent.press(view.getByLabelText('答疑'));
  await fireEvent.press(view.getByText('重试'));
  if (action === 'close') await fireEvent.press(view.getByLabelText('关闭答疑'));
  else await view.rerender(<AskTeacherButton item={{ ...item, id: 'opi:next' }} />);
  mockDashboard = { profile: { role: 'student', status: 'approved' }, relations: [{ teacherId: 't', name: '老师' }] };
  await act(async () => { resolve(); });
  expect(mockCapture).not.toHaveBeenCalled();
  expect(view.queryByLabelText('关闭答疑')).toBeNull();
});
