import Storage from '@/platform/storage';
import { Platform } from 'react-native';
import type { RecordingAsset } from '../recording/types';
import type { LearningRecord } from '../types';
import { captureStudyReview, getStudyReview } from '../lib/study-review.native';

export const LEARNING_RECORDS_KEY = 'icao.learning.v1.records';
export const RECORDING_DETAIL_PREFIX = `${LEARNING_RECORDS_KEY}.recordings.`;
export const recordingDetailKey = (id: string) => `${RECORDING_DETAIL_PREFIX}${id}`;
const aiDetailKey = (id: string) => `${LEARNING_RECORDS_KEY}.ai.${id}`;
const detailKey = (id: string) => `${LEARNING_RECORDS_KEY}.review.${id}`;
const deletedKey = (id: string) => `${LEARNING_RECORDS_KEY}.deleted.${id}`;
const deletedSessionKey = (id: string) => `${LEARNING_RECORDS_KEY}.deleted-session.${id}`;
let writeQueue = Promise.resolve();
const listeners = new Set<() => void>();
let notificationBatchDepth = 0;
let notificationPending = false;
function notifyRecords() {
  if (notificationBatchDepth) { notificationPending = true; return; }
  for (const listener of listeners) { try { listener(); } catch { /* Observers cannot prevent a saved record. */ } }
}
/** Batch a durable pulled page, never the network request or the whole restoration. */
export async function batchLearningRecordNotifications<T>(operation: () => Promise<T>): Promise<T> {
  notificationBatchDepth += 1;
  try { return await operation(); }
  finally {
    notificationBatchDepth -= 1;
    if (!notificationBatchDepth && notificationPending) { notificationPending = false; notifyRecords(); }
  }
}

export function subscribeLearningRecords(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function queued<T>(operation: () => Promise<T>): Promise<T> {
  const result = writeQueue.catch(() => undefined).then(operation).then((value) => {
    notifyRecords();
    return value;
  });
  writeQueue = result.then(() => undefined, () => undefined);
  return result;
}

async function readSummaries(): Promise<LearningRecord[]> {
  const raw = await Storage.getItem(LEARNING_RECORDS_KEY);
  if (!raw) return [];
  const records = JSON.parse(raw) as unknown;
  if (!Array.isArray(records)) throw new Error('learning_records_invalid');
  return records as LearningRecord[];
}

async function withDetail(record: LearningRecord): Promise<LearningRecord> {
  let result = record;
  if (record.studyReviewSaved) {
    const raw = await Storage.getItem(detailKey(record.id));
    if (!raw) throw new Error('study_review_missing');
    result = { ...result, studyReview: JSON.parse(raw) } as LearningRecord;
    if (!getStudyReview(result)) throw new Error('study_review_invalid');
  }
  if (record.aiResultSaved) {
    const raw = await Storage.getItem(aiDetailKey(record.id));
    if (!raw) throw new Error('study_feedback_missing');
    result = { ...result, aiResult: JSON.parse(raw) } as LearningRecord;
  }
  return result;
}

export async function getLearningRecords(options: { includeDetails?: boolean } = {}) {
  await writeQueue;
  const records = await readSummaries();
  return options.includeDetails ? Promise.all(records.map(withDetail)) : records;
}

export async function getLearningRecordPage(offset = 0, limit = 20, filter?: 'mock_exam') {
  // Filter before paging: a recent page may only contain ordinary sessions.
  const records = (await getLearningRecords()).filter(record =>
    filter ? record.recordType === filter : record.recordType !== 'ai_result');
  const start = Math.max(0, offset);
  const count = Math.max(1, Math.floor(limit));
  return { records: records.slice(start, start + count), hasMore: start + count < records.length };
}

export async function loadLearningRecordReview(record: LearningRecord): Promise<LearningRecord> {
  await writeQueue;
  if (await Storage.getItem(deletedKey(record.id))) throw new Error('learning_record_deleted');
  const records = await readSummaries();
  const current = records.find((candidate) => candidate.id === record.id);
  if (!current) throw new Error('learning_record_missing');
  const saved = await withDetail(current);
  const review = getStudyReview(saved);
  if (!review) throw new Error('study_review_missing');
  const studyFeedback: NonNullable<LearningRecord['studyFeedback']> = {};
  for (const result of records) {
    if (result.recordType !== 'ai_result' || result.sessionId !== current.sessionId) continue;
    const { aiResult } = await withDetail(result);
    if (!aiResult) continue;
    const item = review.items.find((entry) => aiResult.itemId
      ? entry.id === aiResult.itemId : entry.card.id === result.cardId);
    if (item) studyFeedback[item.id] = aiResult;
  }
  return { ...saved, studyFeedback };
}

/** Recovery reads only its existing attempt row; a deleted result cannot become a new row. */
export async function loadLearningAiRecord(recordId: string): Promise<LearningRecord | undefined> {
  await writeQueue;
  if (await Storage.getItem(deletedKey(recordId))) return undefined;
  const record = (await readSummaries()).find(item => item.id === recordId && item.recordType === 'ai_result');
  if (!record || (record.sessionId && await Storage.getItem(deletedSessionKey(record.sessionId)))) return undefined;
  return withDetail(record);
}

type CommitRecord = (entries: [string, string][]) => Promise<void>;
async function writeLearningRecord(record: LearningRecord, assertCurrent: () => void, commit: CommitRecord = entries => Storage.multiSet(entries)): Promise<boolean> {
  assertCurrent();
  if (await Storage.getItem(deletedKey(record.id))
    || (record.sessionId && await Storage.getItem(deletedSessionKey(record.sessionId)))) return false;
  const records = await readSummaries();
  if (record.sourceUnavailable) {
    await Storage.multiRemove([detailKey(record.id), aiDetailKey(record.id)]);
    assertCurrent();
  }
  // Feedback is derived from separately owned per-attempt AI data on read.
  const { studyFeedback: _feedback, ...clean } = record;
  const review = clean.studyReview
    ? captureStudyReview(clean.studyReview.items, clean.studyReview.states, clean.studyReview.answers) : undefined;
  if (clean.studyReview && !getStudyReview({ ...clean, studyReview: review })) throw new Error('study_review_invalid');
  const summary: LearningRecord = { ...clean, studyReview: undefined, aiResult: undefined, ...(review ? { studyReviewSaved: true } : {}), ...(clean.aiResult ? { aiResultSaved: true } : {}) };
  const next = [summary, ...records.filter((item) => item.id !== record.id)]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  assertCurrent();
  // expo-sqlite's multiSet commits the detail and index in one transaction.
  await commit([
    ...(review ? [[detailKey(record.id), JSON.stringify(review)] as [string, string]] : []),
    ...(clean.aiResult ? [[aiDetailKey(record.id), JSON.stringify(clean.aiResult)] as [string, string]] : []),
    [LEARNING_RECORDS_KEY, JSON.stringify(next)],
  ]);
  return true;
}

export async function upsertLearningRecord(record: LearningRecord, assertCurrent: () => void = () => undefined, commit?: CommitRecord) {
  return queued(async () => { await writeLearningRecord(record, assertCurrent, commit); });
}

async function readRecordings(recordId: string): Promise<Record<string, RecordingAsset>> {
  if (Platform.OS === 'web') return {};
  const raw = await Storage.getItem(recordingDetailKey(recordId));
  if (!raw) return {};
  const { recordingRepository } = require('../recording/recording-repository') as typeof import('../recording/recording-repository');
  const references = JSON.parse(raw) as Record<string, Omit<RecordingAsset, 'uri'>>;
  return Object.fromEntries(Object.entries(references).flatMap(([id, reference]) => {
    const asset = recordingRepository.restoreSaved(reference);
    return asset ? [[id, asset]] : [];
  }));
}

async function discardRecordings(assets: RecordingAsset[]) {
  if (!assets.length) return;
  const { recordingRepository } = require('../recording/recording-repository') as typeof import('../recording/recording-repository');
  assets.forEach(asset => recordingRepository.discard(asset));
}

/** Audio references stay in this device's workspace, outside cloud record payloads. */
export async function loadLearningRecordRecordings(recordId: string): Promise<Record<string, RecordingAsset>> {
  await writeQueue;
  if (await Storage.getItem(deletedKey(recordId))) return {};
  return readRecordings(recordId);
}

export async function saveLearningRecordRecordings(
  recordId: string,
  recordings: Record<string, RecordingAsset>,
  assertCurrent: () => void,
  requireRecord = false,
): Promise<Record<string, RecordingAsset>> {
  if (Platform.OS === 'web') return recordings;
  return queued(async () => {
    assertCurrent();
    if (await Storage.getItem(deletedKey(recordId))) throw new Error('learning_record_deleted');
    if (requireRecord && !(await readSummaries()).some(record => record.id === recordId)) throw new Error('learning_record_missing');
    const previous = await readRecordings(recordId);
    const { recordingRepository } = require('../recording/recording-repository') as typeof import('../recording/recording-repository');
    const next: Record<string, RecordingAsset> = {};
    const copied: RecordingAsset[] = [];
    try {
      for (const [id, asset] of Object.entries(recordings)) {
        const retained = recordingRepository.retainForRecord(asset, recordId);
        next[id] = retained;
        if (retained.persistentPath !== asset.persistentPath) copied.push(retained);
      }
      assertCurrent();
      await Storage.setItem(recordingDetailKey(recordId), JSON.stringify(Object.fromEntries(
        Object.entries(next).map(([id, { uri: _uri, ...reference }]) => [id, reference]),
      )));
    } catch (error) {
      copied.forEach(asset => recordingRepository.discard(asset));
      throw error;
    }
    const retainedPaths = new Set(Object.values(next).map(asset => asset.persistentPath));
    Object.values(previous).forEach(asset => {
      if (!retainedPaths.has(asset.persistentPath)) recordingRepository.discard(asset);
    });
    return next;
  });
}

/** Compare and update the pending operation inside the same history write queue. */
export async function updatePendingLearningAiRecord(
  recordId: string,
  operationId: string,
  update: (record: LearningRecord) => LearningRecord,
  assertCurrent: () => void,
): Promise<LearningRecord | undefined> {
  return queued(async () => {
    assertCurrent();
    const current = (await readSummaries()).find(record => record.id === recordId && record.recordType === 'ai_result');
    if (!current || current.aiOperation?.status !== 'pending' || current.aiOperation.operationId !== operationId) return undefined;
    if (await Storage.getItem(deletedKey(recordId)) || (current.sessionId && await Storage.getItem(deletedSessionKey(current.sessionId)))) return undefined;
    const next = update(await withDetail(current));
    if (next.id !== recordId || next.recordType !== 'ai_result' || next.sessionId !== current.sessionId || next.aiOperation?.operationId !== operationId) throw new Error('ai_recovery_identity_changed');
    return await writeLearningRecord(next, assertCurrent) ? next : undefined;
  });
}

export async function deleteLearningRecord(recordId: string, descriptor?: Pick<LearningRecord, 'recordType' | 'sessionId'>, commit?: (entries: [string, string][], removed: LearningRecord[]) => Promise<void>) {
  return queued(async () => {
    const records = await readSummaries();
    const record = records.find((item) => item.id === recordId) ?? descriptor;
    const sessionId = record?.recordType !== 'ai_result' ? record?.sessionId : undefined;
    const removed = records.filter((item) => item.id === recordId || (sessionId && item.sessionId === sessionId));
    const ids = new Set([recordId, ...removed.map((item) => item.id)]);
    const recordings = await Promise.all(Array.from(ids, readRecordings));
    const entries: [string, string][] = [
      [LEARNING_RECORDS_KEY, JSON.stringify(records.filter((item) => !ids.has(item.id)))],
      ...Array.from(ids, (id) => [deletedKey(id), '1'] as [string, string]),
      ...(sessionId ? [[deletedSessionKey(sessionId), '1'] as [string, string]] : []),
    ];
    if (commit) await commit(entries, removed);
    else await Storage.multiSet(entries);
    await Storage.multiRemove(Array.from(ids).flatMap((id) => [detailKey(id), aiDetailKey(id), recordingDetailKey(id)]));
    await discardRecordings(recordings.flatMap(Object.values));
  });
}

export async function clearLearningRecords({ preserveRecordingFiles = false } = {}) {
  return queued(async () => {
    const keys = (await Storage.getAllKeys()).filter((key) => key === LEARNING_RECORDS_KEY || key.startsWith(`${LEARNING_RECORDS_KEY}.`));
    const recordings = preserveRecordingFiles ? [] : await Promise.all(keys.filter(key => key.startsWith(RECORDING_DETAIL_PREFIX))
      .map(key => readRecordings(key.slice(RECORDING_DETAIL_PREFIX.length))));
    if (keys.length) await Storage.multiRemove(keys);
    await discardRecordings(recordings.flatMap(Object.values));
  });
}

export async function clearAiResultRecords() {
  return queued(async () => {
    const records = await readSummaries();
    const removed = records.filter((record) => record.recordType === 'ai_result');
    await Storage.multiSet([
      [LEARNING_RECORDS_KEY, JSON.stringify(records.filter((record) => record.recordType !== 'ai_result'))],
      ...removed.map((record) => [deletedKey(record.id), '1'] as [string, string]),
    ]);
    if (removed.length) await Storage.multiRemove(removed.map((record) => aiDetailKey(record.id)));
  });
}

export function resetLearningRecordStorageForTests() { writeQueue = Promise.resolve(); }
