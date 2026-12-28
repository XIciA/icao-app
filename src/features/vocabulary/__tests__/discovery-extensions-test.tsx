import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { vocabularyFavoriteKey } from '@icao/contracts/vocabulary-live';
import { definitionFor, matchContext } from '@/features/question-bank/static-word-lookup/context';
import { WordLookup } from '@/features/discovery-next/WordLookup';
import Storage from '@/platform/storage';
import { discoveryExtensions, extensionHeadword, vocabularyFavoriteReference } from '../discovery-extensions';
import { buildWordFavoriteItems, favoriteKeyForWord } from '../favorites';
import { originalExamplesFor } from '../original-examples';
import { installVocabularyRelease, migrateCurrentVocabulary } from '../live-catalog';
import { releaseFixture } from '../test-support/live-fixture';
import { createEmptyVocabularyState, readVocabularyState, VOCABULARY_STORAGE_KEY } from '../persistence';
import { statsForBook, useVocabularyProgress } from '../progress-store.native';
import { VocabularyWordListView } from '../components/VocabularyLibraryViews';

let mockBase = '';
const mockCommit = async (state: unknown) => Storage.setItem(VOCABULARY_STORAGE_KEY, JSON.stringify(state));
const mockSpeak = jest.fn(async (..._: unknown[]) => true);
jest.mock('@/platform/api-client', () => ({ getApiBaseUrl: () => mockBase }));
jest.mock('@/features/question-bank/static-word-lookup/use-word-lookup', () => ({ useWordLookupUpdates: () => 0 }));
jest.mock('../speech', () => ({
  stopVocabularySpeech: async () => undefined,
  speakVocabularyWithFeedback: (...args: unknown[]) => mockSpeak(...args),
  speakVocabulary: (...args: unknown[]) => mockSpeak(...args),
}));
jest.mock('@/features/sync/learning-sync.native', () => ({
  captureLearningWriteContext: () => 'account',
  assertLearningWriteContext: jest.fn(),
  mutateVocabularyInCurrentWorkspace: async (_: unknown, fn: (commit: (state: unknown) => Promise<void>) => Promise<unknown>) =>
    fn(mockCommit),
}));

beforeEach(async () => {
  mockBase += 'a';
  await Storage.clear();
  mockSpeak.mockClear();
});

it('resolves 74 unique, source-backed extension cards and all their favorite keys without fetching books', () => {
  const cards = discoveryExtensions();
  expect(cards).toHaveLength(74);
  expect(['preview', 'icao4', 'icao5'].map(book => cards.filter(card => card.bookId === book).length)).toEqual([18, 31, 25]);
  expect(new Set(cards.map(card => favoriteKeyForWord(extensionHeadword(card)!))).size).toBe(74);
  for (const card of cards) {
    const term = extensionHeadword(card)!;
    expect(originalExamplesFor(card)).toHaveLength(1);
    expect(definitionFor(term).book).toBe(card);
    expect(vocabularyFavoriteReference(card)).toEqual({ word: term });
    expect(favoriteKeyForWord(term)).toBe(vocabularyFavoriteKey(term));
  }
});

it('separates the extension from self-assessment, offline book totals and progress filters', async () => {
  const release = installVocabularyRelease(mockBase, releaseFixture());
  const book = release.dataset.books.find(b => b.id === 'preview')!;
  const card = discoveryExtensions().find(c => c.bookId === book.id)!;
  const state = createEmptyVocabularyState();
  const onStart = jest.fn();
  const onFavorite = jest.fn();
  const stats = statsForBook(book, state);
  const screen = await render(<SafeAreaProvider initialMetrics={{ frame: { height: 812, width: 390, x: 0, y: 0 },
    insets: { top: 47, bottom: 34, left: 0, right: 0 } }}>
    <VocabularyWordListView offline book={book} state={state} stats={stats} onBack={jest.fn()} onStart={onStart}
      onToggleFavorite={onFavorite} />
  </SafeAreaProvider>);
  await fireEvent.press(screen.getByLabelText('精读与精听拓展'));
  expect(screen.getByText(/部分发音需联网/)).toBeTruthy();
  expect(screen.queryByLabelText('筛选未学')).toBeNull();
  expect(screen.queryByText('开始学习')).toBeNull();
  expect(screen.queryByText(/学习当前|学习这/)).toBeNull();
  await fireEvent.press(screen.getByLabelText('展开' + card.word));
  expect(screen.getByText(card.exampleTranslation)).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('播放' + card.word + '及原文例句'));
  expect(mockSpeak).toHaveBeenCalledWith(card.pronunciationText, card.example);
  await fireEvent.press(screen.getAllByLabelText('收藏单词')[0]);
  expect(onFavorite).toHaveBeenCalledWith(card);
  await fireEvent.press(screen.getByLabelText('筛选收藏'));
  expect(screen.queryByText(/学习当前|学习这/)).toBeNull();
  expect(screen.getByLabelText('筛选全部').props.accessibilityState.checked).toBe(false);
  await fireEvent.press(screen.getByLabelText('筛选全部'));
  expect(screen.getByLabelText('筛选收藏').props.accessibilityState.checked).toBe(false);
  expect(screen.getByText(card.exampleTranslation)).toBeTruthy();
  expect(onStart).not.toHaveBeenCalled();
  expect(statsForBook(book, state)).toEqual(stats);
});

it('shares the alias favorite across a lookup and a vocabulary row without persisting a display id', async () => {
  const release = installVocabularyRelease(mockBase, releaseFixture());
  const sentence = 'Be advised, similar callsign on frequency.';
  const selection = { word: 'callsign', sentence, offset: sentence.indexOf('callsign') };
  expect(matchContext(selection).phrase?.word).toBe('similar callsign');
  const card = definitionFor('similar callsign').book!;
  expect(favoriteKeyForWord('similar callsign')).toBe(favoriteKeyForWord('similar call sign'));
  expect(favoriteKeyForWord(card.word)).toBe(favoriteKeyForWord('similar call sign'));
  const screen = await render(<WordLookup {...selection} source="listen" onClose={jest.fn()} />);
  await waitFor(() => expect(screen.getByLabelText('收藏')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('收藏'));
  await waitFor(() => expect(screen.getByLabelText('取消收藏')).toBeTruthy());
  const state = await readVocabularyState();
  expect(Object.keys(state.words)).toEqual([vocabularyFavoriteKey('similar call sign')]);
  const items = buildWordFavoriteItems({ books: [], state, lookupEntries: [] });
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ wordIds: [], word: 'similar call sign', example: card.example, meaning: card.meaning });
  const hook = await renderHook(() => useVocabularyProgress(release.dataset.books));
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  await act(async () => { await hook.result.current.toggleFavorite(card); });
  const removed = await readVocabularyState();
  expect(Object.keys(removed.words)).toEqual([vocabularyFavoriteKey('similar call sign')]);
  expect(removed.words[vocabularyFavoriteKey('similar call sign')]?.favorite).toBe(false);
});

it('honors live adoption and tombstones and preserves the original favorite on promotion', () => {
  const card = discoveryExtensions()[0]!;
  const key = vocabularyFavoriteKey(card.word);
  const state = createEmptyVocabularyState();
  state.words[key] = { status: 'new', favorite: true, updatedAt: state.updatedAt };
  const release = releaseFixture();
  const book = release.dataset.books.find(b => b.id === card.bookId)!;
  const promoted = { ...card };
  book.words.push(promoted);
  release.policy.retiredFavoriteKeys[key] = promoted.id;
  release.policy.retiredFavoriteKeys[vocabularyFavoriteKey('similar callsign')] = null;
  installVocabularyRelease(mockBase, release);
  expect(discoveryExtensions()).not.toContain(card);
  expect(discoveryExtensions().some(c => c.word.includes('similar callsign'))).toBe(false);
  expect(definitionFor(card.word).book).toBe(promoted);
  expect(vocabularyFavoriteReference(promoted)).toEqual({ word: card.word, wordId: card.id });
  expect(vocabularyFavoriteReference(card)).toEqual({ word: card.word });
  const migrated = migrateCurrentVocabulary(state);
  expect(migrated.words[promoted.id]?.favorite).toBe(true);
  const items = buildWordFavoriteItems({ books: [book], state: migrated, lookupEntries: [] });
  expect(items).toHaveLength(1);
  expect(items[0]?.wordIds).toEqual([promoted.id]);
});
