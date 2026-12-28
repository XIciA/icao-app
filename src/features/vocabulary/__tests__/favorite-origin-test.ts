import { act, renderHook, waitFor } from '@testing-library/react-native';
import Storage from '@/platform/storage';
import { buildWordFavoriteItems, favoriteKeyForWord } from '../favorites';
import { favoriteOriginLabel } from '../favorite-origin';
import { installVocabularyRelease } from '../live-catalog';
import { releaseFixture } from '../test-support/live-fixture';
import { setWordFavorite, useWordFavorites } from '../progress-store.native';
import { VOCABULARY_STORAGE_KEY, readVocabularyState } from '../persistence';

let mockOwner = 'a';
let mockGeneration = 0;
let mockBase = 'test1';
const mockCommit = jest.fn(async state => Storage.setItem('icao.vocabulary.v1.state', JSON.stringify(state)));
jest.mock('@/platform/api-client', () => ({ getApiBaseUrl: () => mockBase }));
jest.mock('@/features/sync/learning-sync.native', () => ({
  captureLearningWriteContext: () => mockOwner,
  assertLearningWriteContext: jest.fn(),
  favoriteOriginOwner: () => mockOwner,
  favoriteOriginEpoch: () => String(mockGeneration),
  favoriteOriginScope: async () => ({ owner: mockOwner, generation: mockGeneration }),
  mutateVocabularyInCurrentWorkspace: async (_: unknown, fn: (commit: typeof mockCommit) => Promise<unknown>) => fn(mockCommit),
}));

beforeEach(async () => {
  await Storage.clear();
  mockOwner = 'a'; mockGeneration = 0; mockBase = 'test1';
  mockCommit.mockClear();
});

const retired = { word: 'bird strike', source: 'listen' as const };
it('keeps a local-only lookup through remount and undo with no retired progress, and isolates owner, environment and reset', async () => {
  expect(favoriteKeyForWord(retired.word)).toBeUndefined();
  await setWordFavorite(retired, true);
  await setWordFavorite(retired, false);
  await setWordFavorite({ ...retired, source: 'search' }, true);
  expect(mockCommit).not.toHaveBeenCalled();
  expect(await Storage.getItem(VOCABULARY_STORAGE_KEY)).toBeNull();
  const hook = await renderHook(useWordFavorites);
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  expect(hook.result.current.isFavorite(retired)).toBe(true);
  expect(favoriteOriginLabel(hook.result.current.origins, retired)).toBe('收藏自 · 陆空通话精听');
  expect(buildWordFavoriteItems({ state: hook.result.current.state, books: [], lookupEntries: [], local: hook.result.current.origins?.local }))
    .toMatchObject([{ word: 'bird strike', meaning: '鸟击' }]);
  for (const [owner, base, generation, saved] of [
    ['b', 'test1', 0, false], ['a', 'test2', 0, false], ['a', 'test1', 1, false], ['a', 'test1', 0, true],
  ] as const) {
    mockOwner = owner; mockBase = base; mockGeneration = generation;
    await hook.rerender({});
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    expect(hook.result.current.isFavorite(retired)).toBe(saved);
  }
  await act(async () => { await hook.result.current.toggleFavorite(retired); });
  await waitFor(() => expect(hook.result.current.isFavorite(retired)).toBe(false));
  expect(mockCommit).not.toHaveBeenCalled();
});

it('preserves first source when a regular word is saved from another module, without adding fields', async () => {
  await setWordFavorite({ word: 'runway', source: 'bank' }, true);
  await setWordFavorite({ word: 'Runway', source: 'read' }, false);
  await setWordFavorite({ word: 'runway', source: 'read' }, true);
  const hook = await renderHook(useWordFavorites);
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  expect(favoriteOriginLabel(hook.result.current.origins, { word: 'runway' })).toBe('收藏自 · 题库');
  const state = await readVocabularyState();
  expect(Object.keys(state.words)).toHaveLength(1);
  expect(Object.keys(Object.values(state.words)[0]!).sort()).toEqual(['favorite', 'status', 'updatedAt']);
});

it('converges to a reinstated live ID on the next explicit edit and never revives the retired ID', async () => {
  mockBase = 'reinstated';
  await setWordFavorite(retired, true);
  const release = releaseFixture();
  const word = release.dataset.books[0]!.words[0]!;
  word.word = retired.word;
  release.policy.retiredFavoriteKeys['__word_favorite__:v1:bird%20strike'] = null;
  installVocabularyRelease(mockBase, release);
  const hook = await renderHook(useWordFavorites);
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  expect(hook.result.current.isFavorite(retired)).toBe(true);
  await act(async () => { await hook.result.current.toggleFavorite(retired); });
  await waitFor(() => expect(hook.result.current.isFavorite(retired)).toBe(false));
  expect(Object.keys((await readVocabularyState()).words)).toEqual([word.id]);
  expect(hook.result.current.origins?.local).toEqual({});
});
