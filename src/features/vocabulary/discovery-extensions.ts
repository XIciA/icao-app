import { vocabularyTerms } from '@icao/contracts/vocabulary-live';
import data from './discovery-extension-cards.json';
import { currentVocabularyFavoriteOwner, currentVocabularyRelease } from './live-catalog';
import type { VocabularyWord } from './types';

// Local reading/listening cards are display data, never a book release or a
// progress ID. Use object identity: a future live release may reuse the ID.
const cards: VocabularyWord[] = data as VocabularyWord[];
const headwords = new WeakMap<object, string>();
const byTerm = new Map<string, VocabularyWord>();
export const extensionTokens = new Set<string>();
for (const card of cards) {
  const terms = vocabularyTerms(card);
  headwords.set(card, terms[0] ?? card.word);
  byTerm.set(card.word.toLowerCase(), card);
  for (const term of terms) {
    byTerm.set(term.toLowerCase(), card);
    for (const token of term.split(' ')) extensionTokens.add(token.toLowerCase());
  }
}

export function extensionHeadword(card?: { id: string; word: string }) {
  return card && headwords.get(card);
}

export function vocabularyFavoriteReference(card: { id: string; word: string }) {
  const term = extensionHeadword(card);
  return term ? { word: term } : { word: card.word, wordId: card.id };
}

let cache: { release: ReturnType<typeof currentVocabularyRelease>; words: VocabularyWord[] } | undefined;

export function discoveryExtensions() {
  const release = currentVocabularyRelease();
  if (cache && cache.release === release) return cache.words;
  // Do not reactivate a retired word or alias, even when an older offline
  // book contains only a partial list of available words.
  const words = !release ? cards : cards.filter(card =>
    !Object.hasOwn(release.policy.retiredIds, card.id)
    && !Object.hasOwn(release.policy.testWords, card.id)
    && [card.word, ...vocabularyTerms(card)].every(term => currentVocabularyFavoriteOwner(term) === undefined));
  cache = { release, words };
  return words;
}

/** Recap rows contain plain terms, not word objects. Honor the same alias and pronunciation. */
export function extensionForTerm(term: string) {
  const card = byTerm.get(term.toLowerCase());
  return card && discoveryExtensions().includes(card) ? card : undefined;
}
