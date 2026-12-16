import type { AiOperationLookup } from '@icao/contracts/commerce-rules';
import data from '@/features/question-bank/data/question-bank.json';
import { questionBankRepository } from '@/features/question-bank/data/repository.native';
import type { QuestionBankDataset } from '@/features/question-bank/types';
import { buildMockExamSession, toQuestionBankStudyPackage } from '../build-session.native';
import { MOCK_EXAM_MODULES } from '../rules.native';
import type { MockExamSession } from '../types.native';
import {
  prepareMockReport, quoteMockReport, reportCostKeys, selectMockReportModules, startQuotedMockExam,
  type ReportPricing, type VerifiedAnswer,
} from '../ai-report';
import {
  acceptMockQuote, createMockReportQueue, mockReportProgress, nextMockReview, proposeMockQuote, retryMockReview,
  updateMockReview, type MockReportQueue,
} from '../ai-report-queue';

jest.mock('@/features/question-bank/data/repository.native', () => ({ questionBankRepository: { getDataset: jest.fn() } }));

const pricing: ReportPricing = {
  accountId: 'student', environment: 'sandbox', ruleVersion: 'test-1', available: 400,
  costs: { transcription: 5, transcription_grammar: 8, transcription_opi: 10 },
};
const current = { ...pricing, authorized: true, answers: {} as Record<string, VerifiedAnswer> };
let session: MockExamSession;

beforeAll(async () => {
  jest.mocked(questionBankRepository.getDataset).mockImplementation(async (id) => {
    const bank = data.find((entry) => entry.id === id) as QuestionBankDataset;
    if (id !== 'radiotelephony' && id !== 'opi') return bank;
    // Isolate one available 16-turn scenario and a picture topic. All actual question
    // selection, source references and section grouping come from the real builder.
    const categories = bank.categories.map((category) => ({
      ...category,
      topics: category.topics.filter((topic) => id === 'radiotelephony'
        ? topic.practiceKind !== 'scoring-points' && topic.cards.length === 16
        : topic.cards.some((item) => item.kind === 'image') && topic.cards.length >= 6),
    }));
    return { ...bank, categories };
  });
  session = await buildMockExamSession({ examType: 'icao5-first', modules: MOCK_EXAM_MODULES['icao5-first'] }, 14);
  current.answers = submission().answers;
});

function submission() {
  const quote = quoteMockReport(session, ['radiotelephony', 'opi'], pricing);
  const answers: Record<string, VerifiedAnswer> = {};
  const operationIds: Record<string, string> = {};
  for (const [index, question] of quote.questions.entries()) {
    if (index >= 10 && index < 16 || index >= 19) continue;
    answers[question.itemId] = {
      recording: { id: 'audio-' + index, sessionId: session.id, cardId: question.source.cardId },
      readable: true, readableImageIds: question.imageIds,
    };
    operationIds[question.itemId] = 'op-' + index;
  }
  const preview = prepareMockReport(quote, answers);
  const saved = { id: toQuestionBankStudyPackage(session).record.id!, sessionId: session.id, recordType: 'mock_exam', reason: 'abort' } as const;
  return { preview, answers, operationIds, quote, saved };
}

function queue() {
  const { preview, operationIds, saved } = submission();
  return createMockReportQueue(preview, 'confirm-early', saved, operationIds)!;
}

function send(batch: MockReportQueue) {
  const next = nextMockReview(batch, current);
  if (next.action !== 'send') throw new Error('Expected a new operation');
  return next;
}

function completed(job: MockReportQueue['jobs'][number], points = job.unitPoints): AiOperationLookup {
  return {
    state: 'completed', capability: reportCostKeys[job.moduleId], result: {
      transcript: 'Ready.',
      aiPoints: { operationId: job.operationId, ruleVersion: pricing.ruleVersion, estimated: points, charged: points, remaining: 100 },
    },
  };
}

it('defaults off, follows all native exam types, and never widens the previous selection', () => {
  expect(selectMockReportModules(session.config)).toEqual([]);
  expect(selectMockReportModules(session.config, true)).toEqual(['sentences900', 'radiotelephony', 'storytelling', 'opi']);
  const left = selectMockReportModules({ ...session.config, examType: 'icao4-recert' }, true);
  expect(left).toEqual(['radiotelephony', 'opi']);
  expect(selectMockReportModules({ ...session.config, examType: 'icao5-recert' }, left)).toEqual(left);
  expect(selectMockReportModules({ ...session.config, examType: 'icao5-recert' }, true)).toContain('storytelling');
  expect(selectMockReportModules({ ...session.config, examType: 'icao4-first' }, true)).not.toContain('storytelling');
  expect(selectMockReportModules({ ...session.config, modules: ['listening'] }, true)).toEqual([]);
  expect(quoteMockReport(session, [], pricing)).toMatchObject({ points: 0, questions: [] });
});

it('quotes the drawn paper using supplied prices, excluding listening and picture materials', async () => {
  const all = selectMockReportModules(session.config, true);
  const quote = quoteMockReport(session, all, pricing);
  expect(quote.points).toBe(286);
  expect(quote.modules.map((module) => module.count)).toEqual([20, 16, 1, 5]);
  expect(quote.questions.filter((row) => row.imageIds.length)).toHaveLength(5);
  const selected = quoteMockReport(session, ['radiotelephony', 'opi'], { ...pricing, available: 170 });
  expect(selected).toMatchObject({ points: 178, affordable: false });
  expect(selected.questions).toEqual(quote.questions.filter((row) => row.moduleId === 'radiotelephony' || row.moduleId === 'opi'));
  const four = await buildMockExamSession({ examType: 'icao4-first', modules: ['sentences900'] }, 1);
  expect(quoteMockReport(four, all, { ...pricing, costs: { ...pricing.costs, transcription: 7 } }).points).toBe(84);
  expect(() => quoteMockReport(four, all, { ...pricing, costs: { ...pricing.costs, transcription: NaN } })).toThrow('pricing');
});

it('starts the same paper on confirmation, ignoring time spent on setup and rejecting stale quotes', () => {
  const { quote } = submission();
  const now = new Date('2026-12-16T15:55:00Z');
  const started = startQuotedMockExam(session, session.config, quote, now);
  expect(started.startedAt).toBe(now.toISOString());
  expect(started.items).toBe(session.items);
  expect(started.id).toBe(session.id);
  expect(() => startQuotedMockExam(session, { ...session.config, modules: ['opi'] }, quote, now)).toThrow('stale_paper');
  expect(() => startQuotedMockExam(session, session.config, { ...quote, sessionId: 'stale' }, now)).toThrow('stale_paper');
  expect(() => startQuotedMockExam(session, session.config, { ...quote, affordable: false }, now)).toThrow('insufficient');
});

it('freezes the exact answer IDs and skips missing files, wrong answers and mismatched images', () => {
  const { preview, answers, quote } = submission();
  expect(preview.points).toBe(110);
  expect(preview.ready).toHaveLength(13);
  expect(preview.skipped).toHaveLength(8);
  answers[preview.ready[0].itemId].recording.id = 'new-recording';
  expect(preview.ready[0].recordingId).toBe('audio-0');
  answers[preview.ready[0].itemId].readable = false;
  answers[preview.ready[1].itemId].recording.cardId = 'another-card';
  answers[preview.ready[2].itemId].recording.sessionId = 'another-session';
  answers[preview.ready[10].itemId].readableImageIds = ['another-image'];
  const partial = prepareMockReport(quote, answers);
  expect(partial.points).toBe(76);
  expect(partial.skipped.filter((item) => item.reason === 'unavailable')).toHaveLength(3);
  expect(partial.skipped.filter((item) => item.reason === 'missing_image')).toHaveLength(1);
});

it('requires saved submission and explicit intent, with no queue on exit, cancellation or listening stage', () => {
  const { preview, quote, operationIds, saved } = submission();
  for (const action of ['exit', 'interrupted', 'cancel', 'listening', 'complete'] as const) {
    expect(createMockReportQueue(preview, action, saved, operationIds)).toBeUndefined();
  }
  expect(createMockReportQueue(undefined, 'confirm-early', saved, operationIds)).toBeUndefined();
  expect(createMockReportQueue(preview, 'confirm-early', undefined, operationIds)).toBeUndefined();
  expect(createMockReportQueue(preview, 'confirm-early', { ...saved, sessionId: 'stale' }, operationIds)).toBeUndefined();
  expect(createMockReportQueue(prepareMockReport(quote, {}), 'confirm-early', saved, operationIds)).toBeUndefined();
  expect(createMockReportQueue(preview, 'complete', { ...saved, reason: 'complete' }, operationIds)?.points).toBe(110);
  expect(() => createMockReportQueue(preview, 'confirm-early', saved, {})).toThrow('invalid_operation');
});

it('suspends new work when permission, account, environment, prices or balance change', () => {
  const batch = queue();
  for (const change of [{ authorized: false }, { accountId: 'other' }, { environment: 'production' as const }]) {
    expect(nextMockReview(batch, { ...current, ...change })).toMatchObject({ action: 'paused', reason: 'authorization' });
  }
  const { answers } = submission();
  answers[batch.jobs[0].itemId].recording.id = 'replaced-after-exam';
  expect(nextMockReview(batch, { ...current, answers })).toMatchObject({ action: 'paused', reason: 'media' });
  expect(nextMockReview(batch, { ...current, available: 7 })).toMatchObject({ action: 'paused', reason: 'balance' });
  expect(nextMockReview(batch, { ...current, costs: { ...pricing.costs, transcription_grammar: 9 } })).toMatchObject({ reason: 'price' });
  expect(nextMockReview({ ...batch, points: 7 }, current)).toMatchObject({ reason: 'price' });
  expect(nextMockReview(batch, { ...current, costs: { ...pricing.costs, transcription_grammar: 6 } })).toMatchObject({ maxPoints: 6 });
});

it('re-quotes only untouched items under each prior unit cap and requires the displayed price to match', () => {
  const batch = queue();
  const changed = { ...pricing, ruleVersion: 'new', costs: { ...pricing.costs, transcription_grammar: 7 } };
  const proposed = proposeMockQuote(batch, changed)!;
  expect(proposed.points).toBe(100);
  expect(proposeMockQuote(batch, { ...changed, costs: { ...changed.costs, transcription_opi: 11 } })).toBeUndefined();
  expect(proposeMockQuote(batch, { ...changed, accountId: 'other' })).toBeUndefined();
  expect(proposeMockQuote({ ...batch, frozen: true }, changed)).toBeUndefined();
  expect(proposeMockQuote(send(batch).queue, changed)).toBeUndefined();
  expect(acceptMockQuote(batch, proposed, changed)).toBeUndefined();
  const waiting = { ...batch, proposed };
  expect(nextMockReview(waiting, current).action).toBe('paused');
  expect(acceptMockQuote(waiting, proposed, { ...changed, available: 99 })).toBeUndefined();
  expect(acceptMockQuote(waiting, proposed, { ...changed, ruleVersion: 'again' })).toBeUndefined();
  const accepted = acceptMockQuote(waiting, proposed, changed)!;
  expect(accepted.jobs).toEqual(batch.jobs.map((job) => ({
    ...job, unitPoints: changed.costs[reportCostKeys[job.moduleId]],
  })));
  expect(accepted.skipped).toEqual(batch.skipped);
  expect(accepted.proposed).toBeUndefined();
});

it('looks up an uncertain request, reuses its ID and refuses stale, mismatched or duplicate settlements', () => {
  const { queue: pending, job } = send(queue());
  const { operationId } = job;
  expect(nextMockReview(pending, current)).toMatchObject({ action: 'lookup', job });
  expect(updateMockReview(pending, current, operationId, { state: 'pending' })).toBe(pending);
  expect(updateMockReview(pending, { ...current, authorized: false }, operationId, completed(job))).toBe(pending);
  expect(updateMockReview(pending, current, 'other', completed(job))).toBe(pending);
  expect(() => updateMockReview(pending, current, operationId, completed({ ...job, operationId: 'other' }))).toThrow('receipt');
  const missing = updateMockReview(pending, current, operationId, { state: 'missing' });
  expect(retryMockReview(missing, current, operationId, 'new')).toBe(missing);
  const retry = send(retryMockReview(missing, current, operationId));
  expect(retry.job.operationId).toBe(operationId);
  const settled = updateMockReview(retry.queue, current, operationId, completed(job));
  expect(mockReportProgress(settled).charged).toBe(8);
  expect(updateMockReview(settled, current, operationId, completed(job))).toBe(settled);
  expect(retryMockReview(settled, current, operationId, 'again')).toBe(settled);
  const { preview, saved } = submission();
  expect(createMockReportQueue(preview, 'confirm-early', saved, {}, settled)).toBe(settled);
});

it('settles 102 points for 12 successes, resumes the one released item, and stops at 110', () => {
  const first = send(queue());
  let batch = updateMockReview(first.queue, current, first.job.operationId, { state: 'released' });
  for (let i = 0; i < 12; i++) {
    const step = send(batch);
    batch = updateMockReview(step.queue, current, step.job.operationId, completed(step.job));
  }
  expect(mockReportProgress(batch)).toEqual({ completed: 12, skipped: 8, retryable: 1, charged: 102 });
  expect(nextMockReview(batch, current).action).toBe('retryable');
  expect(retryMockReview(batch, current, first.job.operationId, first.job.operationId)).toBe(batch);
  const retry = send(retryMockReview(batch, current, first.job.operationId, 'new'));
  expect(retry.job.recordingId).toBe(first.job.recordingId);
  batch = updateMockReview(retry.queue, current, retry.job.operationId, completed(retry.job));
  expect(mockReportProgress(batch)).toEqual({ completed: 13, skipped: 8, retryable: 0, charged: 110 });
  expect(nextMockReview(batch, current).action).toBe('done');
});
