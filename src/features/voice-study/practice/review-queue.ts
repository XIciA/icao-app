import type { PracticeReport } from '@icao/contracts/voice-practice';
import { captureCollaborationOwner } from '@/features/learning-collaboration/client';
import { assertLearningWriteContext, captureLearningWriteContext } from '@/features/sync/learning-sync.native';
import { analyzePracticeAttempt, summarizePracticeReport } from './client';

export type ReviewProgress = {
  analyzing: string[];
  summarizing: boolean;
  error: string;
  result?: PracticeReport;
};
type Observer = (progress: ReviewProgress) => void;
type Queue = {
  checkOwner: () => void;
  pending: Map<string, Promise<void>>;
  chain: Promise<void>;
  error: string;
  result?: PracticeReport;
};

// A report, not a mounted route, owns already authorized requests. The server
// persists every result and deduplicates billing by attempt / summary operation.
const queues = new Map<string, Queue>();
const observers = new Map<string, Set<Observer>>();
const isSummary = (key: string) => key.startsWith('summary:');

function progress(queue: Queue): ReviewProgress {
  return {
    analyzing: [...queue.pending.keys()].filter(key => !isSummary(key)),
    summarizing: [...queue.pending.keys()].some(isSummary),
    error: queue.error,
    result: queue.result,
  };
}

function ownerGuard() {
  const checkAccount = captureCollaborationOwner();
  const context = captureLearningWriteContext();
  return () => {
    checkAccount();
    assertLearningWriteContext(context, true);
  };
}

function owned(queue: Queue) {
  try { queue.checkOwner(); return true; } catch { return false; }
}

export function watchPracticeReviews(reportId: string, observer: Observer) {
  const listeners = observers.get(reportId) ?? new Set<Observer>();
  observers.set(reportId, listeners);
  listeners.add(observer);
  const queue = queues.get(reportId);
  if (queue && owned(queue)) observer(progress(queue));
  return () => {
    listeners.delete(observer);
    if (!listeners.size) observers.delete(reportId);
  };
}

export function cancelPracticeReviews(reportId: string) {
  queues.delete(reportId);
}

export function mergePracticeReview(report: PracticeReport, result?: PracticeReport): PracticeReport {
  if (!result || result.id !== report.id) return report;
  const reviews = new Map(result.attempts.map(item => [item.id, item.analysis]));
  const attempts = report.attempts.map(item => {
    const analysis = reviews.get(item.id);
    return analysis ? { ...item, analysis } : item;
  });
  // Only the answer store owns navigation, revisions and the current question.
  const complete = result.overall && result.overall.attemptIds.length === attempts.length &&
    attempts.every((item, i) => result.overall!.attemptIds[i] === item.id);
  return {
    ...report,
    duration: report.duration ?? result.duration,
    attempts,
    overall: complete ? result.overall : result.revision >= report.revision ? undefined : report.overall,
  };
}

export function enqueuePracticeReview(report: PracticeReport, attemptId?: string): Promise<void> {
  if (!report.attempts.length || (report.mode === 'exam' && !report.endedAt)) return Promise.resolve();
  if (attemptId) {
    const attempt = report.attempts.find(a => a.id === attemptId);
    if (!attempt || (attempt.analysis?.version ?? 0) >= 4) return Promise.resolve();
  } else if (!report.endedAt || (report.overall?.version ?? 0) >= 4) return Promise.resolve();

  const id = report.id;
  const current = queues.get(id);
  const queue: Queue = current && owned(current) ? current : {
    checkOwner: ownerGuard(), pending: new Map(), chain: Promise.resolve(), error: '',
  };
  queues.set(id, queue);
  const valid = () => queues.get(id) === queue && owned(queue);
  function notify() {
    const next = valid() ? progress(queue) : { analyzing: [], summarizing: false, error: '' };
    observers.get(id)?.forEach(observer => observer(next));
  }
  function schedule(key: string) {
    const existing = queue.pending.get(key);
    if (existing) return existing;
    // Keep model work off the audio/report write chain. Reuse in-flight
    // answers on hangup and keep the existing single-request concurrency.
    const task = queue.chain.then(async () => {
      if (!valid()) return;
      try {
        if (isSummary(key)) {
          const reviewed = mergePracticeReview(report, queue.result);
          if (queue.result && queue.result.attempts.length > report.attempts.length) return;
          if (reviewed.attempts.some(a => !a.analysis)) {
            queue.error = '部分建议暂未生成，可在报告内重试。';
            return;
          }
          queue.result = await summarizePracticeReport(id);
          if (!queue.result.overall) throw new Error('missing_summary');
          queue.error = '';
        } else {
          const updated = await analyzePracticeAttempt(id, key);
          if (!updated.attempts.some(a => a.id === key && a.analysis)) throw new Error('missing_review');
          queue.result = updated;
        }
      } catch {
        queue.error = isSummary(key) ? '本轮总评暂未完成，可重试生成，原始记录已保留。'
          : '部分建议暂未生成，可在报告内重试。';
      }
    }).finally(() => {
      queue.pending.delete(key);
      if (queues.get(id) !== queue) return;
      notify();
      if (!queue.pending.size) queues.delete(id);
    });
    queue.pending.set(key, task);
    queue.chain = task;
    return task;
  }
  if (attemptId) schedule(attemptId);
  else for (const attempt of report.attempts) {
    if (!attempt.analysis && !queue.result?.attempts.some(a => a.id === attempt.id && a.analysis)) schedule(attempt.id);
  }
  // A single-answer confirmation cannot authorize a second, paid aggregate.
  if (report.endedAt && !attemptId) {
    schedule('summary:' + report.attempts.map(a => a.id).join(','));
  }
  notify();
  return queue.chain;
}
