import { queueStudentRecording, flushStudentRecordings, clearTeachingLocalData } from '../recording-archive';
import { ApiClientError } from '@/platform/api-client';
import type { QuestionBankStudyItem } from '@/features/question-bank/types';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
const mockData = new Map<string, string>();
const mockOwner = { accountId: 'student-a', status: 'active', generation: 1 };
const mockRequest = jest.fn();
const mockRetain = jest.fn();
const mockRestore = jest.fn();
const mockDiscard = jest.fn();
const mockSync = jest.fn();
const mockRefresh = jest.fn();
let mockGeneration = 7;
let mockProfile: { role: string; status: string } | null | undefined = { role: 'student', status: 'approved' };
jest.mock('@/platform/storage', () => ({ __esModule: true, default: { getItem: jest.fn(async (key: string) => mockData.get(key) ?? null), setItem: jest.fn(async (key: string, value: string) => { mockData.set(key, value); }), multiSet: jest.fn(async (entries: [string,string][]) => { entries.forEach(([key,value])=>mockData.set(key,value)); }), multiRemove: jest.fn(async (keys:string[]) => keys.forEach(key=>mockData.delete(key))), getAllKeys: jest.fn(async()=>[...mockData.keys()]) } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000001' }));
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({ getNativeCommerceEnvironmentState: () => ({ ...mockOwner }) }));
jest.mock('@/features/sync/learning-sync.native', () => ({ getLearningDataGeneration: async () => mockGeneration, runLearningSync: (...args: unknown[]) => mockSync(...args), captureLearningWriteContext: () => ({ generation: mockOwner.generation }), assertLearningWriteContext: (context: {generation:number}) => { if (context.generation !== mockOwner.generation) throw new Error('account_changed'); } }));
jest.mock('../client', () => ({ collaborationRequest: (...args: unknown[])=>mockRequest(...args), currentTeachingProfile: ()=>mockProfile, refreshTeachingDashboard: (...args:unknown[])=>mockRefresh(...args), teachingProfileKey:(id:string)=>`profile.${id}`, captureCollaborationOwner:()=>{ const generation=mockOwner.generation; return ()=>{if(mockOwner.generation!==generation)throw new Error('account_changed');};} }));
jest.mock('../archive-file',()=>({retainArchiveFile:(...args:unknown[])=>mockRetain(...args),restoreArchiveFile:(...args:unknown[])=>mockRestore(...args),discardArchiveFile:(...args:unknown[])=>mockDiscard(...args)}));
const asset: RecordingAsset = { id:'asset-1',cardId:'q1',sessionId:'s1',uri:'file:///cache/one.m4a',byteSize:900,durationMillis:1200,mimeType:'audio/mp4',format:'m4a',createdAt:'2026-12-01T01:00:00Z',storageKind:'native-file' };
const item = {dataset:{id:'sentences900'},card:{id:'q1'}} as QuestionBankStudyItem;
const settle = async()=>{for(let index=0;index<10;index+=1)await Promise.resolve();};
beforeEach(()=>{jest.clearAllMocks();mockData.clear();mockOwner.accountId='student-a';mockOwner.generation=1;mockGeneration=7;mockProfile={role:'student',status:'approved'};mockSync.mockResolvedValue({});mockRefresh.mockResolvedValue(undefined);mockRetain.mockResolvedValue({...asset,uri:'file:///saved/one.m4a',persistentPath:'saved/one.m4a'});mockRestore.mockImplementation(async value=>value);mockRequest.mockRejectedValue(new Error('offline'));});
test('local commit completes independently of failed upload; fixed learning generation persists for retry',async()=>{
  await queueStudentRecording(asset,item);await settle();await flushStudentRecordings();
  const queue=JSON.parse(mockData.get('icao.teaching.recordings.v1.student-a')!);
  expect(queue).toHaveLength(1);expect(queue[0].dataGeneration).toBe(7);expect(queue[0].asset.uri).toContain('/saved/');expect(mockDiscard).not.toHaveBeenCalled();
});
test('failed local durable copy rejects before reporting successful recording commit',async()=>{
  mockRetain.mockRejectedValue(new Error('disk_full'));
  await expect(queueStudentRecording(asset,item)).rejects.toThrow('disk_full');expect(mockRequest).not.toHaveBeenCalled();expect(mockData.has('icao.teaching.recordings.v1.student-a')).toBe(false);
});
test('switching accounts during file restoration cannot upload old account audio under new credentials',async()=>{
  await queueStudentRecording(asset,item);await settle();await flushStudentRecordings();mockRequest.mockClear();
  mockRestore.mockImplementation(async value=>{mockOwner.accountId='student-b';mockOwner.generation=2;return value;});
  await expect(flushStudentRecordings(true)).rejects.toThrow('account_changed');expect(mockRequest).not.toHaveBeenCalled();expect(JSON.parse(mockData.get('icao.teaching.recordings.v1.student-a')!)).toHaveLength(1);
});

const saved = (id: string, generation: number) => ({ id, dataGeneration: generation, asset: { ...asset, id: `asset-${id}`, uri: `file:///saved/${id}.m4a` }, bankId: 'sentences900', cardId: 'q1' });
const queueKey = 'icao.teaching.recordings.v1.student-a';
test('confirmed remote reset discards only obsolete recordings and continues newer generation uploads', async () => {
  mockData.set(queueKey, JSON.stringify([saved('old',7),saved('new',8)]));
  mockRequest.mockRejectedValueOnce(new ApiClientError('learning_data_generation_changed',409)).mockResolvedValue({id:'new'});
  mockSync.mockImplementation(async()=>{mockGeneration=8;return {};});
  await flushStudentRecordings(true);
  expect(mockSync).toHaveBeenCalledWith('student-a');
  expect(mockRequest).toHaveBeenCalledTimes(2);
  expect(JSON.parse(mockData.get(queueKey)!)).toEqual([]);
  expect(mockData.has('icao.teaching.uploaded.v1.student-a.asset-old')).toBe(false);
  expect(mockData.get('icao.teaching.uploaded.v1.student-a.asset-new')).toBe('new');
});
test.each([new ApiClientError('learning_data_generation_changed',409),new ApiClientError('media_exists',409),new Error('offline')])('retains audio unless a newer generation was confirmed: %s', async error => {
  mockData.set(queueKey,JSON.stringify([saved('old',7)]));mockRequest.mockRejectedValue(error);
  await expect(flushStudentRecordings(true)).rejects.toBe(error);
  expect(JSON.parse(mockData.get(queueKey)!)).toHaveLength(1);expect(mockDiscard).not.toHaveBeenCalled();
  expect(mockSync).toHaveBeenCalledTimes(error instanceof ApiClientError && error.code === 'learning_data_generation_changed' ? 1 : 0);
});
test('clearing during upload cannot recreate queue or uploaded markers', async () => {
  mockData.set(queueKey,JSON.stringify([saved('old',7)]));
  let finish!: (value: unknown)=>void;let started!: ()=>void;
  const entered = new Promise<void>(resolve=>{started=resolve;});
  mockRequest.mockImplementation(()=>{started();return new Promise(resolve=>{finish=resolve;});});
  const pending = flushStudentRecordings(true); await entered;
  await clearTeachingLocalData('student-a');finish({id:'old'});await pending;
  expect(mockData.has(queueKey)).toBe(false);
  expect(mockData.has('icao.teaching.uploaded.v1.student-a.asset-old')).toBe(false);
});
test('first recording persists locally while profile is loading, then uploads once student identity arrives', async () => {
  mockProfile=undefined;
  let finish!: ()=>void;let started!: ()=>void;
  const entered=new Promise<void>(resolve=>{started=resolve;});
  mockRefresh.mockImplementation(()=>{started();return new Promise<void>(resolve=>{finish=resolve;});});
  mockRequest.mockResolvedValue({id:'saved'});
  await queueStudentRecording(asset,item);await entered;
  expect(JSON.parse(mockData.get(queueKey)!)[0].awaitingProfile).toBe(true);
  expect(mockRequest).not.toHaveBeenCalled();
  mockProfile={role:'student',status:'approved'};finish();await flushStudentRecordings(true);
  expect(mockRequest).toHaveBeenCalledTimes(1);expect(JSON.parse(mockData.get(queueKey)!)).toEqual([]);
});
test('unknown profile resolving to a normal account discards only the temporary archive without uploading', async () => {
  mockProfile=undefined;mockRefresh.mockImplementation(async()=>{mockProfile=null;});
  await queueStudentRecording(asset,item);await flushStudentRecordings(true);
  expect(mockRequest).not.toHaveBeenCalled();expect(mockDiscard).toHaveBeenCalled();expect(JSON.parse(mockData.get(queueKey)!)).toEqual([]);
});
test('duplicate callbacks retain one durable copy and one upload identifier', async () => {
  await queueStudentRecording(asset,item);await flushStudentRecordings();
  await queueStudentRecording(asset,item);await flushStudentRecordings();
  expect(mockRetain).toHaveBeenCalledTimes(1);expect(JSON.parse(mockData.get(queueKey)!)).toHaveLength(1);
});
