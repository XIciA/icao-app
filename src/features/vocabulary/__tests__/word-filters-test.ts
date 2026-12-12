import { createEmptyVocabularyState } from '../persistence';
import { releaseFixture } from '../test-support/live-fixture';
import { filterVocabularyWords, toggleVocabularyStatus } from '../word-filters';
import { prepareVocabularySession } from '../study-session';

const words = releaseFixture().dataset.books.flatMap(book => book.words).slice(0, 4);
const [a, b, c, d] = words;
const state = { ...createEmptyVocabularyState(), words: {
  [a.id]: { status: 'vague' as const, favorite: true, updatedAt: '2026-11-01T00:00:00.000Z' },
  [b.id]: { status: 'forgot' as const, favorite: true, updatedAt: '2026-11-01T00:00:00.000Z' },
  [c.id]: { status: 'known' as const, favorite: true, updatedAt: '2026-11-01T00:00:00.000Z' },
  [d.id]: { status: 'vague' as const, favorite: false, updatedAt: '2026-11-01T00:00:00.000Z' },
} };
const filters = { statuses: ['vague', 'forgot'] as const, favoritesOnly: true, query: '' };
it('unions familiarity states and intersects favorites and search', () => {
  expect(filterVocabularyWords(words, state, filters).map(word => word.id)).toEqual([a.id, b.id]);
  expect(filterVocabularyWords(words, state, { ...filters, query: a.word }).map(word => word.id)).toContain(a.id);
  expect(filterVocabularyWords(words, state, { ...filters, query: 'no-such-word-abc' })).toEqual([]);
});
it('all familiarity states keeps favorites and toggling the last state returns all', () => {
  expect(toggleVocabularyStatus(['vague'], 'vague')).toEqual([]);
  expect(toggleVocabularyStatus(['vague'], 'forgot')).toEqual(['vague', 'forgot']);
  expect(filterVocabularyWords(words, state, { ...filters, statuses: [] }).map(word => word.id)).toEqual([a.id, b.id, c.id]);
});
it('retains the started queue when a word changes familiarity or loses its favorite', () => {
  const session = prepareVocabularySession(filterVocabularyWords(words, state, filters), state, 'frequency');
  const changed = { ...state, words: { ...state.words, [a.id]: { ...state.words[a.id], status: 'known' as const, favorite: false } }, studySession: session.session };
  expect(filterVocabularyWords(words, changed, filters).map(word => word.id)).toEqual([b.id]);
  expect(prepareVocabularySession(session.queue, changed, 'frequency').queue.map(word => word.id)).toEqual(session.queue.map(word => word.id));
});
