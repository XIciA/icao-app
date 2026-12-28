import { extensionForTerm, extensionHeadword } from './discovery-extensions';
import retiredLookupOnly from './retired-lookup-only.json';
import phrases from '@/features/question-bank/static-word-lookup/data/aviation-phrases.json';
import type { StaticWordLookupEntry } from '@/features/question-bank/static-word-lookup/repository';
import { vocabularyRetiredFavoriteKeys } from '@icao/contracts';
import { currentVocabularyFavoriteOwner, currentVocabularyPolicy } from './live-catalog';
import { primaryOriginalExampleFor } from './original-examples';

import type { VocabularyBook, VocabularyState, VocabularyWord, VocabularyWordProgress } from './types';

// Public v10 has tombstones for these bundled lookups even if its catalog
// has not loaded yet. A verified live release always takes precedence.
const offlineTombstones = new Set(retiredLookupOnly);
export const WORD_FAVORITE_KEY_PREFIX = '__word_favorite__:v1:';

export type FavoriteSource = 'bank' | 'vocabulary' | 'listen' | 'read' | 'search';
export type WordFavoriteReference = {
  source?: FavoriteSource;
  word: string;
  wordId?: string;
};

export type WordFavoriteItem = {
  key: string;
  word: string;
  meaning: string;
  ipa?: string;
  aviationMeaning?: string;
  generalMeaning?: string;
  example?: string;
  exampleTranslation?: string;
  extension?: VocabularyWord;
  bookNames: string[];
  wordIds: string[];
  sources: ('vocabulary' | 'lookup')[];
  updatedAt: string;
};

const apostrophes = /[‘’‛ʻʼ]/g;
const hyphens = /[‐‑‒–—―−]/g;

export function normalizeFavoriteWord(value: string) {
  return value
    .normalize('NFKC')
    .replace(apostrophes, "'")
    .replace(hyphens, '-')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('en-US');
}

export function favoriteKeyForWord(value: string) {
  const term = normalizeFavoriteWord(value);
  if (!term) return undefined;
  const normalized = extensionHeadword(extensionForTerm(term))?.toLowerCase() ?? term;
  const key = `${WORD_FAVORITE_KEY_PREFIX}${encodeURIComponent(normalized)}`;
  const owner = currentVocabularyFavoriteOwner(value);
  if (owner === null || (!currentVocabularyPolicy() && offlineTombstones.has(normalized))) return undefined;
  if (owner) return owner;
  return currentVocabularyPolicy() ? key : vocabularyRetiredFavoriteKeys[key] ?? key;
}

export function favoriteWordFromKey(key: string) {
  if (!key.startsWith(WORD_FAVORITE_KEY_PREFIX)) return undefined;
  try {
    return decodeURIComponent(key.slice(WORD_FAVORITE_KEY_PREFIX.length));
  } catch {
    return undefined;
  }
}

export function favoriteProgressFor(reference: WordFavoriteReference, state: VocabularyState): VocabularyWordProgress | undefined {
  const key = favoriteKeyForWord(reference.word);
  const canonical = key ? state.words[key] : undefined;
  if (canonical) return canonical;
  return reference.wordId ? state.words[reference.wordId] : undefined;
}

export function isWordFavorite(reference: WordFavoriteReference, state: VocabularyState) {
  return Boolean(favoriteProgressFor(reference, state)?.favorite);
}

export function wordFavoriteUpdatedAt(reference: WordFavoriteReference, state: VocabularyState) {
  return favoriteProgressFor(reference, state)?.updatedAt ?? new Date(0).toISOString();
}

export function buildWordFavoriteItems({
  books,
  lookupEntries,
  state,
  local = {},
}: {
  books: VocabularyBook[];
  lookupEntries: StaticWordLookupEntry[];
  state: VocabularyState;
  local?: Record<string, string>;
}) {
  const lookupByWord = new Map(lookupEntries.map((entry) => [normalizeFavoriteWord(entry.word), entry]));
  for (const entry of phrases) if (!lookupByWord.has(entry.word)) {
    lookupByWord.set(entry.word, { ...entry, ipa: '', generalMeaning: '' });
  }
  const vocabularyByWord = new Map<string, { bookNames: Set<string>; word: VocabularyWord }>();

  for (const book of books) {
    for (const word of book.words) {
      const key = normalizeFavoriteWord(word.word);
      const current = vocabularyByWord.get(key);
      if (current) current.bookNames.add(book.name);
      else vocabularyByWord.set(key, { bookNames: new Set([book.name]), word });
    }
  }

  const favoriteWords = new Map<string, string>();
  for (const [word, updatedAt] of Object.entries(local)) {
    const key = favoriteKeyForWord(word);
    if (key && state.words[key]) continue;
    favoriteWords.set(word, updatedAt);
  }
  for (const [key, progress] of Object.entries(state.words)) {
    const word = favoriteWordFromKey(key);
    if (word && progress.favorite) favoriteWords.set(word, progress.updatedAt);
  }
  for (const [wordKey, vocabulary] of vocabularyByWord) {
    if (isWordFavorite({ word: vocabulary.word.word, wordId: vocabulary.word.id }, state)) {
      favoriteWords.set(wordKey, wordFavoriteUpdatedAt({ word: vocabulary.word.word, wordId: vocabulary.word.id }, state));
    }
  }

  return Array.from(favoriteWords, ([canonicalWord, updatedAt]) => {
    const vocabulary = vocabularyByWord.get(canonicalWord);
    const extension = vocabulary ? undefined : extensionForTerm(canonicalWord);
    const card = vocabulary?.word ?? extension;
    const example = card ? primaryOriginalExampleFor(card) : undefined;
    const lookup = lookupByWord.get(canonicalWord);
    if (!card && !lookup) return undefined;
    const sources: WordFavoriteItem['sources'] = [
      ...(vocabulary ? ['vocabulary' as const] : []),
      ...(lookup || extension ? ['lookup' as const] : []),
    ];
    return {
      key: favoriteKeyForWord(canonicalWord) ?? 'local.' + canonicalWord,
      word: vocabulary?.word.word ?? extensionHeadword(extension) ?? lookup!.word,
      ...(extension ? { extension } : {}),
      meaning: card?.meaning ?? lookup!.aviationMeaning,
      ...(lookup ? { ipa: lookup.ipa, aviationMeaning: lookup.aviationMeaning, generalMeaning: lookup.generalMeaning } : {}),
      ...(example ? { example: example.text, exampleTranslation: example.translation } : {}),
      bookNames: vocabulary ? Array.from(vocabulary.bookNames) : [],
      wordIds: vocabulary ? [vocabulary.word.id] : [],
      sources,
      updatedAt,
    } satisfies WordFavoriteItem;
  }).filter((item): item is WordFavoriteItem => Boolean(item))
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt) || left.word.localeCompare(right.word, 'en'));
}
