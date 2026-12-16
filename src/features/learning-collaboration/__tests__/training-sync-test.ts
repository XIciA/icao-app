import { teachingTrainingCounts } from '@icao/contracts/learning-collaboration';
import {saveSession,readSessions,makeRound} from '@/features/content/training/sessions';
import {trainingTopics} from '@/features/content/training/catalog';
import { flushPendingTraining, syncTrainingProgress, getTrainingSharing, setTrainingSharing } from '../training-sync';
import { clearTrainingProgress, pendingTrainingSync, readTrainingProgress, saveTrainingMark, subscribeTrainingUpdates } from '@/features/content/training/progress';
import Storage from '@/platform/storage';

let mockOwner = {accountId:'student',generation:1,status:'active'};
const mockRequest=jest.fn();
const mockRefresh=jest.fn(async()=>{});
jest.mock('@/features/native-commercial-testflight/commerce-environment.native',()=>({getNativeCommerceEnvironmentState:()=>mockOwner}));
jest.mock('@/features/sync/learning-sync.native',()=>({
  captureLearningWriteContext:jest.fn(),assertLearningWriteContext:jest.fn(),getLearningDataGeneration:async()=>2,
}));
jest.mock('../client',()=>({
  captureCollaborationOwner:()=>{
    const owner=mockOwner;
    return ()=>{if(mockOwner!==owner)throw new Error('request_aborted');};
  },
  collaborationRequest:(...args:unknown[])=>mockRequest(...args),
  refreshTeachingDashboard:()=>mockRefresh(),
}));
jest.mock('@/platform/storage',()=>{
  const values = new Map<string,string>();
  return {__esModule:true,default:{
    getItem:async(k:string)=>values.get(k)??null,
    setItem:async(k:string,value:string)=>{values.set(k,value);},
    removeItem:async(k:string)=>{values.delete(k);},
  }};
});
const owner='student';
beforeEach(async()=>{
  mockOwner={accountId:owner,generation:mockOwner.generation+1,status:'active'};
  mockRequest.mockReset();
  mockRefresh.mockClear();
  await clearTrainingProgress(owner);
});
it('T06 retries offline progress and combines newer local or remote marks without discarding prior work',async()=>{
  const listener=jest.fn();
  const unsubscribe=subscribeTrainingUpdates(listener);
  const marks=await saveTrainingMark(owner,'runway-0',false);
  expect(listener).toHaveBeenCalledWith(owner);
  unsubscribe();
  mockRequest.mockRejectedValueOnce(new Error('offline'));
  await expect(flushPendingTraining(owner)).rejects.toThrow('offline');
  expect(await pendingTrainingSync(owner)).toBe(true);
  const extra={'phrases-1':{understood:true,updatedAt:new Date().toISOString()}};
  mockRequest.mockResolvedValueOnce({marks:{...marks,...extra},refresh:true});
  expect(await flushPendingTraining(owner)).toEqual({...marks,...extra});
  expect(mockRequest).toHaveBeenCalledWith('/training/sync',{method:'POST',body:{accountId:owner,dataGeneration:2,marks}});
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  await flushPendingTraining(owner);
  expect(mockRequest).toHaveBeenCalledTimes(2);
  expect(await pendingTrainingSync(owner)).toBe(false);
});
it('T06 preserves edits made while a pull is in flight',async()=>{
  const marks=await saveTrainingMark(owner,'runway-0',true);
  mockRequest.mockImplementationOnce(async()=>{
    await saveTrainingMark(owner,'runway-0',false);
    return {marks};
  });
  expect((await syncTrainingProgress(owner))['runway-0']!.understood).toBe(false);
  expect(await pendingTrainingSync(owner)).toBe(true);
});
it.each(['logout','clear'])('T06 ignores an in-flight response after %s',async action=>{
  await Storage.setItem('icao.training.v1.student.sessions','saved');
  mockRequest.mockImplementationOnce(async()=>{
    if(action==='logout') mockOwner={accountId:'other',generation:10,status:'active'};
    else await clearTrainingProgress(owner);
    return {marks:{'runway-0':{understood:true,updatedAt:new Date().toISOString()}}};
  });
  await expect(syncTrainingProgress(owner)).rejects.toThrow('request_aborted');
  expect(await readTrainingProgress(owner)).toEqual({});
  expect(await readTrainingProgress('other')).toEqual({});
  if(action==='clear') expect(await Storage.getItem('icao.training.v1.student.sessions')).toBeNull();
  else await expect(syncTrainingProgress(owner)).rejects.toThrow('request_aborted');
});
it('T07 reads and revokes training consent separately from general sharing',async()=>{
  const value={enabled:false,teacherId:'teacher',topics:[]};
  mockRequest.mockResolvedValue(value);
  expect(await getTrainingSharing()).toEqual(value);
  expect(mockRequest).toHaveBeenCalledWith('/training/sharing');
  await setTrainingSharing('teacher',false);
  expect(mockRequest).toHaveBeenCalledWith('/training/sharing',{method:'POST',body:{teacherId:'teacher',enabled:false}});
  await getTrainingSharing('student');
  expect(mockRequest).toHaveBeenCalledWith('/training/sharing?studentId=student');
});

it('T06 serializes local clearing against round saves, prevents stale continuations and keeps other users untouched',async()=>{
  const round=makeRound(trainingTopics[0],{},'顺序');
  await saveSession('other','frequency',round);
  const saving=saveSession(owner,'frequency',round);
  const clearing=clearTrainingProgress(owner);
  await expect(saving).rejects.toThrow('training_reset');
  await clearing;
  expect(await readSessions(owner)).toEqual({});
  expect(await readSessions('other')).toEqual({frequency:round});
});

it('T08 every assignable topic and item exists both in the client catalog and sync contract',()=>{
  expect(trainingTopics.map(t=>t.id)).toEqual(Object.keys(teachingTrainingCounts));
  for (const topic of trainingTopics) {
    expect(topic.items.map(item=>item.id)).toEqual(Array.from({length:teachingTrainingCounts[topic.id]},(_,i)=>topic.id+'-'+i));
  }
});
