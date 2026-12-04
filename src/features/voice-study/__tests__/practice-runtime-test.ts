import type {
  PracticeReport,
  PracticeQuestion,
} from '@icao/contracts/voice-practice';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { PracticeRuntime } from '../practice/runtime';
import { getVoiceStudyBridge } from '../study-bridge';
import * as api from '../practice/client';
jest.mock('expo-crypto',()=>({randomUUID:()=> 'generated-question'}));
jest.mock('../practice/client', () => ({
  createPracticeReport: jest.fn(),
  savePracticeReport: jest.fn(),
  savePracticeAnswer: jest.fn(),
  analyzePracticeAttempt: jest.fn(),
}));
jest.mock('@/features/learning-collaboration/client', () => ({
  captureCollaborationOwner: () => () => undefined,
}));
const q = (id: string): PracticeQuestion => ({
  id,
  text: 'Original ' + id,
  category: 'OPI',
  kind: 'practice',
});
const seed = (): PracticeReport => ({
  id: 'report',
  revision: 1,
  level: 'icao4',
  mode: 'list',
  title: 'practice',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  questions: [q('first'), q('second')],
  currentId: 'first',
  attempts: [],
});
let runtime: PracticeRuntime;
beforeEach(async () => {
  jest.clearAllMocks();
  jest.mocked(api.createPracticeReport).mockResolvedValue(seed());
  jest
    .mocked(api.savePracticeReport)
    .mockImplementation(async (r) => ({ ...r, revision: r.revision + 1 }));
  jest
    .mocked(api.savePracticeAnswer)
    .mockImplementation(async (r, id, _asset, transcript) => ({
      ...r,
      revision: r.revision + 1,
      attempts: [
        ...r.attempts,
        {
          id: 'answer',
          mediaId: 'audio',
          questionId: id,
          transcript,
          createdAt: new Date().toISOString(),
        },
      ],
    }));
  runtime = new PracticeRuntime();
  await runtime.create('icao4', 'list', [q('first'), q('second')]);
});
afterEach(() => runtime.dispose());
it('undoing removal of the last pending question restores a usable current question', async () => {
  await runtime.remove('first');
  await runtime.remove('second');
  expect(runtime.snapshot().report?.currentId).toBeUndefined();
  await runtime.remove('second', false);
  expect(runtime.snapshot().report?.currentId).toBe('second');
  expect(getVoiceStudyBridge()?.context).toContain('Original second');
});
it('does not advance before saving; after save it advances without a second permission request', async () => {
  expect(await getVoiceStudyBridge()!.execute({ action: 'next' })).toContain(
    '尚未保存',
  );
  await runtime.answer('first', {} as RecordingAsset, '');
  await getVoiceStudyBridge()!.execute({ action: 'next' });
  expect(runtime.snapshot().report?.currentId).toBe('second');
  expect(runtime.snapshot().report?.attempts).toHaveLength(1);
});
it('free mode retains the original queue position and removal can be undone', async () => {
  await runtime.mode('free');
  expect(runtime.snapshot().report?.queueId).toBe('first');
  await getVoiceStudyBridge()!.execute({
    action: 'add_question',
    question: 'New aviation question',
  });
  expect(runtime.snapshot().report?.questions).toHaveLength(3);
  await runtime.mode('free'); // A repeated spoken command must not overwrite the saved queue.
  expect(runtime.snapshot().report?.queueId).toBe('first');
  await runtime.mode('list');
  expect(runtime.snapshot().report?.currentId).toBe('first');
  await runtime.remove('first');
  expect(runtime.snapshot().report?.currentId).toBe('second');
  await runtime.remove('first', false);
  expect(runtime.snapshot().report?.questions[0].removed).toBe(false);
});
it('late analysis cannot replace newer questions or the current position', async () => {
  let resolve!: (r: PracticeReport) => void;
  jest.mocked(api.analyzePracticeAttempt).mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  await runtime.answer('first', {} as RecordingAsset, 'My answer');
  const older = runtime.snapshot().report!;
  await runtime.add([q('new')]);
  await runtime.choose('second');
  resolve({
    ...older,
    attempts: older.attempts.map((a) => ({
      ...a,
      analysis: {
        content: 'clear',
        language: 'clear',
        organization: 'clear',
        corrected: 'My answer',
        polished: 'My answer',
        consolidate: false,
      },
    })),
  });
  for (let i = 0; i < 20; i++) await Promise.resolve();
  expect(runtime.snapshot().report?.questions).toHaveLength(3);
  expect(runtime.snapshot().report?.currentId).toBe('second');
  expect(runtime.snapshot().report?.attempts[0].analysis?.content).toBe(
    'clear',
  );
});
it('discussion is saved separately and does not move or overwrite the pending practice question', async () => {
  await getVoiceStudyBridge()!.execute({
    action: 'add_question',
    question: 'Why?',
    kind: 'discussion',
  });
  await getVoiceStudyBridge()!.onTeacherReply!('Because this is safer.');
  expect(runtime.snapshot().report?.currentId).toBe('first');
  expect(runtime.snapshot().report?.questions.at(-1)?.explanation).toBe(
    'Because this is safer.',
  );
});
