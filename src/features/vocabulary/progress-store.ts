import { prepareVoiceCatalog } from './voice-catalog';
import { vocabularyFavoriteReference } from './discovery-extensions';
import { captureFavoriteScope, rememberFavoriteOrigin, useFavoriteOrigins } from './favorite-origin';
import { currentVocabularyPolicy, migrateCurrentVocabulary, subscribeVocabularyCatalog } from './live-catalog';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { enqueueVocabularyDocument } from '@/features/sync/learning-sync';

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
  let result = createEmptyVocabularyState();
  const next = mutationQueue.catch(() => undefined).then(async () => {
    const original = await readVocabularyState({ migrate: false });
    const current = migrateCurrentVocabulary(original);
    if (reference && scope && normalizeFavoriteWord(reference.word) && !favoriteKeyForWord(reference.word)) {
      await rememberFavoriteOrigin(reference, false, scope, { favorite: targetFavorite });
      result = current;
      return;
    }
    const updated = updater(current);
    if (updated === current && current === original) {
      result = current;
      return;
    }
    result = await writeVocabularyState(updated);
    await enqueueVocabularyDocument(result);
    if (reference && scope && (reference.source || isWordFavorite(reference, current))) {
      await rememberFavoriteOrigin(reference, isWordFavorite(reference, current), scope).catch(() => undefined);
    }
  });
  mutationQueue = next;
  await next;
  return result;
}

export function progressFor(wordId: string, state: VocabularyState): VocabularyWordProgress {
  return state.words[wordId] ?? { status: 'new', favorite: false, updatedAt: new Date(0).toISOString() };
}

export function statsForBook(book: VocabularyBook, state: VocabularyState): VocabularyBookStats {
  const stats: VocabularyBookStats = { total: book.words.length, learned: 0, known: 0, vague: 0, forgot: 0, wrong: 0, favorite: 0 };
  for (const word of book.words) {
    const progress = progressFor(word.id, state);
    if (progress.status !== 'new') stats.learned += 1;
    if (progress.status === 'known') stats.known += 1;
    if (progress.status === 'vague') stats.vague += 1;
    if (progress.status === 'forgot') stats.forgot += 1;
    if (progress.status === 'wrong') stats.wrong += 1;
    if (isWordFavorite({ word: word.word, wordId: word.id }, state)) stats.favorite += 1;
  }
  return stats;
}

export function useVocabularyState() {
  useEffect(() => { void prepareVoiceCatalog(); }, []);
  const [state, setState] = useState<VocabularyState>(createEmptyVocabularyState);
  const [ready, setReady] = useState(false);

  useEffect(() => subscribeVocabularyCatalog(() => { void mutateVocabularyState(current => current).catch(() => undefined); }), []);

  useEffect(() => {
    let active = true;
    void readVocabularyState().then((next) => {
      if (active) { setState(next); setReady(true); }
    });
    const unsubscribe = subscribeVocabularyState((next) => { if (active) setState(next); });
    return () => { active = false; unsubscribe(); };
  }, []);

  return { ready, state };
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
  const { ready, state } = useVocabularyState();
  const origins = useFavoriteOrigins();
  const isFavorite = useCallback((reference: WordFavoriteReference) => {
    const stored = favoriteProgressFor(reference, state);
    return stored?.favorite ?? Boolean(origins?.local[normalizeFavoriteWord(reference.word)]);
  }, [state, origins]);
  const toggleFavorite = useCallback((reference: WordFavoriteReference) =>
    setWordFavorite(reference, !isFavorite(reference)), [isFavorite]);
  const setFavorite = useCallback((reference: WordFavoriteReference, favorite: boolean) => setWordFavorite(reference, favorite), []);
  return { ready: ready && Boolean(origins), state, origins, isFavorite, toggleFavorite, setFavorite };
}

export function useVocabularyProgress(books: VocabularyBook[]) {
  const { ready, state } = useVocabularyState();

  useEffect(() => {
    if (ready && books.length) void migrateLegacyVocabularyFavorites(books);
  }, [books, ready, state.updatedAt]);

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

  const toggleFavorite = useCallback((word: { id: string; word: string }) => toggleWordFavorite({ ...vocabularyFavoriteReference(word), source: 'vocabulary' }), []);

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

  const statsByBook = useMemo(() => Object.fromEntries(books.map((book) => [book.id, statsForBook(book, state)])), [books, state]);

  return { ready, state, statsByBook, setStatus, toggleFavorite, resetBook, saveTestResult, saveStudySession };
}

export function resetVocabularyMutationQueueForTests() {
  mutationQueue = Promise.resolve();
}
