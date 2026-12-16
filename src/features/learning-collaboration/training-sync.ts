import { trainingResetEpoch } from '@/features/content/training/training-storage';
import type { TeachingTrainingSharing } from '@icao/contracts/learning-collaboration';
import {
  readTrainingProgress, mergeTrainingProgress, pendingTrainingSync, type TrainingProgress,
} from '@/features/content/training/progress';
import { getNativeCommerceEnvironmentState } from '@/features/native-commercial-testflight/commerce-environment.native';
import { captureLearningWriteContext, assertLearningWriteContext, getLearningDataGeneration } from '@/features/sync/learning-sync.native';
import { captureCollaborationOwner, collaborationRequest, refreshTeachingDashboard } from './client';

const requests = new Map<string, Promise<TrainingProgress>>();

export function syncTrainingProgress(owner:string):Promise<TrainingProgress> {
  return synchronize(owner,false);
}
export function flushPendingTraining(owner:string) {
  return synchronize(owner,true);
}

async function synchronize(owner:string, onlyPending:boolean) {
  const active=getNativeCommerceEnvironmentState();
  if (!owner || active.status!=='active' || active.accountId!==owner) throw new Error('request_aborted');
  const epoch=trainingResetEpoch(owner);
  const key=owner+':'+active.generation+':'+epoch;
  const context=captureLearningWriteContext(owner);
  const checkOwner=captureCollaborationOwner();
  function check() {
    checkOwner();
    assertLearningWriteContext(context);
    if (epoch!==trainingResetEpoch(owner)) throw new Error('request_aborted');
  }
  // Serialize network requests without blocking local writes. Following saves will
  // flush the latest state, including late marks that landed during this round-trip.
  const request=(requests.get(key)??Promise.resolve()).catch(()=>undefined).then(async ()=>{
    check();
    if (onlyPending && !await pendingTrainingSync(owner)) return readTrainingProgress(owner);
    const dataGeneration=await getLearningDataGeneration();
    const marks=await readTrainingProgress(owner);
    check();
    const result=await collaborationRequest<{marks:TrainingProgress;refresh:boolean}>('/training/sync',{
      method:'POST',body:{accountId:owner,dataGeneration,marks},
    });
    check();
    const merged=await mergeTrainingProgress(owner,result.marks,check);
    check();
    if (result.refresh) void refreshTeachingDashboard().catch(()=>undefined);
    return merged;
  });
  requests.set(key,request);
  try {return await request;}
  finally {if (requests.get(key)===request) requests.delete(key);}
}

export async function getTrainingSharing(studentId?:string):Promise<TeachingTrainingSharing> {
  const check=captureCollaborationOwner();
  check();
  const result=await collaborationRequest<TeachingTrainingSharing>(
    '/training/sharing'+(studentId?'?studentId='+encodeURIComponent(studentId):''));
  check();
  return result;
}

export async function setTrainingSharing(teacherId:string,enabled:boolean):Promise<TeachingTrainingSharing> {
  const check=captureCollaborationOwner();
  check();
  const result=await collaborationRequest<TeachingTrainingSharing>('/training/sharing',{
    method:'POST',body:{teacherId, enabled},
  });
  check();
  return result;
}
