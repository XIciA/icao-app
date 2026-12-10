import { runLearningSync, getLearningDataGeneration, captureLearningWriteContext, assertLearningWriteContext } from '@/features/sync/learning-sync.native';
import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import Storage from '@/platform/storage';
import { ApiClientError } from '@/platform/api-client';
import type { TeachingProfile, CollaborationMedia } from '@icao/contracts/learning-collaboration';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import type { QuestionBankStudyItem } from '@/features/question-bank/types';
import { getNativeCommerceEnvironmentState } from '@/features/native-commercial-testflight/commerce-environment.native';
import { collaborationRequest, currentTeachingProfile, refreshTeachingDashboard, teachingProfileKey, captureCollaborationOwner } from './client';
import { retainArchiveFile, restoreArchiveFile, discardArchiveFile } from './archive-file';

type PendingRecording = { awaitingProfile?: boolean; dataGeneration: number; id: string; asset: RecordingAsset; bankId: string; cardId: string };
const prefix = 'icao.teaching.recordings.v1.';
const uploadedPrefix = 'icao.teaching.uploaded.v1.';
let writes: Promise<unknown> = Promise.resolve();
const clearEpochs = new Map<string, number>();
const clearEpoch = (uid: string) => clearEpochs.get(uid) ?? 0;
function local<T>(action: () => Promise<T>) { const operation = writes.catch(() => undefined).then(action); writes = operation; return operation; }
const readQueue = async (uid: string): Promise<PendingRecording[]> => JSON.parse(await Storage.getItem(prefix + uid) ?? '[]');
export async function queueStudentRecording(recording: RecordingAsset, item: QuestionBankStudyItem): Promise<void> {
  const owner = getNativeCommerceEnvironmentState();
  if (!owner.accountId || owner.status !== 'active') return;
  const epoch = clearEpoch(owner.accountId);
  await local(async () => {
    if (epoch !== clearEpoch(owner.accountId!)) throw new Error('learning_owner_or_generation_changed');
    const current = currentTeachingProfile();
    const cached = current === undefined ? await Storage.getItem(teachingProfileKey(owner.accountId!)) : null;
    const profile = current === undefined && cached !== null ? JSON.parse(cached) as TeachingProfile | null : current;
    // Unknown identity must not lose the first answer while dashboard loading is in flight.
    // Keep a local-only copy; upload is permitted only after an approved student is known.
    if (profile !== undefined && (profile?.role !== 'student' || profile.status !== 'approved')) return;
    if (getNativeCommerceEnvironmentState().generation !== owner.generation) throw new Error('账号已切换');
    if (await Storage.getItem(`${uploadedPrefix}${owner.accountId}.${recording.id}`)) return;
    const queue = await readQueue(owner.accountId!);
    if (queue.some(row => row.asset.id === recording.id)) return;
    const context = captureLearningWriteContext();
    const dataGeneration = await getLearningDataGeneration();
    const id = Crypto.randomUUID();
    const asset = await retainArchiveFile(recording, id);
    try {
      assertLearningWriteContext(context);
      if (epoch !== clearEpoch(owner.accountId!)) throw new Error('learning_owner_or_generation_changed');
      if (getNativeCommerceEnvironmentState().generation !== owner.generation) throw new Error('账号已切换');
      await Storage.setItem(prefix + owner.accountId, JSON.stringify([...queue, { id, dataGeneration, awaitingProfile: profile === undefined, asset, bankId: item.dataset.id, cardId: item.card.id }]));
    } catch (error) { await discardArchiveFile(asset); throw error; }
  });
  // Local commit is complete. Upload never occupies the recording or UI promise.
  void flushStudentRecordings().catch(() => undefined);
}
export async function uploadCollaborationAudio(asset: RecordingAsset, id: string = Crypto.randomUUID(), context?: { bankId: string; cardId: string; dataGeneration?: number }): Promise<CollaborationMedia> {
  const assertOwner = captureCollaborationOwner();
  const data = new FormData();
  const dataGeneration = context?.dataGeneration ?? await getLearningDataGeneration();
  data.append('payload', JSON.stringify({ id, dataGeneration, name: `录音.${asset.format}`, durationMillis: asset.durationMillis, ...context }));
  if (Platform.OS === 'web') data.append('audio', await (await fetch(asset.uri)).blob(), `recording.${asset.format}`);
  else data.append('audio', { uri: asset.uri, name: `recording.${asset.format}`, type: asset.mimeType } as unknown as Blob);
  assertOwner();
  return collaborationRequest<CollaborationMedia>('/media', { method: 'POST', body: data });
}
let running: { uid: string; generation: number; operation: Promise<void> } | undefined;
export async function flushStudentRecordings(strict = false): Promise<void> {
  const owner = getNativeCommerceEnvironmentState();
  if (!owner.accountId || owner.status !== 'active') return;
  const assertOwner = captureCollaborationOwner();
  if (running?.uid === owner.accountId && running.generation === owner.generation) {
    try { await running.operation; } catch (error) { if (strict) throw error; return; }
    assertOwner();
    if (strict && (await readQueue(owner.accountId)).length) throw new Error('录音尚未上传完成，请联网后重试');
    return;
  }
  const uid = owner.accountId;
  const epoch = clearEpoch(uid);
  const current = () => getNativeCommerceEnvironmentState().generation === owner.generation && clearEpoch(uid) === epoch;
  const removePending = async (predicate: (row: PendingRecording) => boolean) => local(async () => {
    assertOwner(); if (!current()) return;
    const queue = await readQueue(uid);
    const removed = queue.filter(predicate);
    await Storage.setItem(prefix + uid, JSON.stringify(queue.filter(row => !predicate(row))));
    for (const row of removed) await discardArchiveFile(row.asset);
  });
  const operation = (async () => {
    while (current()) {
      const next = await local(async () => (await readQueue(uid))[0]);
      if (!next || !current()) return;
      if (next.awaitingProfile) {
        await refreshTeachingDashboard(); assertOwner(); if (!current()) return;
        const profile = currentTeachingProfile();
        if (profile === undefined) throw new Error('teaching_profile_pending');
        if (profile?.role !== 'student' || profile.status !== 'approved') {
          await removePending(row => row.id === next.id); continue;
        }
      }
      const asset = await restoreArchiveFile(next.asset);
      assertOwner(); if (!current()) return;
      try {
        await uploadCollaborationAudio(asset, next.id, { bankId: next.bankId, cardId: next.cardId, dataGeneration: next.dataGeneration });
      } catch (error) {
        if (!(error instanceof ApiClientError) || error.status !== 409 || error.code !== 'learning_data_generation_changed') throw error;
        // Only an explicit server reset, confirmed by normal sync, may discard old work.
        // This runs in the background and never occupies recording/UI commit promises.
        await runLearningSync(uid); assertOwner(); if (!current()) return;
        const generation = await getLearningDataGeneration();
        if (generation <= next.dataGeneration) throw error;
        await removePending(row => row.dataGeneration < generation);
        continue;
      }
      // Clearing while HTTP is in flight must not resurrect the queue or upload marker.
      await local(async () => {
        assertOwner(); if (!current()) return;
        const queue = await readQueue(uid);
        if (!queue.some(row => row.id === next.id)) return;
        await Storage.multiSet([[`${uploadedPrefix}${uid}.${next.asset.id}`, next.id], [prefix + uid, JSON.stringify(queue.filter(row => row.id !== next.id))]]);
      });
      await discardArchiveFile(next.asset);
    }
  })();
  running = { uid, generation: owner.generation, operation };
  try { await operation; } catch (error) { if (strict) throw error; } finally { if (running?.operation === operation) running = undefined; }
}
export async function clearTeachingLocalData(accountId: string) {
  clearEpochs.set(accountId, clearEpoch(accountId) + 1);
  await local(async () => { for (const row of await readQueue(accountId)) await discardArchiveFile(row.asset); const keys = (await Storage.getAllKeys()).filter(key => key.startsWith(`${uploadedPrefix}${accountId}.`)); await Storage.multiRemove([prefix + accountId, teachingProfileKey(accountId), ...keys]); });
}

export function teachingAttachmentErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 400 || error.status === 415) {
      return '附件格式不支持或文件已损坏。请选择 JPG、PNG、WebP、PDF、TXT、DOCX、XLSX 或 ZIP。语音请使用“录音”。';
    }
    if (error.status === 413) return '附件不能超过 32 MB';
    if (error.status === 401 || error.status === 403) return '当前账号无法上传附件，请刷新教学页面后重试。';
    return '附件上传失败，请稍后重试。';
  }
  return error instanceof Error && error.message === '附件不能超过 32 MB'
    ? error.message
    : '附件上传失败，请稍后重试。';
}

export async function uploadTeachingFile(file:File,id:string):Promise<CollaborationMedia>{
 const assertOwner=captureCollaborationOwner();const dataGeneration=await getLearningDataGeneration();assertOwner();
 const form=new FormData();form.append('payload',JSON.stringify({id,name:file.name,durationMillis:0,dataGeneration}));form.append('audio',file,file.name);
 return collaborationRequest<CollaborationMedia>('/media',{method:'POST',body:form});
}

export async function uploadTeachingAttachment(file:{uri:string;name:string;mimeType:string},id:string):Promise<CollaborationMedia>{
 const assertOwner=captureCollaborationOwner();const dataGeneration=await getLearningDataGeneration();assertOwner();
 const form=new FormData();form.append('payload',JSON.stringify({id,name:file.name,durationMillis:0,dataGeneration}));
 form.append('audio',{uri:file.uri,name:file.name,type:file.mimeType} as unknown as Blob);
 return collaborationRequest<CollaborationMedia>('/media',{method:'POST',body:form});
}
