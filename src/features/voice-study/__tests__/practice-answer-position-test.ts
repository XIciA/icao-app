import type { PracticeReport } from '@icao/contracts/voice-practice';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { analyzePracticeAttempt, savePracticeAnswer, summarizePracticeReport } from '../practice/client';

const mockData = new Map<string, string>();
const mockRequest = jest.fn();
const mockDiscard = jest.fn();
let mockId = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `attempt-${++mockId}` }));
jest.mock('@/platform/storage', () => ({ __esModule: true, default: {
  getItem: async (key: string) => mockData.get(key) ?? null,
  setItem: async (key: string, value: string) => { mockData.set(key, value); },
  removeItem: async (key: string) => { mockData.delete(key); },
} }));
jest.mock('@/platform/account-request', () => ({ accountRequest: (...args: unknown[]) => mockRequest(...args) }));
jest.mock('@/platform/api-client', () => ({ getApiBaseUrl: () => 'https://test.invalid' }));
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({ getNativeCommerceEnvironmentState: () => ({ accountId: 'student', status: 'active' }) }));
jest.mock('@/features/learning-collaboration/client', () => ({ captureCollaborationOwner: () => () => undefined }));
jest.mock('@/features/sync/learning-sync.native', () => ({ getLearningDataGeneration: async () => 1, captureLearningWriteContext: () => ({}), assertLearningWriteContext: () => undefined }));
jest.mock('@/features/learning-collaboration/archive-file', () => ({
  retainArchiveFile: async (asset: unknown) => asset,
  restoreArchiveFile: async (asset: unknown) => asset,
  discardArchiveFile: (...args: unknown[]) => mockDiscard(...args),
}));
const asset = (id: string) => ({ id, uri: 'file:///recording.wav', mimeType: 'audio/wav', durationMillis: 1000, createdAt: '2026-12-07T00:00:00Z' }) as RecordingAsset;
let stored: PracticeReport;
beforeEach(() => {
  jest.clearAllMocks(); mockData.clear(); mockId = 0;
  stored = { id: 'exam', revision: 1, level: 'icao4', mode: 'exam', title: 'Exam', createdAt: '', updatedAt: '', currentId: 'q0', attempts: [], questions: Array.from({ length: 10 }, (_, i) => ({ id: `q${i}`, text: `Question ${i}`, category: 'OPI', kind: 'practice' })) };
  mockRequest.mockImplementation(async (_url: string, options?: { method?: string; body?: { report: PracticeReport } }) => {
    if (options?.method === 'PUT') {
      const next = options.body!.report;
      // Same sequence contract as the API: accepting another answer to q0 fails.
      const added = next.attempts.filter(a => !stored.attempts.some(old => old.id === a.id));
      if (stored.mode === 'exam' && added.some(a => a.questionId !== stored.questions[stored.attempts.length].id)) throw new Error('模考必须依次作答');
      stored = { ...next, revision: stored.revision + 1 };
    }
    return stored;
  });
});
it('declares the v5 policy on both review requests, including historical reports', async () => {
  await analyzePracticeAttempt('report', 'answer');
  await summarizePracticeReport('report');
  const request = { method: 'POST', body: { policyVersion: 'ai-learning-privacy-v5' } };
  expect(mockRequest.mock.calls).toEqual([
    ['/v1/voice-practice/reports/report/attempts/answer/analyze', request],
    ['/v1/voice-practice/reports/report/summary/analyze', request],
  ]);
});
it('saves each answer and the next position in one write, through all ten questions', async () => {
  for (let i = 0; i < 10; i++) {
    expect(stored.currentId).toBe(`q${i}`);
    const { report: next, attemptId } = await savePracticeAnswer(stored, stored.currentId!, asset(`audio-${i}`), 'Spoken answer');
    expect(attemptId).toBe(next.attempts[i].id);
    expect(next.currentId).toBe(i === 9 ? undefined : `q${i + 1}`);
    expect(next.attempts).toHaveLength(i + 1);
  }
  expect(mockRequest.mock.calls.filter(([, options]) => options?.method === 'PUT')).toHaveLength(10);
  expect(mockData.size).toBe(0);
});
it('retains the durable pending audio on failure and retries without duplicating an answer', async () => {
  const request = mockRequest.getMockImplementation()!;
  let offline = true;
  mockRequest.mockImplementation(async (...args) => {
    if (args[1]?.method === 'PUT' && offline) throw new Error('offline');
    return request(...args);
  });
  await expect(savePracticeAnswer(stored, 'q0', asset('audio'), 'Answer')).rejects.toThrow('offline');
  expect(stored.currentId).toBe('q0'); expect(mockData.size).toBe(1); expect(mockDiscard).not.toHaveBeenCalled();
  offline = false;
  const { report: result } = await savePracticeAnswer(stored, 'q0', asset('audio'), 'Answer');
  expect(result.currentId).toBe('q1'); expect(result.attempts).toHaveLength(1); expect(mockId).toBe(1);
});
it('keeps ordinary practice on its selected question for follow-up and repeated answers', async () => {
  stored = { ...stored, mode: 'list' };
  const { report: result } = await savePracticeAnswer(stored, 'q0', asset('audio'), 'Answer');
  expect(result.currentId).toBe('q0');
});
