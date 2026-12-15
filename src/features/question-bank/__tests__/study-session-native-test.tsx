import { act, renderHook, waitFor } from '@testing-library/react-native';
import data from '../data/question-bank.json';
import { peekStudyLoginPackage } from '../recording/login-continuation.native';
import { useStudySession } from '../hooks/useStudySession.native';
import { toStudyReviewPackage } from '../lib/study-review.native';
import type { LearningStore } from '../platform/learning-store.native';
import type { LearningRecord, QuestionBankDataset, QuestionBankStudyItem, QuestionBankStudyPackage } from '../types';
jest.mock('../recording/recording-repository', () => ({ recordingRepository: { cleanupSession: jest.fn(), discard: jest.fn(), retainSessionForLogin: jest.fn(), releaseSessionFromLogin: jest.fn() } }));
let mockSessionNumber = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `unique-${++mockSessionNumber}` }));
const dataset = data[0] as QuestionBankDataset;
const category = dataset.categories[0];
const topic = { ...category.topics[0], cards: category.topics[0].cards.slice(0, 3) };
function store(): LearningStore { return { getCardState: jest.fn(), getTopicStates: jest.fn(async () => ({})), saveCardState: jest.fn(async () => undefined), getRecords: jest.fn(async () => []), addRecord: jest.fn(async () => undefined) }; }
it('saves an AI recovery parent without ending study, then serializes final save under the same history id', async () => {
  const persistence = store();
  const hook = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
  await waitFor(() => expect(hook.result.current.cardState?.visited).toBe(true));
  let release!: () => void;
  jest.mocked(persistence.addRecord).mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  await act(async () => hook.result.current.updateAnswer('AI input'));
  let checkpoint!: Promise<void>;
  await act(async () => { checkpoint = hook.result.current.saveCheckpoint(); });
  expect(hook.result.current.report).toBeUndefined();
  await act(async () => hook.result.current.updateAnswer('final edited answer'));
  let final!: Promise<LearningRecord | undefined>;
  await act(async () => { final = hook.result.current.finish('abort'); });
  expect(persistence.addRecord).toHaveBeenCalledTimes(1);
  await act(async () => { release(); await checkpoint; await final; });
  const [first, second] = jest.mocked(persistence.addRecord).mock.calls.map(call => call[0]);
  expect(first.id).toBe(second.id); expect(first.studyReview?.answers[topic.cards[0].id]).toBe('AI input');
  expect(second.studyReview?.answers[topic.cards[0].id]).toBe('final edited answer'); expect(hook.result.current.report).toBe(second);
});
it('restores ordinary listening selections without counting old answers as a new attempt', async () => {
  const persistence = store();
  jest.mocked(persistence.getTopicStates).mockResolvedValue({ [topic.cards[0].id]: { visited: true, completed: true, selectedChoiceIndex: 1, note: '', updatedAt: '2026-08-01T00:00:00.000Z' } });
  const hook = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
  await waitFor(() => expect(hook.result.current.cardState?.visited).toBe(true));
  expect(hook.result.current.cardState?.selectedChoiceIndex).toBe(1);
  await act(async () => { await hook.result.current.finish('abort'); });
  const saved = jest.mocked(persistence.addRecord).mock.calls[0][0];
  expect(saved.studyReview?.items).toHaveLength(1);
  expect(saved.answeredCount).toBe(0); expect(saved.studiedCount).toBe(1);
  expect(saved.studyReview?.states[topic.cards[0].id]?.selectedChoiceIndex).toBeUndefined();
  expect(jest.mocked(persistence.saveCardState).mock.calls[0][2].completed).toBe(true);
});
it('opens the same ordered questions and answers, browsing creates nothing, re-practice saves a new idempotent record', async () => {
  const persistence = store();
  const hook = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
  await waitFor(() => expect(hook.result.current.cardState?.visited).toBe(true));
  await act(() => { hook.result.current.chooseOption(0); hook.result.current.updateAnswer('my answer'); });
  await act(() => hook.result.current.goTo(1));
  await act(() => hook.result.current.chooseOption(1));
  let original: LearningRecord | undefined;
  await act(async () => { [original] = await Promise.all([hook.result.current.finish('abort'), hook.result.current.finish('abort')]); });
  expect(persistence.addRecord).toHaveBeenCalledTimes(1);
  const before = JSON.stringify(original);
  await hook.unmount();
  const replayStore = store();
  const studyPackage = toStudyReviewPackage(original!)!;
  const review = await renderHook(() => useStudySession({ studyPackage, store: replayStore }));
  await waitFor(() => expect(review.result.current.hydrated).toBe(true));
  expect(review.result.current.items.map(item => item.card.id)).toEqual(original!.studyReview!.items.map(item => item.card.id));
  expect(review.result.current.answerText).toBe('my answer');
  expect(review.result.current.cardState?.selectedChoiceIndex).toBe(0);
  expect(review.result.current.revealed).toBe(true);
  await act(() => { review.result.current.toggleAnswers(); review.result.current.setToolMode('tags'); });
  await act(() => review.result.current.goTo(1));
  await act(async () => { await review.result.current.finish('abort'); });
  expect(replayStore.addRecord).not.toHaveBeenCalled();
  expect(replayStore.saveCardState).not.toHaveBeenCalled();
  await act(() => review.result.current.goTo(0));
  await act(() => { review.result.current.chooseOption(1); review.result.current.updateAnswer('changed'); });
  await act(async () => { await Promise.all([review.result.current.finish('complete'), review.result.current.finish('complete')]); });
  const saved = jest.mocked(replayStore.addRecord).mock.calls[0][0];
  expect(replayStore.addRecord).toHaveBeenCalledTimes(1);
  expect(saved.id).not.toBe(original!.id);
  expect(saved.sessionId).not.toBe(original!.sessionId);
  expect(saved.studyReview?.items).toHaveLength(2);
  expect(saved.studyReview?.answers[topic.cards[0].id]).toBe('changed');
  expect(saved.studyReview?.states[topic.cards[0].id]?.selectedChoiceIndex).toBe(1);
  expect(saved.studyReview?.states[topic.cards[1].id]?.selectedChoiceIndex).toBe(1);
  expect(saved.recordType).toBe('session');
  expect(JSON.stringify(original)).toBe(before);
  expect(replayStore.saveCardState).toHaveBeenCalledWith(topic.id, topic.cards[0].id, expect.any(Object), dataset.id, expect.anything());
});

it('reopens exam questions as ordinary study without the old grade and gives each opening a new identity', async () => {
  const persistence = store();
  const paper = examPaper();
  const exam = await renderHook(() => useStudySession({ studyPackage: paper, store: persistence }));
  await waitFor(() => expect(exam.result.current.hydrated).toBe(true));
  await act(async () => { await exam.result.current.finish('abort'); });
  const original = exam.result.current.report!;
  const replay = toStudyReviewPackage(original)!;
  expect(toStudyReviewPackage(original)!.id).not.toBe(replay.id);
  const replayStore = store();
  const session = await renderHook(() => useStudySession({ studyPackage: replay, store: replayStore }));
  await waitFor(() => expect(session.result.current.hydrated).toBe(true));
  expect(session.result.current.examMode).toBe(false);
  await act(() => session.result.current.goTo(3));
  await act(() => session.result.current.goTo(1));
  expect(session.result.current.currentIndex).toBe(1);
  await act(async () => { await session.result.current.saveCheckpoint(); });
  await act(async () => { await session.result.current.finish('abort'); });
  const [checkpoint, final] = jest.mocked(replayStore.addRecord).mock.calls.map(call => call[0]);
  expect(checkpoint.id).toBe(final.id);
  expect(final.id).not.toBe(original.id);
  expect(final.mockExam).toBeUndefined();
  expect(final.recordType).toBe('session');
  expect(final.studyReview?.items).toHaveLength(21);
});
it('a formally started mock saves the entire paper including unvisited and unanswered questions', async () => {
  const persistence = store();
  const studyPackage: QuestionBankStudyPackage = { id: 'exam-1', startedAt: new Date().toISOString(), progressMode: 'session-only', items: topic.cards.map(card => ({ id: card.id, dataset, category, topic, card })), record: { bankId: 'mock_exam', bankTitle: '模拟考试', categoryTitle: 'ICAO 4 初考', topicTitle: '听力', recordType: 'mock_exam' } };
  const hook = await renderHook(() => useStudySession({ studyPackage, store: persistence }));
  await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
  await act(async () => { await hook.result.current.finish('abort'); });
  const saved = jest.mocked(persistence.addRecord).mock.calls[0][0];
  expect(saved.studyReview?.items).toHaveLength(3); expect(saved.answeredCount).toBe(0); expect(saved.reason).toBe('abort');
  expect(persistence.saveCardState).not.toHaveBeenCalled();
});
it('load failure creates no empty history and retrying persistence reuses the same report id', async () => {
  const persistence = store(); jest.mocked(persistence.getTopicStates).mockRejectedValueOnce(new Error('unavailable'));
  const hook = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
  await waitFor(() => expect(hook.result.current.loadError).toBeTruthy());
  await act(async () => { await hook.result.current.finish('abort'); });
  expect(persistence.addRecord).not.toHaveBeenCalled();
  await act(() => hook.result.current.retryHydration());
  await waitFor(() => expect(hook.result.current.cardState?.visited).toBe(true));
  jest.mocked(persistence.addRecord).mockRejectedValueOnce(new Error('disk_full'));
  await act(async () => { await expect(hook.result.current.finish('abort')).rejects.toThrow('disk_full'); });
  await act(async () => { await hook.result.current.finish('abort'); });
  expect(jest.mocked(persistence.addRecord).mock.calls[0][0].id).toBe(jest.mocked(persistence.addRecord).mock.calls[1][0].id);
});

function examPaper(mixed = true): QuestionBankStudyPackage {
  const cards = Array.from({ length: 20 }, (_, index) => ({ id: `listen-${index}`, taskTitle: '听力', audioText: 'Question', choices: ['A', 'B'], correctChoiceIndex: 0 }));
  const listeningTopic = { ...topic, cards };
  const items: QuestionBankStudyItem[] = cards.map(card => ({ id: `attempt-${card.id}`, dataset, category, topic: listeningTopic, card }));
  if (mixed) items.push({ ...items[0], id: 'attempt-opi-1', dataset: { ...dataset, id: 'opi' }, card: { ...items[0].card, id: 'opi-1', choices: undefined, correctChoiceIndex: undefined } });
  return { id: 'fixed-exam', startedAt: '2026-09-09T00:00:00.000Z', progressMode: 'session-only', items, record: { id: 'fixed-record', recordType: 'mock_exam', bankId: 'mock_exam', bankTitle: '模拟考试', categoryTitle: 'ICAO 4 初考', topicTitle: '听力、OPI', mockExam: { examType: 'icao4-first', mode: 'custom', moduleIds: mixed ? ['listening', 'opi'] : ['listening'], sectionCounts: [] } } };
}
it('locks previous questions and tools, permits unanswered forward, and publishes listening only after formal submission of question 20', async () => {
  const persistence = store();
  const paper = examPaper();
  const hook = await renderHook(() => useStudySession({ studyPackage: paper, store: persistence }));
  await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
  await act(() => { hook.result.current.goTo(4); hook.result.current.revealCurrent(); hook.result.current.setToolMode('highlight'); });
  expect(hook.result.current.currentIndex).toBe(0); expect(hook.result.current.revealed).toBe(false); expect(hook.result.current.toolMode).toBeUndefined();
  let premature: LearningRecord | undefined;
  await act(async () => { premature = await hook.result.current.saveListeningResult(); });
  expect(premature).toBeUndefined(); expect(persistence.addRecord).not.toHaveBeenCalled();
  const oldChoose = hook.result.current.chooseOption;
  for (let index = 0; index < 20; index += 1) {
    if (index % 2 === 0) await act(() => hook.result.current.chooseOption(0));
    if (index < 19) await act(() => hook.result.current.goTo(index + 1));
  }
  expect(hook.result.current.currentIndex).toBe(19);
  await act(() => { hook.result.current.goTo(0); hook.result.current.goTo(20); oldChoose(1); });
  expect(hook.result.current.currentIndex).toBe(19); expect(hook.result.current.states['attempt-listen-0'].selectedChoiceIndex).toBe(0);
  expect(hook.result.current.revealed).toBe(false);
  let checkpoint: LearningRecord | undefined;
  await act(async () => { checkpoint = await hook.result.current.saveListeningResult(); });
  expect(checkpoint?.mockExam?.listeningResult).toEqual({ answeredCount: 10, correctCount: 10, score: 25, level: 4, totalCount: 20 });
  await act(() => { hook.result.current.chooseOption(0); hook.result.current.goTo(20); });
  expect(hook.result.current.currentIndex).toBe(20); expect(hook.result.current.states['attempt-listen-19']?.selectedChoiceIndex).toBeUndefined();
  await act(async () => { await hook.result.current.finish('abort'); });
  const final = hook.result.current.report!;
  expect(final.id).toBe(checkpoint!.id); expect(final.sessionId).toBe(checkpoint!.sessionId);
  expect(final.mockExam?.listeningResult).toEqual(checkpoint!.mockExam!.listeningResult);
  expect(final.reason).toBe('abort'); expect(final.studyReview?.items).toHaveLength(21); expect(final.answeredCount).toBe(10);
});
it('early listening termination omits a grade; formally submitting 20 unanswered questions yields a complete zero-score result', async () => {
  const paper = examPaper(false); const earlyStore = store(); const fullStore = store();
  const early = await renderHook(() => useStudySession({ studyPackage: paper, store: earlyStore }));
  await waitFor(() => expect(early.result.current.hydrated).toBe(true));
  await act(async () => { early.result.current.chooseOption(0); await early.result.current.finish('abort'); });
  expect(early.result.current.report?.mockExam?.listeningResult).toBeUndefined();
  expect(early.result.current.report?.reason).toBe('abort'); await early.unmount();
  const full = await renderHook(() => useStudySession({ studyPackage: paper, store: fullStore }));
  await waitFor(() => expect(full.result.current.hydrated).toBe(true));
  for (let index = 1; index < 20; index += 1) await act(() => full.result.current.goTo(index));
  await act(async () => { await full.result.current.saveListeningResult(); await full.result.current.finish('complete'); });
  expect(full.result.current.report?.mockExam?.listeningResult).toMatchObject({ score: 0, answeredCount: 0, level: 2 });
  expect(full.result.current.report?.reason).toBe('complete');
});

it('saving a new local comparison on a historical answer creates its own parent record', async () => {
  const original: LearningRecord = { id: 'old-comparison', sessionId: 'old-session', bankId: dataset.id, bankTitle: dataset.title, categoryTitle: category.name, topicTitle: topic.name, totalCount: 1, completedCount: 1, correctCount: 0, durationSeconds: 1, reason: 'complete', createdAt: '2026-01-01T00:00:00Z', studyReview: { schemaVersion: 1, items: [{ id: topic.cards[0].id, card: topic.cards[0], dataset, category, topic }], states: {}, answers: { [topic.cards[0].id]: 'original answer' } } };
  const persistence = store(); const studyPackage = toStudyReviewPackage(original)!;
  const hook = await renderHook(() => useStudySession({ studyPackage, store: persistence }));
  await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
  await act(() => hook.result.current.markFeedback());
  await act(async () => { await hook.result.current.finish('complete'); });
  expect(persistence.addRecord).toHaveBeenCalledTimes(1);
  expect(hook.result.current.report?.id).not.toBe(original.id);
  expect(hook.result.current.report?.feedbackCount).toBe(1);
  expect(hook.result.current.report?.studyReview?.answers[topic.cards[0].id]).toBe('original answer');
});

it('resumes ordinary listening by stable card identity with its selected option, and explicit links win', async () => {
  const persistence = store();
  jest.mocked(persistence.getTopicStates).mockResolvedValue({
    [topic.cards[2].id]: { visited: true, completed: true, selectedChoiceIndex: 1, note: '', updatedAt: '2026-10-01T10:00:00.000Z', lastVisitedAt: '2026-10-01T10:00:00.000Z' },
  });
  const hook = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
  await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
  expect(hook.result.current.currentIndex).toBe(2);
  expect(hook.result.current.cardState?.selectedChoiceIndex).toBe(1);
  await act(() => hook.result.current.goTo(0));
  await waitFor(() => expect(persistence.saveCardState).toHaveBeenCalledWith(topic.id, topic.cards[0].id, expect.objectContaining({ lastVisitedAt: expect.any(String) }), dataset.id, expect.anything()));
  await hook.unmount();
  const linked = await renderHook(() => useStudySession({ dataset, category, topic, initialCardId: topic.cards[1].id, store: persistence }));
  await waitFor(() => expect(linked.result.current.hydrated).toBe(true));
  expect(linked.result.current.currentIndex).toBe(1);
});

it('preserves the best available resume position for records saved by older clients', async () => {
  const persistence = store();
  jest.mocked(persistence.getTopicStates).mockResolvedValue({
    [topic.cards[1].id]: { visited: true, completed: true, note: 'Old note', updatedAt: '2026-09-01T10:00:00.000Z' },
    [topic.cards[2].id]: { visited: false, completed: false, note: 'Unvisited annotation', updatedAt: '2026-09-02T10:00:00.000Z' },
  });
  const hook = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
  await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
  expect(hook.result.current.currentIndex).toBe(1);
  expect(hook.result.current.cardState?.selectedChoiceIndex).toBeUndefined();
});

it('keeps progress and recording evidence on the original card when topic order changes', async () => {
  const persistence = store();
  const originalCard = topic.cards[2];
  const reordered = { ...topic, cards: [originalCard, topic.cards[0], topic.cards[1]] };
  jest.mocked(persistence.getTopicStates).mockResolvedValue({
    [originalCard.id]: { visited: true, completed: true, selectedChoiceIndex: 1, recorded: true, recordingDurationMillis: 3200, note: '', updatedAt: '2026-10-21T10:00:00.000Z', lastVisitedAt: '2026-10-21T10:00:00.000Z' },
  });
  const hook = await renderHook(() => useStudySession({ dataset, category, topic: reordered, store: persistence }));
  await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
  expect(hook.result.current.currentIndex).toBe(0);
  expect(hook.result.current.card.id).toBe(originalCard.id);
  expect(hook.result.current.card.audio).toBe(originalCard.audio);
  await waitFor(() => expect(persistence.saveCardState).toHaveBeenCalledWith(topic.id, originalCard.id, expect.objectContaining({ completed: true, selectedChoiceIndex: 1, recorded: true, recordingDurationMillis: 3200 }), dataset.id, expect.anything()));
  await hook.unmount();
});

it('exposes cumulative listening choices without adding unvisited questions to this attempt', async () => {
  const persistence = store();
  jest.mocked(persistence.getTopicStates).mockResolvedValue({[topic.cards[1].id]: {visited:true,completed:true,selectedChoiceIndex:1,note:'',updatedAt:'2026-08-01T00:00:00.000Z'}});
  const hook = await renderHook(() => useStudySession({dataset,category,topic,store:persistence,initialCardId:topic.cards[0].id}));
  await waitFor(() => expect(hook.result.current.cardState?.visited).toBe(true));
  expect(hook.result.current.learnedIndexes).toEqual(new Set([0,1]));
  expect(hook.result.current.states[topic.cards[1].id]?.selectedChoiceIndex).toBe(1);
  expect(hook.result.current.visitedIndexes).toEqual(new Set([0]));
});

it('opens the selected item in a complete answer-card package without marking other questions visited', async () => {
  const persistence=store();
  const items=topic.cards.map(card=>({id:card.id,dataset,category,topic,card}));
  const studyPackage:QuestionBankStudyPackage={id:'answer-card-return',startedAt:new Date().toISOString(),progressMode:'persistent',initialItemId:items[2].id,items,record:{bankId:dataset.id,bankTitle:dataset.title,categoryTitle:category.name,topicTitle:topic.name,recordType:'session'}};
  const hook=await renderHook(()=>useStudySession({studyPackage,store:persistence}));
  await waitFor(()=>expect(hook.result.current.hydrated).toBe(true));
  expect(hook.result.current.currentIndex).toBe(2);
  expect(hook.result.current.items.map(item=>item.id)).toEqual(items.map(item=>item.id));
  expect(hook.result.current.learnedIndexes.has(0)).toBe(false);
  expect(hook.result.current.learnedIndexes.has(2)).toBe(true);
});

it('restores the actual RecordingAsset and answer after the guest study screen unmounts for login', async () => {
  const persistence = store();
  const first = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
  await waitFor(() => expect(first.result.current.hydrated).toBe(true));
  const asset = { byteSize: 64044, cardId: topic.cards[0].id, createdAt: '2026-10-25T00:00:00.000Z', durationMillis: 2000,
    format: 'wav' as const, id: 'committed-asset', mimeType: 'audio/wav', sessionId: first.result.current.sessionId,
    storageKind: 'native-file' as const, uri: `file:///cache/icao-recordings/${first.result.current.sessionId}/committed.wav` };
  await act(async () => { first.result.current.recordAnswer(asset); first.result.current.updateAnswer('My recorded answer'); });
  let token = '';
  await act(async () => { token = await first.result.current.prepareLogin(); });
  const previousSession = first.result.current.sessionId;
  await first.unmount();
  const restored = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence, loginResume: token }));
  await waitFor(() => expect(restored.result.current.hydrated).toBe(true));
  expect(restored.result.current.recording).toEqual(asset);
  expect(restored.result.current.answerText).toBe('My recorded answer');
  expect(restored.result.current.sessionId).toBe(previousSession);
});

it('retries progress before completion and never commits a report while local progress remains unsaved', async () => {
  const persistence = store();
  jest.mocked(persistence.saveCardState).mockRejectedValue(new Error('disk_busy'));
  const hook = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
  await waitFor(() => expect(hook.result.current.saveFailure).toBeDefined());
  await act(async () => {
    await expect(hook.result.current.finish('complete')).rejects.toThrow('learning_progress_save_failed');
  });
  expect(persistence.addRecord).not.toHaveBeenCalled();
  expect(hook.result.current.report).toBeUndefined();
  jest.mocked(persistence.saveCardState).mockResolvedValue(undefined);
  await act(async () => { await hook.result.current.finish('complete'); });
  expect(persistence.addRecord).toHaveBeenCalledTimes(1);
  expect(hook.result.current.saveFailure).toBeUndefined();
  expect(hook.result.current.report).toBeDefined();
});

it('keeps failed progress for earlier cards when a later card saves successfully', async () => {
  const persistence = store();
  jest.mocked(persistence.saveCardState).mockImplementation(async (_topic, id) => {
    if (id === topic.cards[0].id) throw new Error('disk_busy');
  });
  const hook = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
  await waitFor(() => expect(hook.result.current.saveFailure).toBeDefined());
  await act(async () => hook.result.current.goTo(1));
  await act(async () => {
    await expect(hook.result.current.finish('complete')).rejects.toThrow('learning_progress_save_failed');
  });
  expect(persistence.addRecord).not.toHaveBeenCalled();
  jest.mocked(persistence.saveCardState).mockResolvedValue(undefined);
  await act(async () => { await hook.result.current.finish('complete'); });
  expect(persistence.addRecord).toHaveBeenCalledTimes(1);
});

it('keeps all answered questions and the current position when the same account logs back in', async () => {
  const persistence = store();
  const first = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence, accountId: 'student-a' }));
  await waitFor(() => expect(first.result.current.cardState?.visited).toBe(true));
  await act(() => first.result.current.updateAnswer('first answer'));
  await act(() => first.result.current.goTo(1));
  await act(() => first.result.current.updateAnswer('second answer'));
  let token = '';
  await act(async () => { token = await first.result.current.prepareLogin(); });
  const id = first.result.current.sessionId;
  await first.unmount();
  const resumed = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence, accountId: 'student-a', loginResume: token }));
  await waitFor(() => expect(resumed.result.current.hydrated).toBe(true));
  expect(resumed.result.current.currentIndex).toBe(1);
  expect(resumed.result.current.visitedIndexes).toEqual(new Set([0, 1]));
  expect(resumed.result.current.answerText).toBe('second answer');
  expect(resumed.result.current.sessionId).toBe(id);
  await act(async () => { await resumed.result.current.finish('abort'); });
  expect(resumed.result.current.report?.studyReview?.answers).toMatchObject({
    [topic.cards[0].id]: 'first answer', [topic.cards[1].id]: 'second answer',
  });
  expect(resumed.result.current.report?.studiedCount).toBe(2);
});

it('never transfers a retained signed-in answer to a different account', async () => {
  const persistence = store();
  const first = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence, accountId: 'student-a' }));
  await waitFor(() => expect(first.result.current.cardState?.visited).toBe(true));
  await act(() => first.result.current.updateAnswer('private answer'));
  let token = '';
  await act(async () => { token = await first.result.current.prepareLogin(); });
  await first.unmount();
  const next = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence, accountId: 'student-b', loginResume: token }));
  await waitFor(() => expect(next.result.current.hydrated).toBe(true));
  expect(next.result.current.answerText).toBe('');
});

it('resumes the original filtered collection even if the live collection changes during login', async () => {
  const persistence = store();
  const items = [topic.cards[0], topic.cards[2]].map(card => ({ id: `${dataset.id}:${card.id}`, card, dataset, category, topic }));
  const studyPackage: QuestionBankStudyPackage = { id: 'frozen-collection', startedAt: new Date().toISOString(), progressMode: 'persistent', items,
    record: { bankId: dataset.id, bankTitle: '我的标注', categoryTitle: '收藏范围', topicTitle: '收藏范围', recordType: 'session' } };
  const first = await renderHook(() => useStudySession({ studyPackage, store: persistence, accountId: 'student-a' }));
  await waitFor(() => expect(first.result.current.cardState?.visited).toBe(true));
  await act(() => first.result.current.updateAnswer('first collection answer'));
  await act(() => first.result.current.goTo(1));
  let token = '';
  await act(async () => { token = await first.result.current.prepareLogin('/annotations'); });
  const continuation = peekStudyLoginPackage(token, 'student-a');
  const original = continuation?.studyPackage;
  expect(original).toBe(studyPackage);
  if (!original) throw new Error('Missing original study package');
  expect(continuation?.returnPath).toBe('/annotations');
  expect(peekStudyLoginPackage(token, 'student-b')).toBeUndefined();
  await first.unmount();
  const resumed = await renderHook(() => useStudySession({ studyPackage: original, store: persistence, accountId: 'student-a', loginResume: token }));
  await waitFor(() => expect(resumed.result.current.hydrated).toBe(true));
  expect(resumed.result.current.items.map(item => item.card.id)).toEqual([topic.cards[0].id, topic.cards[2].id]);
  expect(resumed.result.current.currentIndex).toBe(1);
  await act(() => resumed.result.current.goTo(0));
  expect(resumed.result.current.answerText).toBe('first collection answer');
});


it('keeps a saved listening selection across return and finish while a fresh mock remains unanswered', async () => {
  const persistence = store();
  const saved: Record<string, import('../types').CardLearningState> = {};
  jest.mocked(persistence.getTopicStates).mockImplementation(async () => ({ ...saved }));
  jest.mocked(persistence.saveCardState).mockImplementation(async (_topic, cardId, state) => { saved[cardId] = state; });
  for (const reason of ['abort', 'complete'] as const) {
    const practice = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
    await waitFor(() => expect(practice.result.current.hydrated).toBe(true));
    await act(() => practice.result.current.chooseOption(2));
    await act(async () => { await practice.result.current.finish(reason); });
    await practice.unmount();
    const resumed = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
    await waitFor(() => expect(resumed.result.current.hydrated).toBe(true));
    expect(resumed.result.current.cardState?.selectedChoiceIndex).toBe(2);
    expect(resumed.result.current.revealed).toBe(true);
    await act(() => resumed.result.current.goTo(1));
    await act(() => resumed.result.current.goTo(0));
    expect(resumed.result.current.cardState?.selectedChoiceIndex).toBe(2);
    await resumed.unmount();
  }
  const paper = examPaper();
  const mock = await renderHook(() => useStudySession({ studyPackage: paper, store: persistence }));
  await waitFor(() => expect(mock.result.current.hydrated).toBe(true));
  expect(mock.result.current.cardState?.selectedChoiceIndex).toBeUndefined();
  expect(mock.result.current.revealed).toBe(false);
});

it('shares answer and memorize state while allowing autoplay to be disabled independently', async () => {
  const persistence = store();
  const hook = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
  await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
  await act(() => hook.result.current.setMemorizeMode(true));
  expect(hook.result.current.autoReveal).toBe(true);
  expect(hook.result.current.revealed).toBe(true);
  await act(() => hook.result.current.setAutoPlay(false));
  const token = hook.result.current.playRequestToken;
  await act(() => hook.result.current.goTo(1));
  expect(hook.result.current.playRequestToken).toBe(token);
  expect(hook.result.current.revealed).toBe(true);
  await act(() => hook.result.current.toggleAnswers());
  expect(hook.result.current.autoReveal).toBe(false);
  await act(() => hook.result.current.goTo(2));
  expect(hook.result.current.revealed).toBe(false);
  await act(() => hook.result.current.setAutoPlay(true));
  await act(() => hook.result.current.goTo(0));
  expect(hook.result.current.playRequestToken).toBeGreaterThan(token);
});

it.each([
  { resumePractice: true, link: undefined, expected: 2 },
  { resumePractice: true, link: 1, expected: 1 },
  { resumePractice: false, link: undefined, expected: 0 },
])('resumes multi-topic practice only when opted in, respecting explicit links ($resumePractice, $link)', async ({ resumePractice, link, expected }) => {
  const persistence = store();
  const other = { ...topic, id: 'another-topic' };
  jest.mocked(persistence.getTopicStates).mockImplementation(async info => info.id === other.id ? {
    [topic.cards[2].id]: { visited: true, completed: true, note: '', updatedAt: '2026-10-01T10:00:00.000Z' },
  } : {});
  const studyPackage: QuestionBankStudyPackage = {
    id: 'combined', startedAt: new Date().toISOString(), progressMode: 'persistent', resumePractice,
    initialItemId: link === undefined ? undefined : topic.cards[link].id,
    items: topic.cards.map((card, index) => ({ id: card.id, card, dataset, category, topic: index === 2 ? other : topic })),
    record: { bankId: dataset.id, bankTitle: dataset.title, categoryTitle: category.name, topicTitle: topic.name, recordType: 'session' },
  };
  const hook = await renderHook(() => useStudySession({ studyPackage, store: persistence }));
  await waitFor(() => expect(persistence.saveCardState).toHaveBeenCalled());
  expect(hook.result.current.currentIndex).toBe(expected);
  const [topicId, cardId, state] = jest.mocked(persistence.saveCardState).mock.calls[0];
  expect(topicId).toBe(studyPackage.items[expected].topic.id);
  expect(cardId).toBe(studyPackage.items[expected].card.id);
  if (resumePractice) expect(state.lastVisitedAt).toEqual(expect.any(String));
  else expect(state.lastVisitedAt).toBeUndefined();
});


it('keeps answers and reveal state when toggling translations and moving between questions', async () => {
  const persistence = store();
  const hook = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
  await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
  await act(() => hook.result.current.chooseOption(1));
  await act(() => hook.result.current.setShowTranslation(false));
  expect(hook.result.current.showTranslation).toBe(false);
  expect(hook.result.current.revealed).toBe(true);
  await act(() => hook.result.current.goTo(1));
  expect(hook.result.current.showTranslation).toBe(false);
  await act(() => hook.result.current.goTo(0));
  await act(() => hook.result.current.setShowTranslation(true));
  expect(hook.result.current.showTranslation).toBe(true);
  expect(hook.result.current.revealed).toBe(true);
  expect(hook.result.current.cardState?.selectedChoiceIndex).toBe(1);
});

it('never scores a previously saved correct selection as an answer in this attempt', async () => {
  const persistence = store();
  const card = topic.cards[0];
  expect(card.correctChoiceIndex).toBeDefined();
  jest.mocked(persistence.getTopicStates).mockResolvedValue({
    [card.id]: { visited: true, completed: true, selectedChoiceIndex: card.correctChoiceIndex, note: '', updatedAt: '2026-10-30' },
  });
  const hook = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
  await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
  expect(hook.result.current.cardState?.selectedChoiceIndex).toBe(card.correctChoiceIndex);
  await act(async () => { await hook.result.current.finish('abort'); });
  expect(hook.result.current.report).toMatchObject({ answeredCount: 0, studiedCount: 1, correctCount: 0 });
});

it('keeps prior progress out of the saved attempt when the learner returns from login', async () => {
  const persistence = store();
  const previous = Object.fromEntries(topic.cards.map(card => [card.id, {
    visited: true, completed: true, selectedChoiceIndex: card.correctChoiceIndex, note: '', updatedAt: '2026-10-30',
  }]));
  jest.mocked(persistence.getTopicStates).mockResolvedValue(previous);
  const first = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
  await waitFor(() => expect(first.result.current.hydrated).toBe(true));
  await act(() => first.result.current.goTo(1));
  await act(() => first.result.current.chooseOption(topic.cards[1].correctChoiceIndex!));
  await act(() => first.result.current.markFeedback());
  let token = '';
  await act(async () => { token = await first.result.current.prepareLogin(); });
  await first.unmount();
  const resumed = await renderHook(() => useStudySession({ dataset, category, topic, loginResume: token, store: persistence }));
  await waitFor(() => expect(resumed.result.current.hydrated).toBe(true));
  expect(resumed.result.current.currentIndex).toBe(1);
  expect(resumed.result.current.learnedIndexes.size).toBe(3);
  await act(async () => { await resumed.result.current.finish('complete'); });
  expect(resumed.result.current.report).toMatchObject({ totalCount: 2, studiedCount: 2, answeredCount: 1, correctCount: 1, feedbackCount: 1 });
});

it('restores the edited re-practice attempt after login without rolling back to the source report', async () => {
  const originalStore = store();
  const original = await renderHook(() => useStudySession({ dataset, category, topic, store: originalStore }));
  await waitFor(() => expect(original.result.current.hydrated).toBe(true));
  await act(() => original.result.current.chooseOption(0));
  await act(async () => { await original.result.current.finish('complete'); });
  const record = original.result.current.report!;
  const studyPackage = toStudyReviewPackage(record)!;
  await original.unmount();
  const persistence = store();
  const first = await renderHook(() => useStudySession({ studyPackage, accountId: 'student-a', store: persistence }));
  await waitFor(() => expect(first.result.current.hydrated).toBe(true));
  await act(() => { first.result.current.chooseOption(1); first.result.current.updateAnswer('Edited after opening history'); });
  let token = '';
  await act(async () => { token = await first.result.current.prepareLogin(); });
  await first.unmount();
  const resumed = await renderHook(() => useStudySession({ studyPackage, loginResume: token, accountId: 'student-a', store: persistence }));
  await waitFor(() => expect(resumed.result.current.hydrated).toBe(true));
  expect(resumed.result.current.cardState?.selectedChoiceIndex).toBe(1);
  expect(resumed.result.current.answerText).toBe('Edited after opening history');
  await act(async () => { await resumed.result.current.finish('complete'); });
  expect(resumed.result.current.report?.reason).toBe('complete');
  expect(record.studyReview?.states[topic.cards[0].id]?.selectedChoiceIndex).toBe(0);
});

it('retains a formally submitted listening score when resuming the next module after login', async () => {
  const persistence = store(), studyPackage = examPaper();
  const first = await renderHook(() => useStudySession({ studyPackage, store: persistence }));
  await waitFor(() => expect(first.result.current.hydrated).toBe(true));
  await act(() => first.result.current.chooseOption(0));
  for (let index = 1; index < 20; index += 1) await act(() => first.result.current.goTo(index));
  let checkpoint: LearningRecord | undefined;
  await act(async () => { checkpoint = await first.result.current.saveListeningResult(); });
  expect(checkpoint?.mockExam?.listeningResult?.correctCount).toBe(1);
  await act(() => first.result.current.goTo(20));
  let token = '';
  await act(async () => { token = await first.result.current.prepareLogin(); });
  await first.unmount();
  const resumed = await renderHook(() => useStudySession({ studyPackage, loginResume: token, store: persistence }));
  await waitFor(() => expect(resumed.result.current.hydrated).toBe(true));
  expect(resumed.result.current.currentIndex).toBe(20);
  await act(async () => { await resumed.result.current.finish('complete'); });
  expect(resumed.result.current.report?.mockExam?.listeningResult).toEqual(checkpoint?.mockExam?.listeningResult);
});

it('does not create a second record for browsing and logging back into a historical review', async () => {
  const source = store();
  const original = await renderHook(() => useStudySession({ dataset, category, topic, store: source }));
  await waitFor(() => expect(original.result.current.hydrated).toBe(true));
  await act(async () => { await original.result.current.finish('complete'); });
  const studyPackage = toStudyReviewPackage(original.result.current.report!)!;
  await original.unmount();
  const persistence = store();
  const first = await renderHook(() => useStudySession({ studyPackage, store: persistence }));
  await waitFor(() => expect(first.result.current.hydrated).toBe(true));
  let token = '';
  await act(async () => { token = await first.result.current.prepareLogin(); });
  await first.unmount();
  const resumed = await renderHook(() => useStudySession({ studyPackage, loginResume: token, store: persistence }));
  await waitFor(() => expect(resumed.result.current.hydrated).toBe(true));
  await act(async () => { await resumed.result.current.finish('abort'); });
  expect(persistence.addRecord).not.toHaveBeenCalled();
});

it('clears the old transcript before an immediate checkpoint on re-recording', async () => {
  const persistence = store();
  const first = await renderHook(() => useStudySession({ dataset, category, topic, store: persistence }));
  await waitFor(() => expect(first.result.current.hydrated).toBe(true));
  const asset = { byteSize: 64044, cardId: topic.cards[0].id, createdAt: '2026-10-25T00:00:00.000Z', durationMillis: 2000,
    format: 'wav' as const, id: 'committed-asset', mimeType: 'audio/wav', sessionId: first.result.current.sessionId,
    storageKind: 'native-file' as const, uri: `file:///cache/icao-recordings/${first.result.current.sessionId}/committed.wav` };
  await act(() => first.result.current.updateAnswer('discarded transcript'));
  await act(async () => {
    await first.result.current.recordAnswer(asset);
    await first.result.current.saveCheckpoint();
  });
  const saved = jest.mocked(persistence.addRecord).mock.calls[0][0];
  expect(saved.studyReview?.answers[asset.cardId]).toBe('');
  expect(saved.studyReview?.states[asset.cardId]?.recorded).toBe(true);
});
