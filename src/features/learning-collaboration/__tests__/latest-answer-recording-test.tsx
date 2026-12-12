import { act, renderHook } from '@testing-library/react-native';
import { latestAnswerMedia, useLatestAnswerRecording } from '../use-latest-answer-recording';
import type { QuestionBankStudyItem } from '@/features/question-bank/types';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
const mockRequest=jest.fn();let mockOwner={accountId:'a',generation:1,status:'active'};
jest.mock('@/features/native-commercial-testflight/commerce-environment.native',()=>({getNativeCommerceEnvironmentState:()=>mockOwner,subscribeNativeCommerceEnvironment:()=>()=>{}}));
jest.mock('../client',()=>({collaborationRequest:(...args:unknown[])=>mockRequest(...args),captureCollaborationOwner:()=>{const owner=mockOwner;return()=>{if(owner!==mockOwner)throw new Error('owner_changed');};}}));
jest.mock('@/features/question-bank/platform/remote-resource-service.native',()=>({clientVisibleSignedResourceUrl:(url:string)=>url}));
const item={dataset:{id:'opi'},card:{id:'q'}} as QuestionBankStudyItem;
const media=(id:string,createdAt:string)=>({id,createdAt,name:'录音',durationMillis:1000,mimeType:'audio/webm'});
const local={id:'local',uri:'blob:local'} as RecordingAsset;
beforeEach(()=>{jest.useFakeTimers();mockRequest.mockReset();mockOwner={accountId:'a',generation:1,status:'active'};});
afterEach(()=>jest.useRealTimers());
it('chooses the newest audio deterministically without mutating the archive or including attachments',()=>{
 const rows=[media('old','2026-01-01'),{...media('attachment','2026-03-01'),durationMillis:0},media('new','2026-02-01')];
 expect(latestAnswerMedia(rows)?.id).toBe('new');expect(rows[0].id).toBe('old');
});
it('local answer wins, and cloud playback signs the existing immutable ID',async()=>{
 mockRequest.mockResolvedValue([media('cloud','2026-02-01')]);
 const view=await renderHook(({recording}:{recording:RecordingAsset|undefined})=>useLatestAnswerRecording(item,recording,true,'session'),{initialProps:{recording:undefined}});
 await act(()=>jest.advanceTimersByTimeAsync(300));const cloud=view.result.current.recording!;expect(cloud.id).toBe('cloud');
 mockRequest.mockResolvedValue({...media('cloud','2026-02-01'),url:'https://test.invalid/audio'});expect((await cloud.resolvePlayback!())?.uri).toBe('https://test.invalid/audio');
 await view.rerender({recording:local});expect(view.result.current.recording).toBe(local);
 mockOwner={accountId:'b',generation:2,status:'active'};await expect(cloud.resolvePlayback!()).rejects.toThrow('owner_changed');
});
it('does not substitute cloud answers in exam or historical sessions',async()=>{
 const view=await renderHook(()=>useLatestAnswerRecording(item,undefined,false,'exam'));
 await act(()=>jest.advanceTimersByTimeAsync(300));expect(mockRequest).not.toHaveBeenCalled();expect(view.result.current.recording).toBeUndefined();
});
