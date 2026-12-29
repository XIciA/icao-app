/* eslint-disable import/first */
const mockValues = new Map<string, string>();
const mockApiRequest = jest.fn();

jest.mock('expo-sqlite/kv-store', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockValues.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => { mockValues.set(key, value); }),
    removeItem: jest.fn(async (key: string) => { mockValues.delete(key); }),
    getAllKeys: jest.fn(async () => Array.from(mockValues.keys())),
    multiGet: jest.fn(async (keys: string[]) => keys.map((key) => [key, mockValues.get(key) ?? null])),
    multiSet: jest.fn(async (entries: [string, string][]) => entries.forEach(([key, value]) => mockValues.set(key, value))),
    multiRemove: jest.fn(async (keys: string[]) => keys.forEach((key) => mockValues.delete(key))),
  },
}));

jest.mock('@/platform/api-client', () => ({ getApiBaseUrl: () => undefined, apiRequest: (...args: unknown[]) => mockApiRequest(...args) }));


import * as repository from '@/features/question-bank/data/repository.native';
import { createEmptyVocabularyState, readVocabularyState, writeVocabularyState } from '@/features/vocabulary/persistence';
import NativeStorage from 'expo-sqlite/kv-store';
import { ANNOTATION_STORAGE_KEY, createEmptyAnnotationEntry, createEmptyAnnotationStore, flushPendingAnnotationSaves, readAnnotationStore, updateAnnotationStore, retryAnnotationStoreWrite, setAnnotationEntry, resetAnnotationStoreCacheForTests, subscribeAnnotationStore } from '@/features/question-bank/annotations/annotation-store.native';
import { questionBankCardTargetKey } from '@/features/question-bank/annotations/card-index';
import { readProfile } from '@/features/account/profile-store.native';
import { sqliteLearningStore, readLearningProgressStats } from '@/features/question-bank/platform/learning-store.native';
import { batchLearningRecordNotifications, subscribeLearningRecords, getLearningRecords, loadLearningRecordReview, upsertLearningRecord, resetLearningRecordStorageForTests } from '@/features/question-bank/platform/learning-record-storage.native';
import { captureStudyReview } from '@/features/question-bank/lib/study-review.native';
import data from '@/features/question-bank/data/question-bank.json';
import type { LearningRecord, QuestionBankDataset } from '@/features/question-bank/types';
import { getLearningDataGeneration, inCurrentLearningWorkspace, inLocalLearningWorkspace, bindLearningSync, mutateVocabularyInCurrentWorkspace, applyPrivacyAiResultReset, deleteLocalAiResult, applyPrivacyLearningDataReset, captureLearningWriteContext, assertLearningWriteContext, clearPersonalLearningData, deleteLearningHistory, enqueueAnnotationStore, enqueueAccountProfile, enqueueLearningRecord, getLearningSyncStatus, resetLearningSyncForTests, runLearningSync, setLearningSyncActiveUser, switchLearningSyncAccount, switchLearningSyncToGuest } from '../learning-sync.native';
const bank = data[0] as QuestionBankDataset;
const category = bank.categories[0]; const topic = category.topics[0]; const card = topic.cards[0];
const history = (): LearningRecord => ({ id: 'history-one', sessionId: 'session-one', recordType: 'session', bankId: bank.id, bankTitle: bank.title, categoryTitle: category.name, topicTitle: topic.name, createdAt: '2026-09-09T00:00:00.000Z', durationSeconds: 1, reason: 'abort', completedCount: 0, totalCount: 1, correctCount: 0, studyReview: captureStudyReview([{ id: card.id, card, topic, category, dataset: bank }], {}, {}) });
beforeEach(() => { jest.useFakeTimers(); mockValues.clear(); mockApiRequest.mockReset(); resetLearningRecordStorageForTests(); resetLearningSyncForTests(); resetAnnotationStoreCacheForTests(); });
afterEach(() => { resetLearningSyncForTests(); jest.useRealTimers(); });
it('restores each account workspace including details, tombstones and pending outbox without merging', async () => {
  await switchLearningSyncAccount('A');
  await upsertLearningRecord(history()); await enqueueLearningRecord(history());
  await switchLearningSyncAccount('B');
  expect(await getLearningRecords()).toEqual([]); expect((await getLearningSyncStatus()).pendingCount).toBe(0);
  await switchLearningSyncAccount('A');
  expect(await getLearningRecords()).toHaveLength(1); expect((await getLearningSyncStatus()).pendingCount).toBe(1);
  expect((await loadLearningRecordReview(history())).studyReview?.items).toHaveLength(1);
  await deleteLearningHistory(history().id);
  await switchLearningSyncAccount('B'); await switchLearningSyncAccount('A');
  await upsertLearningRecord(history());
  expect(await getLearningRecords()).toEqual([]);
  expect((await getLearningSyncStatus()).pendingCount).toBe(1);
});
it('deleting one account clears only its workspace and snapshot, not another account', async () => {
  await switchLearningSyncAccount('A'); await upsertLearningRecord(history()); await enqueueLearningRecord(history());
  await switchLearningSyncAccount('B'); await upsertLearningRecord({ ...history(), id: 'history-b', sessionId: 'session-b' });
  await clearPersonalLearningData('A');
  expect((await getLearningRecords())[0].id).toBe('history-b');
  await switchLearningSyncAccount('A'); expect(await getLearningRecords()).toEqual([]);
  await switchLearningSyncAccount('B'); expect((await getLearningRecords())[0].id).toBe('history-b');
});
it('serializes a superseded mid-swap and never overwrites A with a half-cleared snapshot', async () => {
  await switchLearningSyncAccount('A'); await upsertLearningRecord(history()); await enqueueLearningRecord(history());
  let release!: () => void; let entered!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; }); const started = new Promise<void>(resolve => { entered = resolve; });
  jest.mocked(NativeStorage.multiRemove).mockImplementationOnce(async (keys) => { entered(); await gate; keys.forEach(key => mockValues.delete(key)); });
  const toB = switchLearningSyncAccount('B'); const caughtB = toB.catch(error => error);
  await started;
  const toC = switchLearningSyncAccount('C'); release();
  expect(await caughtB).toBeInstanceOf(Error); await toC;
  expect((await getLearningSyncStatus()).boundUserId).toBe('C');
  await switchLearningSyncAccount('A');
  expect(await getLearningRecords()).toHaveLength(1); expect((await getLearningSyncStatus()).pendingCount).toBe(1);
});
it('logout while a switch waits for sync invalidates that queued switch', async () => {
  await switchLearningSyncAccount('A');
  let respond!: (value: unknown) => void;
  mockApiRequest.mockImplementation(() => new Promise(resolve => { respond = resolve; }));
  const running = runLearningSync('A');
  for (let index = 0; index < 300 && !respond; index++) await Promise.resolve();
  const switching = switchLearningSyncAccount('B').catch(error => error);
  setLearningSyncActiveUser(undefined);
  respond({ changes: [], cursor: 0, hasMore: false }); await running;
  expect(await switching).toBeInstanceOf(Error);
  expect((await getLearningSyncStatus()).boundUserId).toBe('A');
});
it('learning reset preserves queued profile and applies its cloud document while blocking old writes', async () => {
  await switchLearningSyncAccount('A');
  await enqueueAccountProfile({ displayName: '机长', avatarUri: null, target: 'icao5-recert' });
  await upsertLearningRecord(history()); await enqueueLearningRecord(history());
  const old = captureLearningWriteContext();
  await applyPrivacyLearningDataReset({ dataGeneration: 1, aiResultGeneration: 1 });
  expect(() => assertLearningWriteContext(old)).toThrow('learning_owner_or_generation_changed');
  expect(await getLearningRecords()).toEqual([]);
  expect(JSON.parse(mockValues.get('icao.learning.v3.sync.outbox')!)).toHaveLength(1);
  mockApiRequest.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === '/v1/sync/push') {
      const body = JSON.parse(String(init?.body));
      expect(body.dataGeneration).toBe(1); expect(body.mutations[0].payload.documentKey).toBe('account_profile');
      return { cursor: 1, dataGeneration: 1, aiResultGeneration: 1, results: body.mutations.map((entry: { mutationId: string }) => ({ mutationId: entry.mutationId, status: 'accepted' })) };
    }
    return { cursor: 2, dataGeneration: 1, aiResultGeneration: 1, hasMore: false, changes: [{ kind: 'document', entityKey: 'account_profile', cursor: 2, version: 2, changedAt: history().createdAt, payload: { documentKey: 'account_profile', document: { displayName: '云端资料', avatarUri: null, target: 'icao5-recert' }, version: 2, updatedAt: history().createdAt } }] };
  });
  await runLearningSync('A'); expect((await readProfile()).displayName).toBe('云端资料');
});
it('deleting history leaves cumulative card progress untouched', async () => {
  await switchLearningSyncAccount('A');
  mockValues.set(`icao.learning.v2.topic.${topic.id}`, JSON.stringify({ [card.id]: { visited: true, completed: true, note: '', updatedAt: history().createdAt } }));
  await upsertLearningRecord(history()); const before = await readLearningProgressStats();
  await deleteLearningHistory(history().id);
  expect(before).toEqual({ learnedCards: 1, completedCards: 1 }); expect(await readLearningProgressStats()).toEqual(before);
});

it.each(['learning', 'ai', 'single'] as const)('rejects a late %s privacy response after changing accounts', async (kind) => {
  await switchLearningSyncAccount('A');
  const context = captureLearningWriteContext('A');
  await switchLearningSyncAccount('B');
  await upsertLearningRecord(history());
  const response = { dataGeneration: 1, aiResultGeneration: 1 };
  await expect(kind === 'learning' ? applyPrivacyLearningDataReset(response, context)
    : kind === 'ai' ? applyPrivacyAiResultReset(response, context) : deleteLocalAiResult(history().id, context))
    .rejects.toThrow('learning_owner_or_generation_changed');
  expect((await getLearningRecords())[0].id).toBe(history().id);
  expect((await getLearningSyncStatus()).boundUserId).toBe('B');
});
it('finishes an accepted privacy reset before restoring another account workspace', async () => {
  await switchLearningSyncAccount('B'); await upsertLearningRecord({ ...history(), id: 'history-b', sessionId: 'session-b' });
  await switchLearningSyncAccount('A'); await upsertLearningRecord(history());
  let release!: () => void; let entered!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { entered = resolve; });
  jest.mocked(NativeStorage.multiRemove).mockImplementationOnce(async keys => { entered(); await gate; keys.forEach(key => mockValues.delete(key)); });
  const reset = applyPrivacyLearningDataReset({ dataGeneration: 1, aiResultGeneration: 1 });
  await started;
  const switching = switchLearningSyncAccount('B'); release();
  await reset; await switching;
  expect((await getLearningRecords())[0].id).toBe('history-b');
  await switchLearningSyncAccount('A'); expect(await getLearningRecords()).toEqual([]);
});


const annotationTarget = { bankId: bank.id, categoryId: category.id, topicId: topic.id, cardId: card.id };
const annotationKey = questionBankCardTargetKey(annotationTarget);
function noteStore(note: string) {
  return setAnnotationEntry(createEmptyAnnotationStore(), annotationTarget, { ...createEmptyAnnotationEntry(annotationTarget), note });
}
function saveNote(note: string) {
  return updateAnnotationStore(store => setAnnotationEntry(store, annotationTarget, { ...createEmptyAnnotationEntry(annotationTarget), note }));
}
function deferred() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}
it('notifies annotation subscribers only after an account workspace is readable, including logout', async () => {
  await switchLearningSyncAccount('B');
  await saveNote('B 的笔记');
  await switchLearningSyncAccount('A');
  await saveNote('A 的笔记');
  const reads: ReturnType<typeof readAnnotationStore>[] = [];
  const unsubscribe = subscribeAnnotationStore(() => { reads.push(readAnnotationStore()); });
  const entered = deferred(); const gate = deferred();
  jest.mocked(NativeStorage.multiRemove).mockImplementationOnce(async keys => {
    entered.release();
    await gate.promise;
    keys.forEach(key => mockValues.delete(key));
  });
  try {
    const switching = switchLearningSyncAccount('B');
    await entered.promise;
    expect(reads).toHaveLength(0);
    gate.release();
    await switching;
    expect(reads).toHaveLength(1);
    expect((await Promise.all(reads)).map(store => store.entries[annotationKey]?.note)).toEqual(['B 的笔记']);
    reads.length = 0;
    await switchLearningSyncToGuest();
    expect(reads).toHaveLength(1);
    expect((await Promise.all(reads))[0].entries).toEqual({});
    await switchLearningSyncAccount('A');
    expect((await readAnnotationStore()).entries[annotationKey].note).toBe('A 的笔记');
  } finally {
    gate.release();
    unsubscribe();
  }
});
it('archives an accepted annotation write and its outbox before restoring the next account', async () => {
  await switchLearningSyncAccount('A');
  const started = deferred(); const gate = deferred();
  const original = jest.mocked(NativeStorage.multiSet).getMockImplementation()!;
  jest.mocked(NativeStorage.multiSet).mockImplementationOnce(async (entries) => {
    expect(entries.some(([key]) => key === ANNOTATION_STORAGE_KEY)).toBe(true); started.release(); await gate.promise; await original(entries);
  });
  const saving = saveNote('A 的最后一条笔记');
  await started.promise;
  const switching = switchLearningSyncAccount('B');
  gate.release(); await saving; await switching;
  expect((await readAnnotationStore()).entries).toEqual({});
  expect((await getLearningSyncStatus()).pendingCount).toBe(0);
  await switchLearningSyncAccount('A');
  expect((await readAnnotationStore()).entries[annotationKey].note).toBe('A 的最后一条笔记');
  const outbox = JSON.parse(mockValues.get('icao.learning.v3.sync.outbox')!);
  expect(outbox).toHaveLength(1); expect(outbox[0].payload.document.entries[annotationKey].note).toBe('A 的最后一条笔记');
  jest.mocked(NativeStorage.multiSet).mockImplementation(original);
});
it('keeps annotation reads and clear-learning in one workspace order without reviving the old cache', async () => {
  await switchLearningSyncAccount('A');
  mockValues.set(ANNOTATION_STORAGE_KEY, JSON.stringify(noteStore('待清除')));
  const started = deferred(); const gate = deferred();
  const original = jest.mocked(NativeStorage.getItem).getMockImplementation()!;
  jest.mocked(NativeStorage.getItem).mockImplementation(async key => {
    if (key !== ANNOTATION_STORAGE_KEY) return original(key);
    const previous = mockValues.get(key) ?? null; started.release(); await gate.promise; return previous;
  });
  const reading = readAnnotationStore({ force: true }); await started.promise;
  let resetFinished = false;
  const reset = applyPrivacyLearningDataReset({ dataGeneration: 1, aiResultGeneration: 1 }).then(() => { resetFinished = true; });
  await Promise.resolve(); expect(resetFinished).toBe(false);
  gate.release(); await reading; await reset;
  jest.mocked(NativeStorage.getItem).mockImplementation(original);
  expect((await readAnnotationStore()).entries).toEqual({});
  expect(JSON.parse(mockValues.get(ANNOTATION_STORAGE_KEY)!).entries).toEqual({});
});
it('rejects queued old-owner annotation edits and old-generation outbox writes', async () => {
  await switchLearningSyncAccount('A'); const old = captureLearningWriteContext();
  const started = deferred(); const gate = deferred();
  const original = jest.mocked(NativeStorage.getItem).getMockImplementation()!;
  jest.mocked(NativeStorage.getItem).mockImplementation(async key => {
    if (key !== ANNOTATION_STORAGE_KEY) return original(key);
    started.release(); await gate.promise; return mockValues.get(key) ?? null;
  });
  const reading = readAnnotationStore({ force: true }); await started.promise;
  const edit = saveNote('不能写到 B').catch(error => error);
  const switching = switchLearningSyncAccount('B'); gate.release();
  await reading; expect(await edit).toBeInstanceOf(Error); await switching;
  jest.mocked(NativeStorage.getItem).mockImplementation(original);
  await expect(enqueueAnnotationStore(noteStore('旧账号'), old)).rejects.toThrow('learning_owner_or_generation_changed');
  expect((await readAnnotationStore()).entries).toEqual({});
  const beforeReset = captureLearningWriteContext();
  await applyPrivacyLearningDataReset({ dataGeneration: 1, aiResultGeneration: 1 });
  await expect(enqueueAnnotationStore(noteStore('旧代际'), beforeReset)).rejects.toThrow('learning_owner_or_generation_changed');
  expect((await getLearningSyncStatus()).pendingCount).toBe(0);
});
it('preserves rapid annotation updates and retries only the current owner cache', async () => {
  await switchLearningSyncAccount('A');
  const first = saveNote('正在学习');
  const second = updateAnnotationStore(store => setAnnotationEntry(store, annotationTarget, { ...store.entries[annotationKey], tagIds: ['good'] }));
  await Promise.all([first, second]);
  expect((await readAnnotationStore()).entries[annotationKey]).toMatchObject({ note: '正在学习', tagIds: ['good'] });
  jest.mocked(NativeStorage.multiSet).mockRejectedValueOnce(new Error('disk_busy'));
  await expect(saveNote('重试保存')).rejects.toThrow('disk_busy');
  await retryAnnotationStoreWrite();
  expect(JSON.parse(mockValues.get(ANNOTATION_STORAGE_KEY)!).entries[annotationKey].note).toBe('重试保存');
  await switchLearningSyncAccount('B'); await retryAnnotationStoreWrite();
  expect((await readAnnotationStore()).entries).toEqual({});
});
it('flushing a browsing-only annotation session does not create a document or outbox mutation', async () => {
  await switchLearningSyncAccount('A');
  const before = new Map(mockValues);
  await expect(flushPendingAnnotationSaves()).resolves.toBe(true);
  expect(mockValues).toEqual(before);
  expect((await getLearningSyncStatus()).pendingCount).toBe(0);
});
it('waits for every in-flight annotation edit in the existing workspace queue', async () => {
  await switchLearningSyncAccount('A');
  const firstStarted = deferred(); const firstGate = deferred();
  const secondStarted = deferred(); const secondGate = deferred();
  const original = jest.mocked(NativeStorage.multiSet).getMockImplementation()!;
  let documentWrites = 0;
  jest.mocked(NativeStorage.multiSet).mockImplementation(async (entries) => {
    if (entries.some(([key]) => key === ANNOTATION_STORAGE_KEY) && ++documentWrites === 1) { firstStarted.release(); await firstGate.promise; }
    else if (entries.some(([key]) => key === ANNOTATION_STORAGE_KEY) && documentWrites === 2) { secondStarted.release(); await secondGate.promise; }
    await original(entries);
  });
  const first = saveNote('保留本次笔记');
  await firstStarted.promise;
  let flushed = false;
  const flushing = flushPendingAnnotationSaves().then(saved => { flushed = true; return saved; });
  const second = updateAnnotationStore(store => setAnnotationEntry(store, annotationTarget, { ...store.entries[annotationKey], tagIds: ['good'] }));
  firstGate.release(); await first; await secondStarted.promise;
  expect(flushed).toBe(false);
  secondGate.release(); await second;
  expect(await flushing).toBe(true);
  expect(JSON.parse(mockValues.get(ANNOTATION_STORAGE_KEY)!).entries[annotationKey]).toMatchObject({ note: '保留本次笔记', tagIds: ['good'] });
  const outbox = JSON.parse(mockValues.get('icao.learning.v3.sync.outbox')!);
  expect(outbox.at(-1).payload.document.entries[annotationKey]).toMatchObject({ note: '保留本次笔记', tagIds: ['good'] });
  jest.mocked(NativeStorage.multiSet).mockImplementation(original);
});
it('reports a failed annotation save until the existing retry persists its retained edits', async () => {
  await switchLearningSyncAccount('A');
  jest.mocked(NativeStorage.multiSet).mockRejectedValueOnce(new Error('disk_busy'));
  await expect(saveNote('尚未落盘')).rejects.toThrow('disk_busy');
  await expect(flushPendingAnnotationSaves()).resolves.toBe(false);
  expect((await readAnnotationStore()).entries[annotationKey].note).toBe('尚未落盘');
  await retryAnnotationStoreWrite();
  await expect(flushPendingAnnotationSaves()).resolves.toBe(true);
  expect(JSON.parse(mockValues.get(ANNOTATION_STORAGE_KEY)!).entries[annotationKey].note).toBe('尚未落盘');
});
it('atomically retains the old annotation document when the outbox transaction fails', async () => {
  await switchLearningSyncAccount('A');
  const original = jest.mocked(NativeStorage.multiSet).getMockImplementation()!;
  let failOutbox = true;
  jest.mocked(NativeStorage.multiSet).mockImplementation(async (entries) => {
    if (entries.some(([key]) => key === 'icao.learning.v3.sync.outbox') && failOutbox) { failOutbox = false; throw new Error('outbox_busy'); }
    await original(entries);
  });
  await expect(saveNote('等待同步入队')).rejects.toThrow('outbox_busy');
  expect(JSON.parse(mockValues.get(ANNOTATION_STORAGE_KEY)!).entries[annotationKey]).toBeUndefined();
  expect((await readAnnotationStore()).entries[annotationKey].note).toBe('等待同步入队');
  await expect(flushPendingAnnotationSaves()).resolves.toBe(false);
  await retryAnnotationStoreWrite();
  await expect(flushPendingAnnotationSaves()).resolves.toBe(true);
  expect((await getLearningSyncStatus()).pendingCount).toBe(1);
  jest.mocked(NativeStorage.multiSet).mockImplementation(original);
});
it('does not let a completed old-owner save authorize departure for a changed account', async () => {
  await switchLearningSyncAccount('A');
  const context = captureLearningWriteContext();
  const started = deferred(); const gate = deferred();
  const original = jest.mocked(NativeStorage.multiSet).getMockImplementation()!;
  jest.mocked(NativeStorage.multiSet).mockImplementationOnce(async (entries) => { started.release(); await gate.promise; await original(entries); });
  const saving = saveNote('留在 A');
  await started.promise;
  const flushing = flushPendingAnnotationSaves(context);
  const switching = switchLearningSyncAccount('B');
  gate.release(); await saving; await switching;
  expect(await flushing).toBe(false);
  await expect(flushPendingAnnotationSaves()).resolves.toBe(true);
  expect((await readAnnotationStore()).entries).toEqual({});
});
it('does not carry a failed annotation-save result across a learning-data reset', async () => {
  await switchLearningSyncAccount('A');
  const context = captureLearningWriteContext();
  jest.mocked(NativeStorage.multiSet).mockRejectedValueOnce(new Error('disk_busy'));
  await expect(saveNote('已放弃的数据')).rejects.toThrow('disk_busy');
  await applyPrivacyLearningDataReset({ dataGeneration: 1, aiResultGeneration: 1 });
  await expect(flushPendingAnnotationSaves(context)).resolves.toBe(false);
  await expect(flushPendingAnnotationSaves()).resolves.toBe(true);
  expect((await readAnnotationStore()).entries).toEqual({});
});
it('applies a pulled annotation document without waiting on its own running sync', async () => {
  await switchLearningSyncAccount('A');
  mockApiRequest.mockResolvedValue({ cursor: 1, hasMore: false, changes: [{ kind: 'document', entityKey: 'annotations', cursor: 1, version: 1, changedAt: history().createdAt, payload: { documentKey: 'annotations', document: noteStore('云端笔记'), version: 1, updatedAt: history().createdAt } }] });
  await runLearningSync('A');
  expect((await readAnnotationStore()).entries[annotationKey].note).toBe('云端笔记');
});

it('archives an accepted vocabulary write and outbox together before switching accounts', async () => {
  await switchLearningSyncAccount('A');
  const context = captureLearningWriteContext();
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  const started = new Promise<void>(done => { entered = done; });
  const write = mutateVocabularyInCurrentWorkspace(context, async commit => {
    entered(); await gate;
    return writeVocabularyState({ ...createEmptyVocabularyState(), words: { pilot: { status: 'known', favorite: true, updatedAt: '2026-10-16T00:00:00.000Z' } } }, commit);
  });
  await started;
  const swap = switchLearningSyncAccount('B');
  release(); await write; await swap;
  expect((await readVocabularyState()).words).toEqual({});
  expect((await getLearningSyncStatus()).pendingCount).toBe(0);
  await switchLearningSyncAccount('A');
  expect((await readVocabularyState()).words.pilot.favorite).toBe(true);
  expect((await getLearningSyncStatus()).pendingCount).toBe(1);
  await expect(mutateVocabularyInCurrentWorkspace(context, async () => createEmptyVocabularyState())).rejects.toThrow();
});

it('binds progress for a member identity without requiring its embedded text', async () => {
  const banks = repository.getEmbeddedQuestionBanks();
  const bank = banks[0], topic = bank.categories[0].topics[0];
  const cardId = topic.scopeCardIds!.all.find(id => !topic.cards.some(card => card.id === id))!;
  const load = jest.spyOn(repository, 'loadQuestionBank').mockImplementation(async id => ({ dataset: banks.find(bank => bank.id === id)!, source: 'embedded' }));
  const state = { completed: true, favorite: true, updatedAt: '2026-10-16T00:00:00.000Z' };
  mockValues.set(`icao.learning.v2.topic.${topic.id}`, JSON.stringify({ [cardId]: state }));
  mockApiRequest.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === '/v1/sync/push') {
      const body = JSON.parse(String(init?.body));
      return { cursor: 1, results: body.mutations.map((mutation: { mutationId: string }) => ({ mutationId: mutation.mutationId, status: 'accepted' })) };
    }
    return { changes: [], cursor: 1, hasMore: false };
  });
  try {
    await bindLearningSync('A', 'upload-local');
    const push = mockApiRequest.mock.calls.find(call => call[0] === '/v1/sync/push')!;
    expect(JSON.parse(push[1].body).mutations).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'card_state', payload: expect.objectContaining({ cardId, bankId: bank.id }) })]));
  } finally { load.mockRestore(); }
});

it('keeps the prior account isolated, claims guest records once, including complete review details', async () => {
  await switchLearningSyncAccount('A');
  await upsertLearningRecord(history()); await enqueueLearningRecord(history());
  await switchLearningSyncToGuest();
  expect(await getLearningRecords()).toEqual([]);
  const guest = { ...history(), id: 'guest-record', sessionId: 'guest-session' };
  await upsertLearningRecord(guest); await enqueueLearningRecord(guest);
  expect((await getLearningSyncStatus()).pendingCount).toBe(0);
  await switchLearningSyncAccount('B');
  expect((await getLearningRecords()).map(record => record.id)).toEqual(['guest-record']);
  expect((await loadLearningRecordReview(guest)).studyReview?.items).toHaveLength(1);
  await switchLearningSyncToGuest();
  expect(await getLearningRecords()).toEqual([]);
  await switchLearningSyncAccount('A');
  expect((await getLearningRecords()).map(record => record.id)).toEqual(['history-one']);
  await switchLearningSyncAccount('B');
  expect((await getLearningRecords()).map(record => record.id)).toEqual(['guest-record']);
  expect((await getLearningSyncStatus()).pendingCount).toBe(1);
});
it('retries an interrupted guest claim after the account workspace has already been restored', async () => {
  await switchLearningSyncToGuest();
  const stateKey = `icao.learning.v2.topic.${topic.id}`;
  const snapshot = { [stateKey]: JSON.stringify({ [card.id]: { visited: true, completed: false, note: '', updatedAt: '2026-10-25T00:00:00.000Z' } }) };
  await switchLearningSyncAccount('A');
  mockValues.set('icao.learning.v3.prebind.guest-claim.A', JSON.stringify(snapshot));
  await switchLearningSyncAccount('A');
  expect(JSON.parse(mockValues.get(stateKey)!)[card.id].visited).toBe(true);
  expect(mockValues.has('icao.learning.v3.prebind.guest-claim.A')).toBe(true);
  const count = (await getLearningSyncStatus()).pendingCount;
  await switchLearningSyncAccount('A');
  expect((await getLearningSyncStatus()).pendingCount).toBe(count);
});
it('merges guest vocabulary with the account by word timestamp and queues it once', async () => {
  await switchLearningSyncAccount('A');
  await writeVocabularyState({ ...createEmptyVocabularyState(), words: {
    pilot: { status: 'known', favorite: false, updatedAt: '2026-10-25T02:00:00.000Z' },
  } });
  await switchLearningSyncToGuest();
  await writeVocabularyState({ ...createEmptyVocabularyState(), words: {
    pilot: { status: 'wrong', favorite: true, updatedAt: '2026-10-25T01:00:00.000Z' },
    runway: { status: 'known', favorite: true, updatedAt: '2026-10-25T01:00:00.000Z' },
  } });
  await switchLearningSyncAccount('A');
  expect((await readVocabularyState()).words).toEqual({
    pilot: { status: 'known', favorite: false, updatedAt: '2026-10-25T02:00:00.000Z' },
    runway: { status: 'known', favorite: true, updatedAt: '2026-10-25T01:00:00.000Z' },
  });
  const count = (await getLearningSyncStatus()).pendingCount;
  expect(count).toBe(1);
  await switchLearningSyncAccount('A');
  expect((await getLearningSyncStatus()).pendingCount).toBe(count);
});

it('removes protected local history details when synchronized source becomes unavailable', async () => {
  await upsertLearningRecord(history());
  const reviewKey = 'icao.learning.v1.records.review.history-one';
  const aiKey = 'icao.learning.v1.records.ai.history-one';
  expect(mockValues.has(reviewKey)).toBe(true);
  mockValues.set(aiKey, JSON.stringify({ transcript: 'retired detail' }));
  const { studyReview: _review, ...metadata } = history();
  await upsertLearningRecord({ ...metadata, sourceUnavailable: true });
  expect(mockValues.has(reviewKey)).toBe(false);
  expect(mockValues.has(aiKey)).toBe(false);
  expect(await getLearningRecords()).toEqual([expect.objectContaining({ id: 'history-one', sourceUnavailable: true })]);
});

it('commits card progress and upload responsibility together or neither', async () => {
  await switchLearningSyncAccount('A');
  const before = new Map(mockValues);
  const persist = jest.mocked(NativeStorage.multiSet).getMockImplementation()!;
  jest.mocked(NativeStorage.multiSet).mockRejectedValueOnce(new Error('disk_busy'));
  const state = { visited: true, completed: true, note: '', updatedAt: '2026-11-03T00:00:00.000Z' };
  await expect(sqliteLearningStore.saveCardState(topic.id, card.id, state, bank.id)).rejects.toThrow('disk_busy');
  expect(mockValues).toEqual(before);
  jest.mocked(NativeStorage.multiSet).mockImplementation(persist);
  await sqliteLearningStore.saveCardState(topic.id, card.id, state, bank.id);
  expect(JSON.parse(mockValues.get(`icao.learning.v2.topic.${topic.id}`)!)[card.id]).toMatchObject(state);
  expect((await getLearningSyncStatus()).pendingCount).toBe(1);
});

it('commits a history detail, summary and outbox atomically and keeps failed deletions retryable', async () => {
  await switchLearningSyncAccount('A');
  const before = new Map(mockValues);
  jest.mocked(NativeStorage.multiSet).mockRejectedValueOnce(new Error('disk_busy'));
  await expect(sqliteLearningStore.addRecord(history())).rejects.toThrow('disk_busy');
  expect(mockValues).toEqual(before);
  await sqliteLearningStore.addRecord(history());
  expect((await getLearningSyncStatus()).pendingCount).toBe(1);
  const saved = new Map(mockValues);
  jest.mocked(NativeStorage.multiSet).mockRejectedValueOnce(new Error('disk_busy'));
  await expect(deleteLearningHistory(history().id)).rejects.toThrow('disk_busy');
  expect(mockValues).toEqual(saved);
  await deleteLearningHistory(history().id);
  expect(await getLearningRecords()).toEqual([]);
  expect(JSON.parse(mockValues.get('icao.learning.v3.sync.outbox')!)).toEqual([
    expect.objectContaining({ payload: expect.objectContaining({ recordId: history().id, deleted: true }) }),
  ]);
});

it('preserves a newer local answer while an older upload response arrives with a higher server version', async () => {
  await switchLearningSyncAccount('A');
  const first = { visited: true, completed: true, note: '', selectedChoiceIndex: 0, updatedAt: '2026-11-03T00:00:00.000Z' };
  await sqliteLearningStore.saveCardState(topic.id, card.id, first, bank.id);
  const started = deferred(); const gate = deferred();
  const uploaded: { version: number; state: typeof first }[] = [];
  mockApiRequest.mockImplementation(async (path, options) => {
    if (!String(path).includes('/push')) return { cursor: 1, hasMore: false, changes: [] };
    const mutation = JSON.parse(options.body).mutations[0];
    uploaded.push(mutation.payload);
    if (uploaded.length === 1) { started.release(); await gate.promise; }
    return { cursor: 1, results: [{ mutationId: mutation.mutationId, status: 'accepted', authoritative: { ...mutation.payload, version: uploaded.length === 1 ? 50 : mutation.payload.version } }] };
  });
  const syncing = runLearningSync('A');
  await started.promise;
  await sqliteLearningStore.saveCardState(topic.id, card.id, { ...first, selectedChoiceIndex: 2, updatedAt: '2026-11-03T00:01:00.000Z' }, bank.id);
  gate.release(); await syncing;
  expect(uploaded).toHaveLength(2);
  expect(uploaded[1]).toMatchObject({ state: { selectedChoiceIndex: 2 } });
  expect(uploaded[1].version).toBeGreaterThan(50);
  expect(JSON.parse(mockValues.get(`icao.learning.v2.topic.${topic.id}`)!)[card.id].selectedChoiceIndex).toBe(2);
  expect((await getLearningSyncStatus()).pendingCount).toBe(0);
});

it('preserves a newer same-session report when an older checkpoint upload finishes', async () => {
  await switchLearningSyncAccount('A');
  await sqliteLearningStore.addRecord(history());
  const started = deferred(); const gate = deferred();
  const uploaded: { version: number; record: LearningRecord }[] = [];
  mockApiRequest.mockImplementation(async (path, options) => {
    if (!String(path).includes('/push')) return { cursor: 1, hasMore: false, changes: [] };
    const mutation = JSON.parse(options.body).mutations[0]; uploaded.push(mutation.payload);
    if (uploaded.length === 1) { started.release(); await gate.promise; }
    return { cursor: 1, results: [{ mutationId: mutation.mutationId, status: 'accepted', authoritative: { ...mutation.payload, version: uploaded.length === 1 ? 50 : mutation.payload.version } }] };
  });
  const syncing = runLearningSync('A'); await started.promise;
  await sqliteLearningStore.addRecord({ ...history(), durationSeconds: 100, updatedAt: '2026-11-03T00:01:00.000Z' });
  gate.release(); await syncing;
  expect(uploaded).toHaveLength(2);
  expect(uploaded[1].version).toBeGreaterThan(50);
  expect((await getLearningRecords())[0].durationSeconds).toBe(100);
});

it('commits a vocabulary update and its outbox together, without publishing a failed transaction', async () => {
  await switchLearningSyncAccount('A');
  const before = new Map(mockValues);
  const state = { ...createEmptyVocabularyState(), words: { pilot: { status: 'known' as const, favorite: true, updatedAt: '2026-11-03T00:00:00.000Z' } } };
  const save = () => mutateVocabularyInCurrentWorkspace(captureLearningWriteContext(), commit => writeVocabularyState(state, commit));
  jest.mocked(NativeStorage.multiSet).mockRejectedValueOnce(new Error('disk_busy'));
  await expect(save()).rejects.toThrow('disk_busy');
  expect(mockValues).toEqual(before);
  await save();
  expect((await readVocabularyState()).words.pilot.favorite).toBe(true);
  expect((await getLearningSyncStatus()).pendingCount).toBe(1);
});

it('preserves unreadable pending sync bytes instead of replacing them with an empty queue', async () => {
  await switchLearningSyncAccount('A');
  const damaged = '[{"mutationId":"unfinished"';
  mockValues.set('icao.learning.v3.sync.outbox', damaged);
  await expect(sqliteLearningStore.saveCardState(topic.id, card.id, { visited: true, completed: true, note: '', updatedAt: new Date().toISOString() }, bank.id)).rejects.toThrow();
  expect(mockValues.get('icao.learning.v3.sync.outbox')).toBe(damaged);
  expect(mockValues.get(`icao.learning.v2.topic.${topic.id}`)).toBeUndefined();
});


const vocabularyAt = (favorite: boolean, time = '2026-11-04T00:00:00.000Z') => ({
  ...createEmptyVocabularyState(), updatedAt: time,
  words: { pilot: { status: 'known' as const, favorite, updatedAt: time } },
});
const saveVocabulary = (state: ReturnType<typeof vocabularyAt>) =>
  mutateVocabularyInCurrentWorkspace(captureLearningWriteContext(), commit => writeVocabularyState(state, commit));

it.each(['answer', 'next'] as const)('saves vocabulary %s before a slow pull finishes, then reconciles remote words', async action => {
  await switchLearningSyncAccount('A');
  const started = deferred(), gate = deferred();
  const remote = { ...vocabularyAt(false), words: { tower: { status: 'vague', favorite: false, updatedAt: '2026-11-03T00:00:00.000Z' } } };
  let pulls = 0;
  mockApiRequest.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.includes('/push')) {
      const body = JSON.parse(init!.body as string);
      const mutation = body.mutations[0];
      expect(mutation.payload.document.words.pilot.favorite).toBe(true);
      expect(mutation.payload.version).toBeGreaterThan(50);
      return { results: [{ mutationId: mutation.mutationId, status: 'accepted', authoritative: {
        ...mutation.payload, version: 52,
        document: { ...mutation.payload.document, words: { ...remote.words, ...mutation.payload.document.words } },
      } }] };
    }
    if (++pulls === 1) {
      started.release(); await gate.promise;
      return { changes: [{ kind: 'document', payload: { documentKey: 'vocabulary', document: remote, version: 50 } }], cursor: 1, hasMore: false };
    }
    return { changes: [], cursor: 2, hasMore: false };
  });
  const syncing = runLearningSync('A'); await started.promise;
  const state = { ...vocabularyAt(true), ...(action === 'next' ? { studySession: {
    bookId: 'preview', wordIds: ['pilot', 'tower'], nextWordId: 'tower', order: 'frequency' as const,
    startedAt: '2026-11-04T00:00:00.000Z', updatedAt: '2026-11-04T00:01:00.000Z', answers: { pilot: 'known' as const },
  } } : {}) };
  await saveVocabulary(state); // Must settle while HTTP is still blocked.
  expect((await readVocabularyState()).words.pilot.favorite).toBe(true);
  expect((await getLearningSyncStatus()).pendingCount).toBe(1);
  gate.release(); await syncing;
  const saved = await readVocabularyState();
  expect(saved.words.pilot.favorite).toBe(true);
  expect(saved.words.tower.status).toBe('vague');
  if (action === 'next') expect(saved.studySession?.nextWordId).toBe('tower');
  expect((await getLearningSyncStatus()).pendingCount).toBe(0);
});

it('a late vocabulary push cannot acknowledge or overwrite an edit made during its HTTP request', async () => {
  await switchLearningSyncAccount('A'); await saveVocabulary(vocabularyAt(false));
  const started = deferred(), gate = deferred();
  let pushes = 0;
  mockApiRequest.mockImplementation(async (path: string, init?: RequestInit) => {
    if (!path.includes('/push')) return { changes: [], cursor: 2, hasMore: false };
    const mutation = JSON.parse(init!.body as string).mutations[0];
    if (++pushes === 1) { started.release(); await gate.promise; }
    else {
      expect((await readVocabularyState()).words.pilot.favorite).toBe(true);
      expect(mutation.payload.version).toBeGreaterThan(50);
    }
    return { results: [{ mutationId: mutation.mutationId, status: 'accepted', authoritative: { ...mutation.payload, version: 49 + pushes } }] };
  });
  const syncing = runLearningSync('A'); await started.promise;
  await saveVocabulary(vocabularyAt(true, '2026-11-04T00:01:00.000Z'));
  gate.release(); await syncing;
  expect(pushes).toBe(2);
  expect((await readVocabularyState()).words.pilot.favorite).toBe(true);
  expect((await getLearningSyncStatus()).pendingCount).toBe(0);
});

it.each(['local','remote'])('T06 drops pending training after a %s reset and preserves the other account', async origin => {
  await switchLearningSyncAccount('A');
  for(const owner of ['A','B']) for(const suffix of ['', '.phrase-position','.sessions'])
    mockValues.set('icao.training.v1.'+owner+suffix,'local');
  mockApiRequest.mockResolvedValue({changes:[],cursor:0,hasMore:false,dataGeneration:1,aiResultGeneration:1});
  if (origin==='local') await applyPrivacyLearningDataReset({dataGeneration:1,aiResultGeneration:1});
  else await runLearningSync('A');
  for(const suffix of ['', '.phrase-position','.sessions']){
    expect(mockValues.has('icao.training.v1.A'+suffix)).toBe(false);
    expect(mockValues.get('icao.training.v1.B'+suffix)).toBe('local');
  }
});

it('a cloud generation reset clears concurrent vocabulary edits without resurrecting them', async () => {
  await switchLearningSyncAccount('A');
  const started = deferred(), gate = deferred(); let pulls = 0;
  mockApiRequest.mockImplementation(async (path: string) => {
    expect(path).toContain('/pull');
    if (++pulls === 1) { started.release(); await gate.promise; }
    return { changes: [], cursor: 0, hasMore: false, dataGeneration: 1, aiResultGeneration: 1 };
  });
  const oldContext = captureLearningWriteContext();
  const syncing = runLearningSync('A'); await started.promise;
  await saveVocabulary(vocabularyAt(true));
  gate.release(); await syncing;
  expect((await readVocabularyState()).words).toEqual({});
  expect((await getLearningSyncStatus()).pendingCount).toBe(0);
  await expect(mutateVocabularyInCurrentWorkspace(oldContext, async () => vocabularyAt(true))).rejects.toThrow('learning_owner_or_generation_changed');
});

it('saves and reads annotations before a blocked pull returns, retaining the newer edit across server rebase', async () => {
  await switchLearningSyncAccount('A');
  const started = deferred(), gate = deferred();
  let pulls = 0;
  mockApiRequest.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.includes('/push')) {
      const mutation = JSON.parse(String(init?.body)).mutations[0];
      expect(mutation.payload.document.entries[annotationKey].note).toBe('刚写的笔记');
      expect(mutation.payload.version).toBeGreaterThan(50);
      return { results: [{ mutationId: mutation.mutationId, status: 'accepted', authoritative: mutation.payload }] };
    }
    if (++pulls === 1) {
      started.release(); await gate.promise;
      return { changes: [{ kind: 'document', payload: { documentKey: 'annotations', document: noteStore('旧的云端笔记'), version: 50 } }], cursor: 1, hasMore: false };
    }
    return { changes: [], cursor: 2, hasMore: false };
  });
  const syncing = runLearningSync('A'); await started.promise;
  await saveNote('刚写的笔记');
  expect((await readAnnotationStore()).entries[annotationKey].note).toBe('刚写的笔记');
  expect(await flushPendingAnnotationSaves()).toBe(true);
  gate.release(); await syncing;
  expect((await readAnnotationStore()).entries[annotationKey].note).toBe('刚写的笔记');
  expect((await getLearningSyncStatus()).pendingCount).toBe(0);
});

it('coalesces repeated card and annotation snapshots while retaining distinct cards and records', async () => {
  await switchLearningSyncAccount('A');
  for (let index = 0; index < 12; index++) {
    await saveNote(`笔记 ${index}`);
    await sqliteLearningStore.saveCardState(topic.id, card.id, { visited: true, completed: false, note: `${index}`, updatedAt: history().createdAt }, bank.id);
  }
  await sqliteLearningStore.addRecord(history());
  await sqliteLearningStore.addRecord({ ...history(), id: 'other-bank-session', sessionId: 'other-bank-session', bankId: 'sentences900' });
  const outbox = JSON.parse(mockValues.get('icao.learning.v3.sync.outbox')!);
  expect(outbox).toHaveLength(4);
  expect(outbox.find((item: { kind: string }) => item.kind === 'document').payload.document.entries[annotationKey].note).toBe('笔记 11');
  expect(outbox.find((item: { kind: string }) => item.kind === 'card_state').payload.state.note).toBe('11');
  expect((await getLearningRecords()).map(record => record.id)).toEqual(expect.arrayContaining(['history-one', 'other-bank-session']));
});

it('keeps a failed local annotation edit available for retry when an older push finishes', async () => {
  await switchLearningSyncAccount('A'); await saveNote('已落盘');
  const started = deferred(), gate = deferred(); let pushes = 0;
  mockApiRequest.mockImplementation(async (path: string, init?: RequestInit) => {
    if (!path.includes('/push')) return { changes: [], cursor: 2, hasMore: false };
    const mutation = JSON.parse(String(init?.body)).mutations[0];
    if (++pushes === 1) { started.release(); await gate.promise; }
    return { results: [{ mutationId: mutation.mutationId, status: 'accepted', authoritative: { ...mutation.payload, version: 50 + pushes } }] };
  });
  const syncing = runLearningSync('A'); await started.promise;
  jest.mocked(NativeStorage.multiSet).mockRejectedValueOnce(new Error('disk_busy'));
  await expect(saveNote('失败但可重试')).rejects.toThrow('disk_busy');
  gate.release(); await syncing;
  expect((await readAnnotationStore()).entries[annotationKey].note).toBe('失败但可重试');
  expect(await flushPendingAnnotationSaves()).toBe(false);
  await retryAnnotationStoreWrite(); await runLearningSync('A');
  expect(JSON.parse(mockValues.get(ANNOTATION_STORAGE_KEY)!).entries[annotationKey].note).toBe('失败但可重试');
});

it('bounds a large upload round and retains the remaining durable queue', async () => {
  await switchLearningSyncAccount('A');
  for (let index = 0; index < 410; index++) await enqueueLearningRecord({ ...history(), id: `batch-${index}`, sessionId: `batch-${index}` });
  mockApiRequest.mockImplementation(async (_path: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    return { results: body.mutations.map((mutation: { mutationId: string }) => ({ mutationId: mutation.mutationId, status: 'accepted' })) };
  });
  await runLearningSync('A');
  expect(mockApiRequest).toHaveBeenCalledTimes(8);
  expect((await getLearningSyncStatus()).pendingCount).toBe(10);
});

it('combines this device listening record with another device sentence record and retains both reviews', async () => {
  await switchLearningSyncAccount('A');
  const local = history();
  const remote = { ...history(), id: 'web-sentence-record', sessionId: 'web-sentence-session', bankId: 'sentences900' };
  await sqliteLearningStore.addRecord(local);
  let pulled = false;
  mockApiRequest.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.includes('/push')) {
      const mutations = JSON.parse(String(init?.body)).mutations;
      expect(mutations.map((mutation: { payload: { recordId: string } }) => mutation.payload.recordId)).toContain(local.id);
      return { results: mutations.map((mutation: { mutationId: string }) => ({ mutationId: mutation.mutationId, status: 'accepted' })) };
    }
    const changes = pulled ? [] : [{ kind: 'learning_record', payload: { recordId: remote.id, record: remote, version: 1 } }];
    pulled = true;
    return { changes, cursor: 1, hasMore: false };
  });
  await runLearningSync('A');
  await runLearningSync('A'); // Repeating reconciliation never duplicates or replaces the other session.
  const records = await getLearningRecords();
  expect(records.map(record => record.id).sort()).toEqual([local.id, remote.id].sort());
  for (const record of records) expect((await loadLearningRecordReview(record)).studyReview?.items).toHaveLength(1);
});


it('allows the unauthorized request itself to await local recovery without waiting for its own sync', async () => {
  await switchLearningSyncAccount('A');
  let saved = false;
  mockApiRequest.mockImplementation(async () => {
    await inLocalLearningWorkspace(captureLearningWriteContext(), async () => {
      await NativeStorage.setItem('recovery-recording', 'retained');
      saved = true;
    });
    return { changes: [], cursor: 0, hasMore: false };
  });
  await runLearningSync('A');
  expect(saved).toBe(true);
  expect(mockValues.get('recovery-recording')).toBe('retained');
});

it('allows a 401 local checkpoint past a privacy operation waiting for that same HTTP request', async () => {
  await switchLearningSyncAccount('A');
  const context = captureLearningWriteContext();
  const events: string[] = [];
  let beginRecovery!: () => void;
  let requestStarted!: () => void;
  const started = new Promise<void>(resolve => { requestStarted = resolve; });
  const unauthorized = new Promise<void>(resolve => { beginRecovery = resolve; });
  mockApiRequest.mockImplementation(async () => {
    requestStarted();
    await unauthorized;
    await inLocalLearningWorkspace(context, async () => {
      await NativeStorage.setItem('recording-checkpoint', 'saved');
      events.push('saved locally');
    });
    events.push('HTTP rejected');
    throw new Error('unauthorized');
  });
  const sync = runLearningSync('A').catch(() => undefined);
  await started;
  const privacy = inCurrentLearningWorkspace(context, async () => { events.push('privacy commit'); });
  beginRecovery();
  for (let index = 0; index < 300 && !events.includes('saved locally'); index++) await Promise.resolve();
  expect(events).toContain('saved locally');
  await sync;
  await privacy;
  expect(events).toEqual(['saved locally', 'HTTP rejected', 'privacy commit']);
});

it('rejects new-owner local reads and writes while HTTP still holds the previous physical workspace', async () => {
  await switchLearningSyncAccount('A');
  const topicKey = `icao.learning.v2.topic.${topic.id}`;
  const state = { visited: true, completed: false, note: 'Only A', updatedAt: history().createdAt };
  await sqliteLearningStore.saveCardState(topic.id, card.id, state, bank.id);
  mockValues.set(`icao.learning.v2.migrated.${topic.id}`, '1');
  let respond!: (value: unknown) => void;
  let requestStarted!: () => void;
  const started = new Promise<void>(resolve => { requestStarted = resolve; });
  mockApiRequest.mockImplementation(() => new Promise(resolve => { respond = resolve; requestStarted(); }));
  const sync = runLearningSync('A');
  await started;
  const switching = switchLearningSyncAccount('B');
  const newOwner = captureLearningWriteContext('B');
  const localRead = jest.fn(async () => NativeStorage.getItem(topicKey));
  const vocabularyEdit = jest.fn(async () => createEmptyVocabularyState());

  expect(() => inLocalLearningWorkspace(newOwner, localRead)).toThrow('learning_owner_or_generation_changed');
  await expect(readAnnotationStore({ force: true })).rejects.toThrow('learning_owner_or_generation_changed');
  await expect(updateAnnotationStore(() => createEmptyAnnotationStore())).rejects.toThrow('learning_owner_or_generation_changed');
  await expect(mutateVocabularyInCurrentWorkspace(newOwner, vocabularyEdit)).rejects.toThrow('learning_owner_or_generation_changed');
  await expect(sqliteLearningStore.getCardState(topic.id, card.id)).rejects.toThrow('learning_owner_or_generation_changed');
  await expect(sqliteLearningStore.saveCardState(topic.id, card.id, { ...state, note: 'From B' }, bank.id, newOwner))
    .rejects.toThrow('learning_owner_or_generation_changed');
  expect(localRead).not.toHaveBeenCalled();
  expect(vocabularyEdit).not.toHaveBeenCalled();
  expect(JSON.parse(mockValues.get(topicKey)!)[card.id].note).toBe('Only A');

  respond({ changes: [], cursor: 0, hasMore: false });
  await sync;
  await switching;
  await expect(inLocalLearningWorkspace(captureLearningWriteContext('B'), async () => 'ready')).resolves.toBe('ready');
  expect(await sqliteLearningStore.getCardState(topic.id, card.id)).toBeUndefined();
  await switchLearningSyncAccount('A');
  expect((await sqliteLearningStore.getCardState(topic.id, card.id))?.note).toBe('Only A');
});

it('notifies the history screen once after a durable page and releases batching after a failed change', async () => {
  const changed = jest.fn();
  const unsubscribe = subscribeLearningRecords(changed);
  try {
    await batchLearningRecordNotifications(async () => {
      await upsertLearningRecord(history());
      await upsertLearningRecord({ ...history(), id: 'history-two' });
      expect(changed).not.toHaveBeenCalled();
      expect(await getLearningRecords()).toHaveLength(2);
    });
    expect(changed).toHaveBeenCalledTimes(1);
    await expect(batchLearningRecordNotifications(async () => {
      await upsertLearningRecord({ ...history(), id: 'history-three' });
      throw new Error('next change failed');
    })).rejects.toThrow('next change failed');
    expect(changed).toHaveBeenCalledTimes(2);
    await upsertLearningRecord({ ...history(), id: 'history-four' });
    expect(changed).toHaveBeenCalledTimes(3);
  } finally { unsubscribe(); }
});

it('reads an account-fenced attachment generation locally and advances it after reset', async () => {
  await switchLearningSyncAccount('A');
  expect(await getLearningDataGeneration()).toBe(0);
  await applyPrivacyLearningDataReset({ dataGeneration: 4, aiResultGeneration: 1 });
  expect(await getLearningDataGeneration()).toBe(4);
  expect(mockApiRequest).not.toHaveBeenCalled();
  const original = jest.mocked(NativeStorage.getItem).getMockImplementation()!;
  jest.mocked(NativeStorage.getItem).mockImplementationOnce(async key => {
    setLearningSyncActiveUser('B');
    return original(key);
  });
  await expect(getLearningDataGeneration()).rejects.toThrow('learning_owner_or_generation_changed');
});

it('shows the newest bootstrap record before older restore pages and ignores a stale later copy without skipping the cursor', async () => {
  await switchLearningSyncAccount('A');
  const newest = {...history(),id:'latest',sessionId:'latest-session',topicTitle:'Latest answer',createdAt:'2026-12-01T00:00:00.000Z'};
  const change = (record: LearningRecord, version: number, cursor: number) => ({kind:'learning_record',entityKey:record.id,version,cursor,changedAt:record.createdAt,payload:{recordId:record.id,record,version,occurredAt:record.createdAt,updatedAt:record.createdAt}});
  let nextPage!: (value: unknown)=>void;let entered!:()=>void;
  const nextPageStarted = new Promise<void>(resolve=>{entered=resolve;});
  mockApiRequest.mockImplementationOnce(async()=>({ bootstrapChanges:[change(newest,5,99999)],changes:Array.from({length:200},(_,i)=>change({...history(),id:`old-${i}`,sessionId:`old-${i}`},1,i+1)),cursor:200,hasMore:true,dataGeneration:0,aiResultGeneration:0 }))
    .mockImplementationOnce(()=>{entered();return new Promise(resolve=>{nextPage=resolve;});});
  const sync = runLearningSync('A');await nextPageStarted;
  expect(mockApiRequest.mock.calls[1][0]).toContain('cursor=200');
  expect((await getLearningRecords())[0]).toMatchObject({id:'latest',topicTitle:'Latest answer'});
  nextPage({changes:[change({...newest,topicTitle:'Stale old answer'},1,201),change({...history(),id:'old-last'},1,202)],cursor:202,hasMore:false,dataGeneration:0,aiResultGeneration:0});
  await sync;
  expect((await getLearningRecords())[0]).toMatchObject({id:'latest',topicTitle:'Latest answer'});
  expect((await getLearningSyncStatus()).cursor).toBe(202);
});

it('coalesces queued note text only, keeping tags, flush and retries in the same workspace', async () => {
  await switchLearningSyncAccount('A');
  const write = (note: string) => updateAnnotationStore(store => setAnnotationEntry(store, annotationTarget, {
    ...(store.entries[annotationKey] ?? createEmptyAnnotationEntry(annotationTarget)), note,
  }), annotationTarget);
  jest.mocked(NativeStorage.multiSet).mockClear();
  const edits = Array.from({ length: 20 }, (_, index) => write(String(index)));
  const tag = updateAnnotationStore(store => setAnnotationEntry(store, annotationTarget, { ...store.entries[annotationKey], tagIds: ['good'] }));
  const after = [write('final'), write('final edit')];
  await expect(flushPendingAnnotationSaves()).resolves.toBe(true);
  await Promise.all([...edits, tag, ...after]);
  const documents = jest.mocked(NativeStorage.multiSet).mock.calls.filter(([entries]) => entries.some(([key]) => key === ANNOTATION_STORAGE_KEY));
  expect(documents).toHaveLength(3);
  expect(JSON.parse(mockValues.get(ANNOTATION_STORAGE_KEY)!).entries[annotationKey]).toMatchObject({ note: 'final edit', tagIds: ['good'] });
  jest.mocked(NativeStorage.multiSet).mockRejectedValueOnce(new Error('disk_busy'));
  await expect(Promise.all([write('retry'), write('retry final')])).rejects.toThrow('disk_busy');
  await expect(flushPendingAnnotationSaves()).resolves.toBe(false);
  await retryAnnotationStoreWrite();
  expect(JSON.parse(mockValues.get(ANNOTATION_STORAGE_KEY)!).entries[annotationKey].note).toBe('retry final');
});

it('applies an incremental retirement to an existing annotation workspace without losing other tags or notes', async () => {
  await switchLearningSyncAccount('A');
  const at = history().createdAt;
  const old = {bankId:'radiotelephony' as const, categoryId:'aca', topicId:'aca526', cardId:'radiotelephony-fzy-152304'};
  const key = questionBankCardTargetKey(old);
  const clean = noteStore('保留这条笔记');
  const original = setAnnotationEntry(clean, old, {...createEmptyAnnotationEntry(old),tagIds:['good']});
  const pull = async (document: typeof clean, version: number) => {
    mockApiRequest.mockResolvedValue({cursor:version,hasMore:false,changes:[{kind:'document',entityKey:'annotations',cursor:version,
      version,changedAt:at,payload:{documentKey:'annotations',document,version,updatedAt:at}}]});
    await runLearningSync('A');
    return readAnnotationStore();
  };
  expect((await pull(original,1)).entries[key].tagIds).toEqual(['good']);
  const entryDate=original.entries[key].updatedAt;
  const updated=await pull({...clean,deletedEntries:{[key]:{at:entryDate,base:entryDate}}},2);
  expect(updated.entries[key]).toBeUndefined();
  expect(updated.entries[annotationKey]).toEqual(clean.entries[annotationKey]);
  expect(updated.tagDefinitions).toEqual(original.tagDefinitions);
});
