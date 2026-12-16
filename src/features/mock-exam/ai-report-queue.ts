import type { AiOperationLookup, AiUsageOperationSummary } from '@icao/contracts/commerce-rules';
import type { LearningRecord } from '@/features/question-bank/types';
import { checkReportMedia, reportCostKeys, type ReportOwner, type ReportPreview, type ReportPricing, type VerifiedAnswers } from './ai-report';

type FinishAction = 'complete' | 'confirm-early' | 'cancel' | 'exit' | 'listening' | 'interrupted';
type SavedExam = Pick<LearningRecord, 'id' | 'recordType' | 'sessionId' | 'reason'>;
type Job = ReportPreview['ready'][number] & {
  operationId: string;
  status: 'queued' | 'pending' | 'missing' | 'released' | 'completed';
  receipt?: AiUsageOperationSummary;
};
export type ChangedQuote = Pick<ReportPreview, 'ruleVersion' | 'points' | 'modules'>;
export type MockReportQueue = Omit<ReportPreview, 'ready'> & {
  recordId: string;
  jobs: Job[];
  releasedIds: string[];
  frozen?: boolean;
  proposed?: ChangedQuote;
};
type Access = ReportOwner & { authorized: boolean };

function canUse(queue: MockReportQueue, access: Access) {
  return access.authorized && access.accountId === queue.owner.accountId && access.environment === queue.owner.environment;
}

// Only a rejected initial freeze permits re-quoting. Never add items, raise
// an individual authorization or charge a higher total, even if the mix changes.
export function proposeMockQuote(batch: MockReportQueue, pricing: ReportPricing): ChangedQuote | undefined {
  if (batch.frozen || batch.releasedIds.length || batch.jobs.some((job) => job.status !== 'queued') ||
    !canUse(batch, { ...pricing, authorized: true }) || !pricing.ruleVersion) return;
  const modules = batch.modules.map(({ moduleId, count }) => {
    const unitPoints = pricing.costs[reportCostKeys[moduleId]];
    return { moduleId, count, unitPoints, points: unitPoints * count };
  });
  if (modules.some((row, index) => !Number.isSafeInteger(row.unitPoints) || row.unitPoints <= 0 ||
    row.unitPoints > batch.modules[index].unitPoints)) return;
  const points = modules.reduce((sum, row) => sum + row.points, 0);
  if (!Number.isSafeInteger(points) || points <= 0 || points > batch.points) return;
  return { ruleVersion: pricing.ruleVersion, points, modules };
}

export function acceptMockQuote(batch: MockReportQueue, shown: ChangedQuote, pricing: ReportPricing) {
  const current = proposeMockQuote(batch, pricing);
  if (!current || JSON.stringify(batch.proposed) !== JSON.stringify(shown) ||
    JSON.stringify(current) !== JSON.stringify(shown) || !Number.isSafeInteger(pricing.available) || current.points > pricing.available) return;
  return {
    ...batch, ...current, proposed: undefined,
    jobs: batch.jobs.map((job) => ({ ...job, unitPoints: pricing.costs[reportCostKeys[job.moduleId]] })),
  };
}

// Persist the confirmed preview and its createAiOperationId() values with the exam.
// Never create a new operation ID on reopening an existing record or after a timeout.
export function createMockReportQueue(
  preview: ReportPreview | undefined,
  action: FinishAction,
  saved: SavedExam | undefined,
  operationIds: Readonly<Record<string, string>>,
  existing?: MockReportQueue,
): MockReportQueue | undefined {
  if (!preview?.ready.length || !saved?.id || saved.recordType !== 'mock_exam' || saved.sessionId !== preview.sessionId) return;
  const submitted = (action === 'complete' && saved.reason === 'complete')
    || (action === 'confirm-early' && saved.reason === 'abort');
  if (!submitted) return;
  if (existing) {
    if (existing.recordId !== saved.id || existing.sessionId !== saved.sessionId ||
      !canUse(existing, { ...preview.owner, authorized: true })) throw new Error('mock_report_owner_mismatch');
    return existing;
  }
  const { ready, ...scope } = preview;
  const jobs = ready.map((row): Job => ({ ...row, operationId: operationIds[row.itemId], status: 'queued' }));
  if (jobs.some((job) => !job.operationId) || new Set(jobs.map((job) => job.operationId)).size !== jobs.length) {
    throw new Error('mock_report_invalid_operation');
  }
  return { ...scope, recordId: saved.id, jobs, releasedIds: [] };
}

export function mockReportProgress(queue: MockReportQueue) {
  const completed = queue.jobs.filter((job) => job.status === 'completed');
  return {
    completed: completed.length,
    skipped: queue.skipped.length,
    retryable: queue.jobs.filter((job) => job.status === 'released' || job.status === 'missing').length,
    charged: completed.reduce((sum, job) => sum + (job.receipt?.charged ?? 0), 0),
  };
}

function replace(queue: MockReportQueue, updated: Job): MockReportQueue {
  return { ...queue, jobs: queue.jobs.map((job) => job.operationId === updated.operationId ? updated : job) };
}

// Persist the returned queue before dispatch. The server must independently validate
// the item, recording, owner, pricing and remaining ceiling at reservation time.
export function nextMockReview(queue: MockReportQueue, current: Access & ReportPricing & { answers: VerifiedAnswers }) {
  if (!canUse(queue, current)) return { action: 'paused', reason: 'authorization' } as const;
  if (queue.proposed) return { action: 'paused', reason: 'price' } as const;
  const pending = queue.jobs.find((job) => job.status === 'pending');
  if (pending) return { action: 'lookup', job: pending } as const;
  const job = queue.jobs.find((item) => item.status === 'queued');
  const { retryable, charged } = mockReportProgress(queue);
  if (!job) return { action: retryable ? 'retryable' : 'done' } as const;
  const points = current.costs[reportCostKeys[job.moduleId]];
  if (!current.ruleVersion || !Number.isSafeInteger(points) || points <= 0 || points > job.unitPoints || charged + points > queue.points) {
    return { action: 'paused', reason: 'price' } as const;
  }
  if (!Number.isSafeInteger(current.available) || current.available < points) {
    return { action: 'paused', reason: 'balance' } as const;
  }
  const answer = current.answers[job.itemId];
  if (answer?.recording.id !== job.recordingId || checkReportMedia(queue.sessionId, job, answer)) {
    return { action: 'paused', reason: 'media' } as const;
  }
  const reserved: Job = { ...job, status: 'pending' };
  return { action: 'send', job: reserved, maxPoints: points, queue: replace(queue, reserved) } as const;
}

// Pass the same receipt after a direct success or a lookup. An uncertain HTTP
// outcome leaves the job pending. Store the actual feedback in the single-item record.
export function updateMockReview(
  queue: MockReportQueue, access: Access, operationId: string, lookup: AiOperationLookup,
): MockReportQueue {
  const job = queue.jobs.find((item) => item.operationId === operationId);
  if (!canUse(queue, access) || job?.status !== 'pending' || lookup.state === 'pending') return queue;
  if (lookup.state !== 'completed') return replace(queue, { ...job, status: lookup.state });
  const receipt = lookup.result.aiPoints;
  if (lookup.capability !== reportCostKeys[job.moduleId] || receipt?.operationId !== job.operationId ||
    !Number.isSafeInteger(receipt.charged) || receipt.charged < 0) throw new Error('mock_report_invalid_receipt');
  return replace(queue, { ...job, status: 'completed', receipt: { ...receipt } });
}

// A released server reservation cannot be replayed. Only that terminal outcome
// allows a fresh ID. A missing response may still arrive, so keep its original ID.
export function retryMockReview(
  queue: MockReportQueue, access: Access, operationId: string, newOperationId?: string,
): MockReportQueue {
  const job = queue.jobs.find((item) => item.operationId === operationId);
  if (!canUse(queue, access) || !job) return queue;
  if (job.status === 'missing' && !newOperationId) return replace(queue, { ...job, status: 'queued' });
  if (job.status !== 'released' || !newOperationId || queue.releasedIds.includes(newOperationId)
    || queue.jobs.some((row) => row.operationId === newOperationId)) return queue;
  return {
    ...queue, releasedIds: [...queue.releasedIds, operationId],
    jobs: queue.jobs.map((item) => item === job ? { ...job, operationId: newOperationId, status: 'queued' } : item),
  };
}
