import { prepareVoiceCatalog } from './voice-catalog';
import { vocabularyFavoriteReference } from './discovery-extensions';
import { captureFavoriteScope, rememberFavoriteOrigin, useFavoriteOrigins } from './favorite-origin';
import { currentVocabularyPolicy, currentVocabularyRelease, migrateCurrentVocabulary, subscribeVocabularyCatalog } from './live-catalog';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { assertLearningWriteContext, captureLearningWriteContext, mutateVocabularyInCurrentWorkspace } from '@/features/sync/learning-sync.native';

import {
  createEmptyVocabularyState,
  readVocabularyState,
  subscribeVocabularyState,
  writeVocabularyState,
} from './persistence';
import {
  favoriteKeyForWord,
  favoriteProgressFor,
  normalizeFavoriteWord,
  isWordFavorite,
  type WordFavoriteReference,
} from './favorites';
import type {
  VocabularyBook,
  VocabularyBookStats,
  VocabularyState,
  VocabularyStudySession,
  VocabularyTestResult,
  VocabularyWordProgress,
  VocabularyWordStatus,
} from './types';

let mutationQueue = Promise.resolve();

async function mutateVocabularyState(updater: (state: VocabularyState) => VocabularyState, reference?: WordFavoriteReference, targetFavorite?: boolean) {
  const scope = reference ? captureFavoriteScope() : undefined;
  const context = captureLearningWriteContext();
  let changed = false;
  let result = createEmptyVocabularyState();
  const next = mutationQueue.catch(() => undefined).then(() => mutateVocabularyInCurrentWorkspace(context, async commit => {
    const original = await readVocabularyState({ migrate: false });
    const current = migrateCurrentVocabulary(original);
    if (reference && scope && normalizeFavoriteWord(reference.word) && !favoriteKeyForWord(reference.word)) {
      await rememberFavoriteOrigin(reference, false, scope, { favorite: targetFavorite });
      result = current;
      return current;
    }
    const updated = updater(current);
    if (updated === current && current === original) {
      result = current;
      return current;
    }
    changed = true;
    result = await writeVocabularyState(updated, commit);
    if (reference && scope && (reference.source || isWordFavorite(reference, current))) {
      await rememberFavoriteOrigin(reference, isWordFavorite(reference, current), scope).catch(() => undefined);
    }
    return result;
  }, () => changed));
  mutationQueue = next.then(() => undefined, () => undefined);
  await next;
  return result;
}

export function progressFor(wordId: string, state: VocabularyState): VocabularyWordProgress {
  return state.words[wordId] ?? { status: 'new', favorite: false, updatedAt: new Date(0).toISOString() };
}

export function statsForBook(book: VocabularyBook, state: VocabularyState): VocabularyBookStats {
  // Verified releases register the primary word and its aliases under its
  // own stable ID. Keep the general lookup for legacy or filtered books.
  const canonical = currentVocabularyRelease()?.dataset.books.includes(book);
  const stats: VocabularyBookStats = { total: book.words.length, learned: 0, known: 0, vague: 0, forgot: 0, wrong: 0, favorite: 0 };
  for (const word of book.words) {
    const progress = state.words[word.id];
    if (progress && progress.status !== 'new') stats.learned += 1;
    if (progress?.status === 'known') stats.known += 1;
    if (progress?.status === 'vague') stats.vague += 1;
    if (progress?.status === 'forgot') stats.forgot += 1;
    if (progress?.status === 'wrong') stats.wrong += 1;
    if (canonical ? progress?.favorite : isWordFavorite({ word: word.word, wordId: word.id }, state)) stats.favorite += 1;
  }
  return stats;
}

export function useVocabularyState() {
  useEffect(() => { void prepareVoiceCatalog(); }, []);
  const [state, setState] = useState<VocabularyState>(createEmptyVocabularyState);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(n => n + 1), []);

  useEffect(() => subscribeVocabularyCatalog(() => { void mutateVocabularyState(current => current).catch(() => undefined); }), []);

  useEffect(() => {
    let active = true;
    setError(false);
    let observedWrite = false;
    const context = captureLearningWriteContext();
    void readVocabularyState().then((next) => {
      if (active && !observedWrite) { assertLearningWriteContext(context); setState(next); setReady(true); }
    }).catch(() => { if (active) setError(true); });
    const unsubscribe = subscribeVocabularyState((next) => { if (active) { observedWrite = true; setState(next); setReady(true); setError(false); } });
    return () => { active = false; unsubscribe(); };
  }, [attempt]);

  return { ready, state, error, retry };
}

export async function setWordFavorite(reference: WordFavoriteReference, favorite: boolean) {
  const updatedAt = new Date().toISOString();
  return mutateVocabularyState((current) => {
    const key = favoriteKeyForWord(reference.word);
    if (!key) return current;
    const words = {
      ...current.words,
      [key]: { ...progressFor(key, current), favorite, updatedAt },
    };
    if (reference.wordId) {
      words[reference.wordId] = {
        ...progressFor(reference.wordId, current),
        favorite,
        updatedAt,
      };
    }
    return { ...current, words, updatedAt };
  }, reference, favorite);
}

export async function toggleWordFavorite(reference: WordFavoriteReference) {
  let favorite = false;
  return mutateVocabularyState((current) => {
    favorite = !isWordFavorite(reference, current);
    const updatedAt = new Date().toISOString();
    const key = favoriteKeyForWord(reference.word);
    if (!key) return current;
    const words = {
      ...current.words,
      [key]: { ...progressFor(key, current), favorite, updatedAt },
    };
    if (reference.wordId) {
      words[reference.wordId] = {
        ...progressFor(reference.wordId, current),
        favorite,
        updatedAt,
      };
    }
    return { ...current, words, updatedAt };
  }, reference);
}

export async function migrateLegacyVocabularyFavorites(books: VocabularyBook[]) {
  const migratedAt = new Date().toISOString();
  return mutateVocabularyState((current) => {
    let words = current.words;
    let changed = false;
    for (const book of books) {
      for (const word of book.words) {
        const legacy = current.words[word.id];
        const key = favoriteKeyForWord(word.word);
        if (!legacy || !key || key === word.id) continue;
        const canonical = words[key];
        if (!legacy.favorite && !canonical) continue;
        if (canonical && Date.parse(canonical.updatedAt) >= Date.parse(legacy.updatedAt)) continue;
        if (!changed) words = { ...current.words };
        words[key] = { ...progressFor(key, current), favorite: legacy.favorite, updatedAt: legacy.updatedAt };
        changed = true;
      }
    }
    return changed ? { ...current, words, updatedAt: migratedAt } : current;
  });
}

export function useWordFavorites() {
  const { ready, state, error, retry } = useVocabularyState();
  const origins = useFavoriteOrigins();
  const isFavorite = useCallback((reference: WordFavoriteReference) => {
    const stored = favoriteProgressFor(reference, state);
    return stored?.favorite ?? Boolean(origins?.local[normalizeFavoriteWord(reference.word)]);
  }, [state, origins]);
  const toggleFavorite = useCallback((reference: WordFavoriteReference) =>
    setWordFavorite(reference, !isFavorite(reference)), [isFavorite]);
  const setFavorite = useCallback((reference: WordFavoriteReference, favorite: boolean) => setWordFavorite(reference, favorite), []);
  return { ready: ready && Boolean(origins), state, error, retry, origins, isFavorite, toggleFavorite, setFavorite };
}

export function useVocabularyProgress(books: VocabularyBook[]) {
  const { ready, state, error, retry } = useVocabularyState();

  // Current releases already use word IDs for favorites. Scan once per
  // catalog, not after every answer. A legacy catalog still handles late sync.
  const policy = currentVocabularyPolicy();
  const hasLegacyKeys = useMemo(() => !policy ? books.length > 0 : books.some(book => book.words.some(word => {
    const key = favoriteKeyForWord(word.word);
    return key && key !== word.id;
  })), [books, policy]);

  useEffect(() => {
    if (ready && hasLegacyKeys) void migrateLegacyVocabularyFavorites(books).catch(() => { /* Explicit save actions report failures; migration is idempotent and retried on reload. */ });
  }, [books, ready, hasLegacyKeys, state.updatedAt]);

  const setStatus = useCallback(async (wordId: string, status: VocabularyWordStatus) => {
    const updatedAt = new Date().toISOString();
    return mutateVocabularyState((current) => {
      const policy=currentVocabularyPolicy(),retired=Object.hasOwn(policy?.retiredIds??{},wordId);
      const target=retired?policy!.retiredIds[wordId]:wordId;
      let studySession=current.studySession;
      if(studySession&&target&&status!=='new'&&studySession.wordIds.includes(target)){
        const answers={...studySession.answers,[target]:status};
        const nextWordId=retired&&studySession.nextWordId===target?studySession.wordIds.find(id=>!answers[id])??null:studySession.nextWordId;
        studySession={...studySession,answers,nextWordId,updatedAt};
      }
      return {...current,words:{...current.words,[wordId]:{...progressFor(wordId,current),status,updatedAt}},...(studySession?{studySession}:{}),updatedAt};
    });
  }, []);

  const toggleFavorite = useCallback((word: { id: string; word: string }) => {
    const reference = vocabularyFavoriteReference(word);
    return setWordFavorite({ ...reference, source: 'vocabulary' }, !isWordFavorite(reference, state));
  }, [state]);

  const resetBook = useCallback(async (book: VocabularyBook) => {
    const updatedAt = new Date().toISOString();
    return mutateVocabularyState((current) => {
      const words = { ...current.words };
      for (const word of book.words) words[word.id] = { ...progressFor(word.id, current), status: 'new', updatedAt };
      return { ...current, words, updatedAt, ...(current.studySession ? {studySession:{...current.studySession,nextWordId:null,answers:{},updatedAt}} : {}) };
    });
  }, []);

  const saveTestResult = useCallback(async (lastTest: VocabularyTestResult) => mutateVocabularyState((current) => ({
    ...current,
    lastTest,
    updatedAt: lastTest.completedAt,
  })), []);

  const saveStudySession = useCallback(async (studySession:VocabularyStudySession) => mutateVocabularyState(current=>({...current,studySession:{...studySession,answers:current.studySession?.startedAt===studySession.startedAt?{...studySession.answers,...current.studySession.answers}:studySession.answers??{}},updatedAt:studySession.updatedAt})), []);

  // The study screen reads the current word only. Keep the native hook
  // compatible with library callers without counting every book on that path.
  const getBookStats = useMemo(() => {
    let cached: Record<string, VocabularyBookStats> | undefined;
    return () => cached ??= Object.fromEntries(books.map(book => [book.id, statsForBook(book, state)]));
  }, [books, state]);

  return { ready, state, error, retry, get statsByBook() { return getBookStats(); }, setStatus, toggleFavorite, resetBook, saveTestResult, saveStudySession };
}

export function resetVocabularyMutationQueueForTests() {
  mutationQueue = Promise.resolve();
}
