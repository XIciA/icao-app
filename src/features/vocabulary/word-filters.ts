import { vocabularyFavoriteReference } from './discovery-extensions';
import type { VocabularyState, VocabularyWord, VocabularyWordStatus } from './types';
import { isWordFavorite } from './favorites';
import { originalExamplesFor } from './original-examples';

export type VocabularyWordFilters = {
  statuses: readonly VocabularyWordStatus[];
  favoritesOnly: boolean;
  query: string;
};

export function toggleVocabularyStatus(statuses: readonly VocabularyWordStatus[], status: VocabularyWordStatus) {
  return statuses.includes(status) ? statuses.filter(value => value !== status) : [...statuses, status];
}

/** Familiarity states are a union; search and favorites further restrict that union. */
export function filterVocabularyWords(words: readonly VocabularyWord[], state: VocabularyState, filters: VocabularyWordFilters) {
  const needle = filters.query.trim().toLocaleLowerCase();
  return words.filter(word => {
    if (filters.statuses.length && !filters.statuses.includes(state.words[word.id]?.status ?? 'new')) return false;
    if (filters.favoritesOnly && !isWordFavorite(vocabularyFavoriteReference(word), state)) return false;
    if (!needle) return true;
    const examples = originalExamplesFor(word).map(example => `${example.text} ${example.translation}`).join(' ');
    return `${word.word} ${word.meaning} ${examples}`.toLocaleLowerCase().includes(needle);
  });
}
