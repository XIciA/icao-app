import type { LearningReview } from '@icao/contracts/learning-ai';
import { completePendingAiOperation, recoverPendingAiOperations } from '../ai-operation-recovery.native';
import {
  deleteLearningRecord, getLearningRecords, loadLearningAiRecord, upsertLearningRecord,
} from '@/features/question-bank/platform/learning-record-storage.native';
import { enqueueLearningRecord } from '@/features/sync/learning-sync.native';
import type { LearningRecord } from '@/features/question-bank/types';
import Storage from '@/platform/storage';

jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({
  getNativeCommerceEnvironmentState: () => ({ accountId: 'account', status: 'active', environment: 'sandbox', generation: 1 }),
}));
jest.mock('@/features/sync/learning-sync.native', () => ({
  assertLearningWriteContext: jest.fn(), captureLearningWriteContext: () => ({ ownerToken: 'test', aiToken: 0 }), enqueueLearningRecord: jest.fn(),
  runLearningSync: jest.fn(async () => ({ boundUserId: 'account', lastError: 'offline' })),
}));
jest.mock('@/features/question-bank/platform/learning-store.native', () => ({}));
jest.mock('../ai-client.native', () => ({}));

it('recovers only the assessed version, leaves edits intact and never restores deleted results', async () => {
  await Storage.clear();
  const record: LearningRecord = {
    id: 'ai-result', sessionId: 'session', recordType: 'ai_result', cardId: 'q',
    bankId: 'opi', bankTitle: 'OPI', categoryTitle: '天气', topicTitle: '天气',
    createdAt: '2026-12-01', reason: 'complete', completedCount: 1, totalCount: 1,
    durationSeconds: 3, correctCount: 0, aiResult: { questionId: 'q', transcript: 'Manual edit.' },
    aiOperation: { operationId: 'current', environment: 'sandbox', status: 'pending' },
  };
  await upsertLearningRecord(record);
  const display: LearningReview = {
    version: 1, status: 'completed', basis: 'audio', answerText: 'Original answer.',
    blocks: [{ kind: 'text', text: '建议补充天气变化。', fallback: '建议补充天气变化。' }],
  };
  const result = {
    transcript: display.answerText,
    review: { display, grammar: { correctedText: display.answerText, issues: [] }, promptVersion: 'deepseek-review:v2' as const },
  };
  const complete = (operationId: string) => completePendingAiOperation(record.id, operationId, result, { ownerToken: 'a', aiToken: 1 });
  expect(await complete('previous')).toBeUndefined();
  await complete('current');
  await complete('current');
  expect(enqueueLearningRecord).toHaveBeenCalledTimes(1);
  expect((await getLearningRecords())[0].aiResult).toBeUndefined();
  expect((await loadLearningAiRecord(record.id))?.aiResult).toMatchObject({
    transcript: 'Manual edit.', analyzedTranscript: 'Original answer.', display,
  });
  await deleteLearningRecord(record.id);
  expect(await complete('current')).toBeUndefined();
  expect(await loadLearningAiRecord(record.id)).toBeUndefined();
});

it('skips unchanged empty navigation scans, but rechecks on foreground, writes, and pending recovery', async () => {
  await Storage.clear();
  const read = jest.spyOn(Storage, 'getItem');
  try {
    await recoverPendingAiOperations();
    for (let i = 0; i < 4; i++) await recoverPendingAiOperations(true);
    expect(read).toHaveBeenCalledTimes(1);
    await recoverPendingAiOperations();
    expect(read).toHaveBeenCalledTimes(2);
    await upsertLearningRecord({
      id: 'pending', sessionId: 'session', recordType: 'ai_result', cardId: 'q',
      bankId: 'opi', bankTitle: 'OPI', categoryTitle: '天气', topicTitle: '天气',
      createdAt: '2026-12-01', reason: 'complete', completedCount: 1, totalCount: 1,
      durationSeconds: 3, correctCount: 0, aiResult: { questionId: 'q', transcript: 'Pending.' },
      aiOperation: { operationId: 'op', environment: 'sandbox', status: 'pending' },
    });
    read.mockClear();
    await recoverPendingAiOperations(true);
    await recoverPendingAiOperations(true);
    expect(read).toHaveBeenCalledTimes(2);
  } finally { read.mockRestore(); }
});
