import type {
  PracticeReport,
  PracticeQuestion,
} from '@icao/contracts/voice-practice';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { PracticeRuntime } from '../practice/runtime';
import { practiceSelection } from '../practice/catalog';
import { getVoiceStudyBridge } from '../study-bridge';
import * as api from '../practice/client';
jest.mock('expo-crypto',()=>({randomUUID:()=> 'generated-question'}));
jest.mock('../practice/catalog', () => ({ practiceSelection: jest.fn() }));
jest.mock('../practice/client', () => ({
  retryPracticeAnswers: jest.fn(),
  createPracticeReport: jest.fn(),
  savePracticeReport: jest.fn(),
  savePracticeAnswer: jest.fn(),
  analyzePracticeAttempt: jest.fn(),
  summarizePracticeReport: jest.fn(),
}));
jest.mock('@/features/sync/learning-sync.native', () => ({
  captureLearningWriteContext: () => ({}), assertLearningWriteContext: jest.fn(),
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
  jest.mocked(api.analyzePracticeAttempt).mockReset();
  jest.mocked(api.summarizePracticeReport).mockReset();
  jest.mocked(api.createPracticeReport).mockResolvedValue(seed());
  jest
    .mocked(api.savePracticeReport)
    .mockImplementation(async (r) => ({ ...r, revision: r.revision + 1 }));
  jest
    .mocked(api.savePracticeAnswer)
    .mockImplementation(async (r, id, _asset, transcript) => ({
      attemptId: 'answer',
      report: {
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
      },
    }));
  runtime = new PracticeRuntime();
  await runtime.create('icao4', 'list', [q('first'), q('second')]);
});
afterEach(() => runtime.dispose());
it('saves a standalone answer on an ended report without regrading any answer or the aggregate', async () => {
  const ended = { ...seed(), endedAt: new Date().toISOString() };
  jest.mocked(api.retryPracticeAnswers).mockResolvedValueOnce(ended);
  await runtime.open(ended.id);
  await runtime.answer('first', {} as RecordingAsset, 'Manual recording');
  expect(runtime.snapshot().report?.attempts[0].transcript).toBe('Manual recording');
  expect(api.analyzePracticeAttempt).not.toHaveBeenCalled();
  expect(api.summarizePracticeReport).not.toHaveBeenCalled();
});

it('reviews only the current call recording when sync also brings in older unpaid attempts', async () => {
  const r = seed();
  const attempt = { questionId: 'first', mediaId: 'audio', transcript: 'answer', createdAt: r.createdAt };
  const report = { ...r, attempts: [{ ...attempt, id: 'another-device' }, { ...attempt, id: 'live' }] };
  jest.mocked(api.savePracticeAnswer).mockResolvedValueOnce({ report, attemptId: 'live' });
  jest.mocked(api.analyzePracticeAttempt).mockResolvedValue({
    ...report, attempts: [report.attempts[0], { ...report.attempts[1], analysis: {
      version: 5, content: '', language: '', organization: '', corrected: '', polished: '',
    } }],
  });
  runtime.authorizeConversation();
  await getVoiceStudyBridge()!.saveAnswer({} as RecordingAsset, 'answer');
  await runtime.finish();
  await settle();
  expect(jest.mocked(api.analyzePracticeAttempt).mock.calls).toEqual([[r.id, 'live']]);
  expect(api.summarizePracticeReport).not.toHaveBeenCalled();
});

it.each(['list', 'exam'] as const)('reviews an authorized %s and generates a single aggregate at the end', async mode => {
  const r = { ...seed(), mode };
  jest.mocked(api.retryPracticeAnswers).mockResolvedValueOnce(r);
  await runtime.open(r.id);
  runtime.authorizeConversation();
  jest.mocked(api.analyzePracticeAttempt).mockImplementation(async () => {
    const current = runtime.snapshot().report!;
    return { ...current, attempts: current.attempts.map(a => ({ ...a, analysis: {
      version: 5 as const, content: '', language: '', organization: '', corrected: '', polished: '',
    } })) };
  });
  jest.mocked(api.summarizePracticeReport).mockImplementation(async () => ({
    ...runtime.snapshot().report!,
    overall: { version: 5, overview: 'Done', dimensions: {} as never, attemptIds: ['answer'] },
  }));
  await getVoiceStudyBridge()!.saveAnswer({} as RecordingAsset, 'answer');
  await settle();
  expect(api.analyzePracticeAttempt).toHaveBeenCalledTimes(mode === 'exam' ? 0 : 1);
  expect(api.summarizePracticeReport).not.toHaveBeenCalled();
  await runtime.finish();
  await runtime.finish();
  await settle();
  expect(api.analyzePracticeAttempt).toHaveBeenCalledTimes(1);
  expect(api.summarizePracticeReport).toHaveBeenCalledTimes(1);
  expect(runtime.snapshot().report?.overall?.overview).toBe('Done');
});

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
it('switches without inventing an answer and rejects a stale selection after removal', async () => {
  await runtime.choose('second');
  expect(runtime.snapshot().report).toMatchObject({ currentId: 'second', attempts: [] });
  await runtime.remove('first');
  const saved = jest.mocked(api.savePracticeReport).mock.calls.length;
  await expect(runtime.choose('first')).rejects.toThrow('已不在当前题单');
  expect(runtime.snapshot().report).toMatchObject({ currentId: 'second', attempts: [] });
  expect(api.savePracticeReport).toHaveBeenCalledTimes(saved);
});

it('late analysis cannot replace newer questions or the current position', async () => {
  let resolve!: (r: PracticeReport) => void;
  jest.mocked(api.analyzePracticeAttempt).mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  runtime.authorizeConversation();
  await getVoiceStudyBridge()!.saveAnswer({} as RecordingAsset, 'My answer');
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
it('a delayed question save preserves feedback received while moving to the next question', async () => {
  let review!: (r: PracticeReport) => void;
  jest.mocked(api.analyzePracticeAttempt).mockImplementationOnce(() => new Promise(resolve => { review = resolve; }));
  runtime.authorizeConversation();
  await getVoiceStudyBridge()!.saveAnswer({} as RecordingAsset, 'My answer');
  const initial = runtime.snapshot().report!;
  const pendingReview = runtime.analyze('answer');
  let save!: () => void;
  const saving = new Promise<void>(started => {
    jest.mocked(api.savePracticeReport).mockImplementationOnce(report => new Promise(resolve => {
      save = () => resolve({ ...report, revision: report.revision + 1 });
      started();
    }));
  });
  const moving = runtime.choose('second');
  await saving;
  const analysis = { content: 'clear', language: '', organization: '', corrected: '', polished: '' };
  review({ ...initial, attempts: [{ ...initial.attempts[0], analysis }] });
  await pendingReview;
  save();
  await moving;
  expect(runtime.snapshot().report).toMatchObject({
    currentId: 'second', revision: initial.revision + 1, attempts: [{ id: 'answer', analysis }],
  });
  expect(api.analyzePracticeAttempt).toHaveBeenCalledTimes(1);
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

const scope = ['weather', 'abnormal', 'systems'];
const batch = (from: number, count = 5) => Array.from({ length: count }, (_, index) => {
  const id = 'q' + (from + index);
  const category = scope[(from + index - 1) % scope.length];
  return { ...q(id), category, source: { categoryId: category, topicId: category, cardId: id } };
});
const topicReport = (count = 5) => ({
  ...seed(), id: 'topics', currentId: 'q1', questions: batch(1, count), topicCategoryIds: scope,
});
const settle = async () => { for (let i = 0; i < 25; i++) await Promise.resolve(); };
const answerAndAdvance = async () => {
  await getVoiceStudyBridge()!.saveAnswer({} as RecordingAsset, 'answer');
  await getVoiceStudyBridge()!.execute({ action: 'next' });
  await settle();
};

describe('continuous practice from topic tags', () => {
  beforeEach(() => {
    jest.mocked(practiceSelection).mockReset().mockResolvedValue([]);
    jest.mocked(api.analyzePracticeAttempt).mockResolvedValue(seed());
    jest.mocked(api.retryPracticeAnswers).mockResolvedValue(topicReport());
  });

  it('prepares five more upon reaching question three, then question eight, without moving the microphone', async () => {
    jest.mocked(practiceSelection).mockResolvedValueOnce(batch(6)).mockResolvedValueOnce(batch(11));
    await runtime.open('topics');
    await answerAndAdvance();
    expect(practiceSelection).not.toHaveBeenCalled();
    await answerAndAdvance();
    expect(practiceSelection).toHaveBeenCalledTimes(1);
    expect(runtime.snapshot().report?.questions).toHaveLength(10);
    expect(runtime.snapshot().report?.currentId).toBe('q3');
    for (let answered = 3; answered <= 8; answered++) {
      const bridge = getVoiceStudyBridge()!;
      expect(JSON.parse(bridge.context).question).toBe('Original q' + answered);
      await answerAndAdvance();
    }
    expect(practiceSelection).toHaveBeenCalledTimes(2);
    expect(runtime.snapshot().report?.questions).toHaveLength(15);
    expect(runtime.snapshot().report?.attempts.map(a => a.questionId)).toEqual(batch(1, 8).map(q => q.id));
    expect(runtime.snapshot().report?.currentId).toBe('q9');
  });

  it('keeps manual additions first, ignores discussions, and deduplicates against edits made during a draw', async () => {
    let release!: (value: PracticeQuestion[]) => void;
    jest.mocked(practiceSelection).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    await runtime.open('topics');
    await runtime.remove('q4');
    expect(practiceSelection).not.toHaveBeenCalled();
    await runtime.remove('q5');
    await runtime.remove('q3');
    expect(practiceSelection).toHaveBeenCalledTimes(1);
    await getVoiceStudyBridge()!.execute({ action: 'add_question', kind: 'discussion', question: 'Explain?' });
    await runtime.add([q('manual')]);
    expect(runtime.snapshot().report?.currentId).toBe('q1');
    release([q('manual'), q('q4'), ...batch(6, 3)]);
    await settle();
    const report = runtime.snapshot().report!;
    expect(report.questions.filter(v => v.id === 'manual')).toHaveLength(1);
    expect(report.questions.filter(v => !v.removed && v.kind === 'practice').map(v => v.id))
      .toEqual(['q1', 'manual', 'q2', 'q6', 'q7', 'q8']);
    expect(JSON.parse(getVoiceStudyBridge()!.context)).toMatchObject({ topicCategories: scope, current: 1, total: 6 });
    await answerAndAdvance();
    expect(runtime.snapshot().report?.currentId).toBe('manual');
  });

  it('resumes only tagged queues, keeps playable questions after failure and retries on progress', async () => {
    jest.mocked(api.retryPracticeAnswers).mockResolvedValueOnce(topicReport(3));
    jest.mocked(practiceSelection).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(batch(4));
    await runtime.open('topics');
    await settle();
    expect(runtime.snapshot().report?.questions).toHaveLength(3);
    await answerAndAdvance();
    expect(runtime.snapshot().report?.questions).toHaveLength(8);
    expect(runtime.snapshot().report?.currentId).toBe('q2');
    expect(practiceSelection).toHaveBeenCalledTimes(2);
    jest.mocked(api.retryPracticeAnswers).mockResolvedValueOnce(seed());
    await runtime.open('report');
    await runtime.prepareConversation();
    expect(practiceSelection).toHaveBeenCalledTimes(2);
  });

  it('keeps generated fallback questions in scope, refuses repeats, and waits for the current draw first', async () => {
    jest.mocked(api.retryPracticeAnswers).mockResolvedValueOnce(topicReport(1));
    let release!: (value: PracticeQuestion[]) => void;
    jest.mocked(practiceSelection).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    await runtime.open('topics');
    await runtime.answer('q1', {} as RecordingAsset, 'answer');
    const next = getVoiceStudyBridge()!.execute({ action: 'next' });
    await settle();
    expect(runtime.snapshot().report?.currentId).toBe('q1');
    release([]);
    expect(await next).toContain('topicCategories');
    const register = (category: string, question: string) =>
      getVoiceStudyBridge()!.execute({ action: 'add_question', category, question });
    await register('outside', 'Why?');
    await register('weather', 'Original q1?');
    expect(runtime.snapshot().report?.questions).toHaveLength(1);
    await register('weather', 'How does icing affect performance?');
    expect(runtime.snapshot().report?.currentId).toBe('generated-question');
    expect(runtime.snapshot().report?.questions).toHaveLength(2);
  });

  it.each(['finish', 'reset', 'free', 'dispose'])('discards a late refill after %s', async transition => {
    let release!: (questions: PracticeQuestion[]) => void;
    jest.mocked(api.retryPracticeAnswers).mockResolvedValueOnce(topicReport(3));
    jest.mocked(practiceSelection).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    await runtime.open('topics');
    if (transition === 'finish') await runtime.finish();
    if (transition === 'reset') runtime.reset();
    if (transition === 'free') await runtime.mode('free');
    if (transition === 'dispose') runtime.dispose();
    jest.mocked(api.savePracticeReport).mockClear();
    release(batch(4));
    await settle();
    expect(api.savePracticeReport).not.toHaveBeenCalled();
  });
});

it('resumes after a saved answer, but an explicit replay still wins over automatic advancement', async () => {
  const report = { ...topicReport(), attempts: [{
    id: 'one', questionId: 'q1', mediaId: 'audio', transcript: 'answer', createdAt: new Date().toISOString(),
  }] };
  jest.mocked(api.retryPracticeAnswers).mockResolvedValueOnce(report);
  await runtime.open('topics');
  await runtime.prepareConversation();
  expect(runtime.snapshot().report?.currentId).toBe('q2');
  await runtime.choose('q1');
  await runtime.prepareConversation();
  expect(runtime.snapshot().report?.currentId).toBe('q1');
});

it('keeps an explicit free-chat break separate from the selected topic backlog until resume', async () => {
  jest.mocked(api.retryPracticeAnswers).mockResolvedValueOnce(topicReport());
  await runtime.open('topics');
  await runtime.mode('free');
  await getVoiceStudyBridge()!.execute({ action: 'add_question', question: 'Why fly?' });
  expect(runtime.snapshot().report?.currentId).toBe('generated-question');
  expect(JSON.parse(getVoiceStudyBridge()!.context).topicCategories).toBeUndefined();
  await answerAndAdvance();
  expect(runtime.snapshot().report?.currentId).toBeUndefined();
  expect(runtime.snapshot().report?.queueId).toBe('q1');
  await runtime.mode('list');
  expect(runtime.snapshot().report?.currentId).toBe('q1');
  expect(JSON.parse(getVoiceStudyBridge()!.context).topicCategories).toEqual(scope);
});
