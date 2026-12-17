import type { PracticeReport } from '@icao/contracts/voice-practice';
import { analyzePracticeAttempt, summarizePracticeReport } from '../practice/client';
import {
  watchPracticeReviews,
  enqueuePracticeReview,
  cancelPracticeReviews,
  mergePracticeReview,
} from '../practice/review-queue';

let mockGeneration = 1;
jest.mock('@/features/sync/learning-sync.native', () => ({
  captureLearningWriteContext: () => ({}), assertLearningWriteContext: jest.fn(),
}));
jest.mock('@/features/learning-collaboration/client', () => ({
  captureCollaborationOwner: () => {
    const owner = mockGeneration;
    return () => { if (owner !== mockGeneration) throw new Error('request_aborted'); };
  },
}));
jest.mock('../practice/client', () => ({
  analyzePracticeAttempt: jest.fn(),
  summarizePracticeReport: jest.fn(),
}));

const analysis = { version: 5 as const, content: 'clear', organization: '', language: '', corrected: '', polished: '' };
const report = (id: string): PracticeReport => ({
  id, mode: 'free', level: 'icao4', revision: 2, title: '口语对练',
  createdAt: '', updatedAt: '', questions: [],
  attempts: ['a','b'].map(a => ({ id: a, mediaId: a, questionId: a, createdAt: '', transcript: a })),
});
const finish = (r: PracticeReport) => ({...r, endedAt: '2026-12-18T12:00:00Z'});
function reviewed(r: PracticeReport) {
  return {...r, attempts: r.attempts.map(a => ({...a, analysis}))};
}
function summarized(r: PracticeReport) {
  return {...reviewed(r), overall: { version: 5 as const, overview: 'good', dimensions: {} as never, attemptIds: ['a', 'b'] }};
}
beforeEach(() => { jest.resetAllMocks(); });

it('shares in-flight work on hangup and delivers the saved summary to a newly opened history page', async () => {
  const r = report('saved');
  const end = finish(r);
  let complete!: (result: PracticeReport) => void;
  jest.mocked(analyzePracticeAttempt).mockImplementationOnce(() => new Promise(resolve => {complete = resolve;}))
    .mockResolvedValueOnce(reviewed(end));
  jest.mocked(summarizePracticeReport).mockResolvedValueOnce(summarized(end));
  const closingPage = jest.fn();
  const leave = watchPracticeReviews(r.id, closingPage);
  const first = enqueuePracticeReview(r,'a');
  await Promise.resolve();
  expect(analyzePracticeAttempt).toHaveBeenCalledWith('saved','a');
  expect(summarizePracticeReport).not.toHaveBeenCalled();
  const batch = enqueuePracticeReview(end);
  const duplicate = enqueuePracticeReview(end);
  leave();
  const history = jest.fn();
  const close = watchPracticeReviews(r.id,history);
  expect(history).toHaveBeenCalledWith(expect.objectContaining({analyzing:['a','b']}));
  complete({...r,attempts:[{...r.attempts[0],analysis},r.attempts[1]]});
  await first;
  expect(history).toHaveBeenCalledWith(expect.objectContaining({analyzing:['b']}));
  await Promise.all([batch, duplicate]);
  expect(analyzePracticeAttempt).toHaveBeenCalledTimes(2);
  expect(summarizePracticeReport).toHaveBeenCalledTimes(1);
  expect(history).toHaveBeenLastCalledWith(expect.objectContaining({analyzing:[], summarizing:false, result:summarized(end)}));
  close();
});

it('leaves the mock exam ungraded until hand-in, skips blank sessions and reuses completed reviews', async () => {
  const r = {...report('exam'), mode: 'exam' as const};
  await enqueuePracticeReview(r,'a');
  await enqueuePracticeReview({...finish(r), attempts:[]});
  await enqueuePracticeReview(summarized(finish(r)));
  expect(analyzePracticeAttempt).not.toHaveBeenCalled();
  expect(summarizePracticeReport).not.toHaveBeenCalled();
  jest.mocked(summarizePracticeReport).mockResolvedValue(summarized(finish(r)));
  await enqueuePracticeReview(reviewed(finish(r)));
  expect(analyzePracticeAttempt).not.toHaveBeenCalled();
  expect(summarizePracticeReport).toHaveBeenCalledTimes(1);
});

it('resumes only missing feedback after network failure', async () => {
  const r = finish(report('retry'));
  const partial = {...r,attempts:[{...r.attempts[0],analysis},r.attempts[1]]};
  jest.mocked(analyzePracticeAttempt).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(reviewed(r));
  jest.mocked(summarizePracticeReport).mockResolvedValueOnce(summarized(r));
  const listener = jest.fn();
  const stop = watchPracticeReviews(r.id, listener);
  await enqueuePracticeReview(partial);
  expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({error:expect.stringContaining('重试')}));
  expect(summarizePracticeReport).not.toHaveBeenCalled();
  await enqueuePracticeReview(partial);
  expect(jest.mocked(analyzePracticeAttempt).mock.calls).toEqual([[r.id,'b'],[r.id,'b']]);
  expect(summarizePracticeReport).toHaveBeenCalledTimes(1);
  stop();
});

it.each(['account','delete'])('abandons queued operations after %s change', async kind => {
  const r = finish(report(kind));
  let complete!: (result: PracticeReport) => void;
  jest.mocked(analyzePracticeAttempt).mockImplementationOnce(() => new Promise(resolve => {complete = resolve;}));
  const pending = enqueuePracticeReview(r);
  await Promise.resolve();
  if (kind === 'account') mockGeneration++;
  else cancelPracticeReviews(r.id);
  complete(reviewed(r));
  await pending;
  expect(analyzePracticeAttempt).toHaveBeenCalledTimes(1);
  expect(summarizePracticeReport).not.toHaveBeenCalled();
});

it('never adds a summary charge when the user requests a single missing review', async () => {
  const r = finish(report('single'));
  const pending = { ...r, attempts: [reviewed(r).attempts[0], r.attempts[1]] };
  jest.mocked(analyzePracticeAttempt).mockResolvedValueOnce(reviewed(r));
  await enqueuePracticeReview(pending, 'b');
  expect(jest.mocked(analyzePracticeAttempt).mock.calls).toEqual([[r.id, 'b']]);
  expect(summarizePracticeReport).not.toHaveBeenCalled();
});

it('applies late comments by answer id without rewinding or applying a stale overall', () => {
  const r = finish(report('updated'));
  const latest = {...r, currentId:'new', revision:3,attempts:[...r.attempts,{...r.attempts[0],id:'c'}]};
  const merged = mergePracticeReview(latest, summarized(r));
  expect(merged.attempts[0].analysis).toEqual(analysis);
  expect(merged.attempts[2].analysis).toBeUndefined();
  expect(merged).toMatchObject({ currentId:'new', revision:3 });
  expect(merged.overall).toBeUndefined();
});
