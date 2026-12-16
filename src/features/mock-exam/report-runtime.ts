import { Platform } from 'react-native';
import type { AiOperationLookup } from '@icao/contracts/commerce-rules';
import type { LearningReviewSource } from '@icao/contracts/learning-ai';
import {
  createAiOperationId, freezeMockReport, getLearningReviewPricing, hasAiConsent,
  lookupAiOperation, reviewLearningAnswer,
} from '@/features/ai/ai-client.native';
import {
  abandonPendingAiOperation, completePendingAiOperation, savePendingAiOperation,
} from '@/features/ai/ai-operation-recovery.native';
import { getNativeCommerceEnvironmentState } from '@/features/native-commercial-testflight/commerce-environment.native';
import {
  loadLearningAiRecord, loadLearningRecordRecordings, loadMockReport, saveLearningRecordRecordings, storeMockReport,
} from '@/features/question-bank/platform/learning-record-storage.native';
import { verifyMockAnswers } from './report-media';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import type { LearningRecord } from '@/features/question-bank/types';
import {
  assertLearningWriteContext, captureLearningWriteContext, inLocalLearningWorkspace, type LearningWriteContext,
} from '@/features/sync/learning-sync.native';
import { reportCostKeys, type ReportPreview } from './ai-report';
import {
  acceptMockQuote, createMockReportQueue, nextMockReview, proposeMockQuote, retryMockReview, updateMockReview,
  type ChangedQuote, type MockReportQueue,
} from './ai-report-queue';
import { MOCK_EXAM_MODULE_LABELS } from './rules.native';

type Recordings = Record<string, RecordingAsset>;
type Job = MockReportQueue['jobs'][number];

function checkOwner(preview: Pick<ReportPreview, 'owner'>, context: LearningWriteContext) {
  assertLearningWriteContext(context, true);
  const owner = getNativeCommerceEnvironmentState();
  if (owner.status !== 'active' || owner.accountId !== preview.owner.accountId || owner.environment !== preview.owner.environment) {
    throw new Error('mock_report_owner_mismatch');
  }
}

// Called only after the exam save, before the temporary recording repository is cleaned up.
export async function registerMockReport(
  record: LearningRecord, preview: ReportPreview, recordings: Recordings, context: LearningWriteContext,
) {
  if (!preview.ready.length) return false;
  return inLocalLearningWorkspace(context, async () => {
    const guard = () => checkOwner(preview, context);
    guard();
    if (await loadMockReport(record.id)) return true;
    const ids = Object.fromEntries(preview.ready.map((item) => [item.itemId, createAiOperationId()]));
    const queue = createMockReportQueue(preview, record.reason === 'complete' ? 'complete' : 'confirm-early', record, ids);
    if (!queue) return false;
    const selected: Recordings = {};
    for (const job of queue.jobs) {
      const recording = recordings[job.itemId];
      if (recording?.id !== job.recordingId) throw new Error('mock_report_answer_changed');
      selected[job.itemId] = recording;
    }
    if (Platform.OS === 'web') await saveLearningRecordRecordings(record.id, selected, guard, true);
    await storeMockReport(queue, undefined, guard);
    return true;
  });
}

function sourceOf(job: Job): LearningReviewSource {
  const { topicId, categoryId } = job.source;
  if (!job.release || job.release.bankId !== job.moduleId) throw new Error('mock_report_missing_source');
  return { ...job.release, bankId: job.moduleId, topicId, categoryId };
}

function attemptRecord(batch: MockReportQueue, job: Job, record: LearningRecord): LearningRecord {
  const item = record.studyReview?.items.find((row) => row.id === job.itemId);
  if (!item || item.card.id !== job.source.cardId || item.dataset.id !== job.moduleId) throw new Error('mock_report_item_changed');
  return {
    id: 'ai-' + batch.sessionId + '-' + batch.jobs.indexOf(job), schemaVersion: 5,
    sessionId: batch.sessionId, cardId: job.source.cardId, bankId: job.moduleId,
    bankTitle: MOCK_EXAM_MODULE_LABELS[job.moduleId], categoryTitle: item.category.name, topicTitle: item.topic.name,
    completedCount: 1, totalCount: 1, correctCount: 0, durationSeconds: 0,
    reason: 'complete', recordType: 'ai_result', createdAt: record.createdAt,
    aiResult: { questionId: job.source.cardId, itemId: job.itemId, transcript: '' },
  };
}

const running = new Map<string, Promise<string>>();

// One runner owns a local exam. A remount rejoins it; an app restart first checks
// any outstanding operation, and never treats a generic saved exam as authorization.
export function runMockReport(record: LearningRecord, retryId?: string, confirmed?: ChangedQuote): Promise<string> {
  const active = running.get(record.id);
  if (active) return active;
  const run = processReport(record, retryId, confirmed)
    .catch((error: unknown) => {
      const code = error instanceof Error ? error.message : '';
      if (code === 'insufficient_ai_points') return 'AI 点数不足，请补充后继续。';
      if (code === 'mock_report_quote_changed') return '评分价格已变化，已暂停评分。';
      if (code === 'mock_report_scope_changed') return '试卷或授权已变化，已停止评分。';
      return '评分暂时中断，已完成的结果会保留。';
    })
    .finally(() => running.delete(record.id));
  running.set(record.id, run);
  return run;
}

async function processReport(record: LearningRecord, retryId?: string, confirmed?: ChangedQuote) {
  const initial = await loadMockReport(record.id);
  if (!initial || initial.sessionId !== record.sessionId) return '';
  const context = captureLearningWriteContext(initial.owner.accountId);
  const guard = () => checkOwner(initial, context);
  guard();
  let batch = initial;
  const access = { ...batch.owner, authorized: true };
  async function commit(next: MockReportQueue) {
    await inLocalLearningWorkspace(context, () => storeMockReport(next, batch, guard));
    batch = next;
  }
  if (Boolean(batch.proposed) !== Boolean(confirmed)) return '';
  if (!retryId && !batch.jobs.some((job) => job.status === 'pending' || job.status === 'queued')) return '';
  if (!await hasAiConsent()) return '未授权 AI 评分，请先在设置中开启。';
  guard();
  if (retryId) {
    const released = batch.jobs.find((item) => item.operationId === retryId)?.status === 'released';
    const next = retryMockReview(batch, access, retryId, released ? createAiOperationId() : undefined);
    if (next === batch) return '';
    await commit(next);
  }
  const recordings = await inLocalLearningWorkspace(context, () => loadLearningRecordRecordings(record.id));
  const answers = verifyMockAnswers(batch.jobs, recordings);
  let frozen = false;
  let pricing = await getLearningReviewPricing();
  if (confirmed) {
    const approved = acceptMockQuote(batch, confirmed, pricing);
    if (!approved) {
      const proposed = proposeMockQuote(batch, pricing);
      if (proposed && proposed.points <= pricing.available) {
        await commit({ ...batch, proposed });
        return '报价已更新，请再次确认。';
      }
      return proposed ? 'AI 点数不足，请补充后继续。' : '新价格超过原上限，已暂停评分。';
    }
    await commit(approved);
  }
  while (true) {
    guard();
    const next = nextMockReview(batch, { ...pricing, authorized: true, answers });
    if (next.action === 'paused') {
      return next.reason === 'balance' ? 'AI 点数不足，请补充后继续。'
        : next.reason === 'price' ? '单价已变化，已暂停评分。'
        : next.reason === 'media' ? '原录音暂不可用，请在交卷设备上继续。' : '请使用交卷账号继续。';
    }
    if (next.action === 'send' && !frozen) {
      if (!await loadMockReport(record.id)) return '';
      guard();
      const result = await freezeMockReport({
        sessionId: batch.sessionId, points: batch.points, ruleVersion: batch.ruleVersion,
        ready: batch.jobs.map((item) => ({
          itemId: item.itemId, source: sourceOf(item), questionId: item.source.cardId,
          recordingId: item.recordingId, unitPoints: item.unitPoints,
        })),
      }).catch(async (error: unknown) => {
        if (batch.frozen || !(error instanceof Error) || error.message !== 'mock_report_quote_changed') throw error;
        guard();
        const proposed = proposeMockQuote(batch, await getLearningReviewPricing());
        if (!proposed) throw error;
        await commit({ ...batch, proposed });
        return undefined;
      });
      if (!result) return '';
      if (result.sessionId !== batch.sessionId || result.points !== batch.points) throw new Error('mock_report_changed');
      frozen = true;
      guard();
    }
    const job = next.job;
    if (!job) return '';
    const { operationId } = job;
    if (next.action === 'send') await commit({ ...next.queue, frozen: true });
    const attempt = attemptRecord(batch, job, record);
    let response: AiOperationLookup;
    if (next.action === 'lookup') {
      response = await lookupAiOperation(operationId);
    } else {
      await savePendingAiOperation(attempt, operationId, context);
      const pending = await loadLearningAiRecord(attempt.id);
      if (pending?.aiOperation?.operationId !== operationId || !await loadMockReport(record.id)) return '';
      guard();
      try {
        const result = await reviewLearningAnswer({
          source: sourceOf(job), questionId: job.source.cardId, recordingUri: recordings[job.itemId].uri,
          mock: { sessionId: batch.sessionId, itemId: job.itemId, recordingId: job.recordingId },
        }, undefined, operationId);
        response = { state: 'completed', capability: reportCostKeys[job.moduleId], result };
      } catch {
        guard();
        response = await lookupAiOperation(operationId);
      }
    }
    guard();
    if (response.state === 'pending') return '上一题仍在评分，请稍后继续。';
    const updated = updateMockReview(batch, access, operationId, response);
    if (response.state === 'completed') {
      const saved = await completePendingAiOperation(attempt.id, operationId, response.result, context);
      if (!saved) throw new Error('mock_report_item_missing');
      // A single-item receipt reports the base allowance only. The quote also
      // covers bonus and legacy points. A lookup may already be reflected in it.
      if (next.action === 'send') {
        pricing = { ...pricing, available: Math.max(0, pricing.available - response.result.aiPoints!.charged) };
      }
    } else if (response.state === 'released') await abandonPendingAiOperation(attempt.id, operationId, context);
    await commit(updated);
    if (response.state === 'missing') return '本题结果尚未确认，可稍后重试。';
  }
}
