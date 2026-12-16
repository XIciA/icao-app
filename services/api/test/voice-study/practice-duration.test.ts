import { expect, it, vi } from 'vitest';
import type { PracticeReport } from '@icao/contracts/voice-practice';
import { answerDuration, addCallDuration } from '../../src/voice-study/practice-duration';
import { voiceRequestSchema } from '../../src/voice-study/voice-protocol';
import { VoiceStudyController } from '../../src/voice-study/voice-study.controller';

const id = '12345678-1234-4123-8123-123456789012';
const legacy = {
  id, createdAt: '2026-01-01T00:00:00Z', endedAt: '2026-01-10T12:00:00Z',
  attempts: [{ mediaId: 'a' }, { mediaId: 'a' }, { mediaId: 'b' }],
} as PracticeReport;
const clips = new Map(['a', 'b', 'orphan'].map(key => [key, { id: key, cardId: id, durationMillis: 1600 }]));
it('uses only the available attached recordings for old reports, never the multi-day calendar span', () => {
  expect(answerDuration(legacy, clips)).toEqual({ kind: 'answers', millis: 3200 });
  expect(answerDuration({ ...legacy, id: 'different' }, clips)).toBeUndefined();
  expect(answerDuration(legacy, new Map())).toBeUndefined();
  expect(answerDuration({ ...legacy, attempts: [] }, clips)).toBeUndefined();
});
it('counts multiple connected segments without idle gaps or double-counting their recordings', () => {
  const first = addCallDuration({ kind: 'answers', millis: 3200 }, 80_000);
  expect(addCallDuration(first, 15_222.4)).toEqual({ kind: 'call', millis: 95_222 });
});
it('binds only an owned open practice report, keeps the ID out of provider data and preserves billing', async () => {
  const body = { mode: 'practice', voiceConsent: true, practiceReportId: id, context: '{}' };
  expect(voiceRequestSchema.safeParse({ ...body, mode: 'opi' }).success).toBe(false);
  expect(voiceRequestSchema.safeParse({ ...body, durationMs: 1234 }).success).toBe(false);
  const billing = { authorize: vi.fn(async () => ({ metered: false })), recordSession: vi.fn() };
  const practice = { assertOpen: vi.fn(), recordDuration: vi.fn() };
  const issue = vi.fn();
  const controller = new VoiceStudyController(
    billing as never, { assertEnvironmentAuthorized: vi.fn() } as never, { issue } as never,
    { admitOperation: vi.fn() } as never, {} as never, {} as never, practice as never,
  );
  const request = { user: { id: 'user' }, auth: { sessionId: 'session' }, id: 'r' } as never;
  await controller.create(body, request, undefined);
  expect(practice.assertOpen).toHaveBeenCalledWith('user', id);
  expect(issue.mock.calls[0]![1]).not.toHaveProperty('practiceReportId');
  const usage = { failed: false, connectMs: 900, durationMs: 61000, points: 13 };
  await issue.mock.calls[0]![5](usage);
  expect(billing.recordSession).toHaveBeenCalledWith('user', expect.any(String), usage);
  expect(practice.recordDuration).toHaveBeenCalledWith('user', id, 61000);
  practice.assertOpen.mockRejectedValueOnce(new Error('closed'));
  await expect(controller.create(body, request, undefined)).rejects.toThrow('closed');
  expect(issue).toHaveBeenCalledTimes(1);
});
