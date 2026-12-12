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
  summarizePracticeReport: jest.fn(),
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

it('one-tap start registers an opening question without a selected list', async () => {
  jest.mocked(api.createPracticeReport).mockResolvedValue({ ...seed(), mode: 'free', questions: [], currentId: undefined });
  await runtime.create('icao4', 'free', []);
  await runtime.prepareConversation();
  const report = runtime.snapshot().report!;
  expect(report.currentId).toBe('generated-question');
  expect(report.questions[0].text).toBe('What do you enjoy most about flying?');
  expect(JSON.parse(getVoiceStudyBridge()!.context).flow).toBe('continuous');
  await runtime.prepareConversation();
  expect(runtime.snapshot().report!.questions).toHaveLength(1);
});

it('selected questions are used before the default opening question', async () => {
  await runtime.prepareConversation();
  expect(runtime.snapshot().report!.currentId).toBe('first');
  expect(runtime.snapshot().report!.questions).toHaveLength(2);
});

it('repairs an old exam position before restarting capture without replacing its saved answer', async () => {
  const old = { ...seed(), mode: 'exam' as const, attempts: [{ id: 'a1', mediaId: 'm1', questionId: 'first', transcript: 'Original answer', createdAt: new Date().toISOString() }] };
  jest.mocked(api.createPracticeReport).mockResolvedValue(old);
  await runtime.create('icao4', 'exam', old.questions);
  await runtime.prepareConversation();
  expect(runtime.snapshot().report?.currentId).toBe('second');
  expect(runtime.snapshot().report?.attempts).toEqual(old.attempts);
  expect(getVoiceStudyBridge()?.advancesOnSave).toBe(true);
  expect(JSON.parse(getVoiceStudyBridge()!.context).question).toBe('Original second');
});

it('adding questions during a conversation preserves the current answer bridge and prioritizes the queue', async () => {
  jest.mocked(api.createPracticeReport).mockResolvedValue({ ...seed(), mode: 'free', questions: [q('opening')], currentId: 'opening' });
  await runtime.create('icao4', 'free', [q('opening')]);
  const capturedBridge = getVoiceStudyBridge()!;
  await runtime.add([q('selected')]);
  expect(getVoiceStudyBridge()!.key).toBe(capturedBridge.key);
  await capturedBridge.saveAnswer({} as RecordingAsset, '');
  await getVoiceStudyBridge()!.execute({ action: 'next' });
  expect(runtime.snapshot().report!.currentId).toBe('selected');
  expect(runtime.snapshot().report!.attempts[0].questionId).toBe('opening');
});

it('finishing selected questions continues the same report and registers the next conversation question', async () => {
  await runtime.answer('first', {} as RecordingAsset, '');
  await getVoiceStudyBridge()!.execute({ action: 'next' });
  await runtime.answer('second', {} as RecordingAsset, '');
  expect(await getVoiceStudyBridge()!.execute({ action: 'next' })).toContain('本轮对练继续');
  expect(runtime.snapshot().report!.endedAt).toBeUndefined();
  expect(runtime.snapshot().report!.currentId).toBeUndefined();
  await getVoiceStudyBridge()!.execute({ action: 'add_question', question: 'What about crosswind?' });
  expect(runtime.snapshot().report!.currentId).toBe('generated-question');
  expect(runtime.snapshot().report!.attempts).toHaveLength(2);
});

it('a generated follow-up cannot replace a selected pending question', async () => {
  await getVoiceStudyBridge()!.execute({ action: 'add_question', question: 'An unrelated question?' });
  expect(runtime.snapshot().report!.currentId).toBe('first');
  expect(runtime.snapshot().report!.questions).toHaveLength(2);
});

it('a late aggregate cannot reopen a report after returning to practice',async()=>{
 const analysis={content:'',language:'',organization:'',corrected:'',polished:''};
 const finished={...seed(),endedAt:new Date().toISOString(),attempts:[{id:'answer',questionId:'first',mediaId:'m',transcript:'answer',createdAt:new Date().toISOString(),analysis}]};
 jest.mocked(api.createPracticeReport).mockResolvedValue(finished);
 await runtime.create('icao4','free',[]);
 let resolve!:(r:PracticeReport)=>void;
 jest.mocked(api.summarizePracticeReport).mockImplementation(()=>new Promise(r=>{resolve=r}));
 const pending=runtime.summarize();await new Promise(r=>setTimeout(r,0));
 runtime.reset();
 resolve({...finished,overall:{overview:'old summary',dimensions:{} as never,attemptIds:['answer']}});
 await pending;
 expect(runtime.snapshot().report).toBeUndefined();expect(runtime.snapshot().summarizing).toBe(false);
});
