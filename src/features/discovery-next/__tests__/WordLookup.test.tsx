/* eslint-disable import/first */
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';

import Storage from '@/platform/storage';
import { favoriteKeyForWord } from '@/features/vocabulary/favorites';
import {
  VOCABULARY_STORAGE_KEY,
  writeVocabularyState,
} from '@/features/vocabulary/persistence';
import type { VocabularyState } from '@/features/vocabulary/types';

const mockSpeakVocabulary = jest.fn<Promise<boolean>, [string]>();
const mockStopVocabularySpeech = jest.fn<Promise<void>, []>();
const mockMutateVocabulary = jest.fn(
  async (
    _context: unknown,
    update: (commit: (state: VocabularyState) => Promise<void>) => Promise<VocabularyState>,
  ) => update(async (state) => {
    await Storage.setItem(VOCABULARY_STORAGE_KEY, JSON.stringify(state));
  }),
);

jest.mock('@/features/question-bank/static-word-lookup/use-word-lookup', () => ({
  useWordLookupUpdates: () => 0,
}));

jest.mock('@/features/vocabulary/speech', () => ({
  speakVocabulary: (word: string) => mockSpeakVocabulary(word),
  stopVocabularySpeech: () => mockStopVocabularySpeech(),
}));

jest.mock('@/features/sync/learning-sync', () => ({
  assertLearningWriteContext: jest.fn(),
  captureLearningWriteContext: () => ({ ownerToken: '0:0', aiToken: 0 }),
  mutateVocabularyInCurrentWorkspace: (
    context: unknown,
    update: (commit: (state: VocabularyState) => Promise<void>) => Promise<VocabularyState>,
  ) => mockMutateVocabulary(context, update),
  enqueueVocabularyDocument: jest.fn(async () => undefined),
}));

import { resetVocabularyMutationQueueForTests } from '@/features/vocabulary/progress-store';
import { WordLookup } from '../WordLookup';

describe('WordLookup (discovery-next global dictionary sheet)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await Storage.clear();
    resetVocabularyMutationQueueForTests();
    mockSpeakVocabulary.mockResolvedValue(true);
    mockStopVocabularySpeech.mockResolvedValue(undefined);
    mockMutateVocabulary.mockImplementation(
      async (
        _context: unknown,
        update: (commit: (state: VocabularyState) => Promise<void>) => Promise<VocabularyState>,
      ) => update(async (state) => {
        await Storage.setItem(VOCABULARY_STORAGE_KEY, JSON.stringify(state));
      }),
    );
  });

  it('renders a found word with headword, IPA, aviation & general meanings, and sentence context', async () => {
    const onClose = jest.fn();
    const screen = await render(
      <WordLookup
        word="Deviation."
        sentence="Request deviation to avoid severe weather ahead."
        onClose={onClose}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('word-lookup-headword')).toHaveTextContent('deviation');
    });

    expect(screen.getByTestId('word-lookup-ipa').props.children).toMatch(/^\/.+\/$/);
    expect(screen.getByText('航空释义')).toBeTruthy();
    expect(screen.getByText('常用释义')).toBeTruthy();
    expect(screen.getByText('当前例句')).toBeTruthy();
    expect(screen.getByText(/Request deviation to avoid severe weather ahead\./)).toBeTruthy();
    expect(screen.queryByTestId('word-lookup-not-found')).toBeNull();
  });

  it('resolves curly-apostrophe and unindexed possessive forms against the canonical dictionary', async () => {
    const curlyScreen = await render(
      <WordLookup
        word="runway’s"
        sentence="Inspect the runway’s surface before departure."
        onClose={jest.fn()}
      />,
    );

    await waitFor(() => {
      expect(curlyScreen.getByTestId('word-lookup-headword')).toHaveTextContent("runway's");
    });
    expect(curlyScreen.getByText('航空释义')).toBeTruthy();
    expect(curlyScreen.queryByText(/原文：/)).toBeNull();
    await curlyScreen.unmount();

    const possessiveScreen = await render(
      <WordLookup
        word="clearance’s"
        sentence="Verify the clearance’s altitude restriction."
        onClose={jest.fn()}
      />,
    );

    await waitFor(() => {
      expect(possessiveScreen.getByTestId('word-lookup-headword')).toHaveTextContent('clearance');
    });
    expect(possessiveScreen.getByText('航空释义')).toBeTruthy();
    expect(possessiveScreen.getByText('原文：clearance’s')).toBeTruthy();
  });

  it('triggers canonical pronunciation playback and displays recoverable error on failure', async () => {
    const screen = await render(
      <WordLookup
        word="clearance"
        sentence="Confirm clearance before departure."
        onClose={jest.fn()}
      />,
    );

    const pronounceBtn = screen.getByLabelText('播放clearance发音');
    expect(mockSpeakVocabulary).not.toHaveBeenCalled();

    await fireEvent.press(pronounceBtn);
    await waitFor(() => expect(mockSpeakVocabulary).toHaveBeenCalledWith('clearance'));
    expect(screen.queryByText('发音暂不可用，请重试')).toBeNull();

    mockSpeakVocabulary.mockResolvedValueOnce(false);
    await fireEvent.press(screen.getByLabelText('播放clearance发音'));
    await waitFor(() => {
      expect(screen.getByText('发音暂不可用，请重试')).toBeTruthy();
    });
  });

  it('reuses the existing global vocabulary favorites store without creating any new storage key', async () => {
    const screen = await render(
      <WordLookup
        word="deviation"
        sentence="Request deviation to avoid weather."
        onClose={jest.fn()}
      />,
    );

    const favoriteBtn = await screen.findByLabelText('收藏');
    await waitFor(() => {
      expect(favoriteBtn.props.accessibilityState?.disabled).toBe(false);
    });

    await fireEvent.press(favoriteBtn);
    await waitFor(() => {
      expect(screen.getByLabelText('取消收藏')).toBeTruthy();
      expect(screen.getByText('已收藏')).toBeTruthy();
    });

    const keys = await Storage.getAllKeys();
    expect(keys).toEqual([VOCABULARY_STORAGE_KEY]);

    const raw = await Storage.getItem(VOCABULARY_STORAGE_KEY);
    expect(raw).toBeTruthy();
    const persisted = JSON.parse(raw!) as VocabularyState;
    const canonicalKey = favoriteKeyForWord('deviation')!;
    expect(persisted.words[canonicalKey]?.favorite).toBe(true);

    // Toggling again removes the favorite in the exact same store.
    await fireEvent.press(screen.getByLabelText('取消收藏'));
    await waitFor(() => {
      expect(screen.getByLabelText('收藏')).toBeTruthy();
    });

    const updatedRaw = await Storage.getItem(VOCABULARY_STORAGE_KEY);
    const updated = JSON.parse(updatedRaw!) as VocabularyState;
    expect(updated.words[canonicalKey]?.favorite).toBe(false);
    expect(await Storage.getAllKeys()).toEqual([VOCABULARY_STORAGE_KEY]);
  });

  it('reflects pre-existing global favorites written by question-bank or vocabulary screens', async () => {
    const canonicalKey = favoriteKeyForWord('clearance')!;
    await writeVocabularyState({
      schemaVersion: 1,
      words: {
        [canonicalKey]: {
          status: 'new',
          favorite: true,
          updatedAt: '2026-12-27T00:00:00.000Z',
        },
      },
      updatedAt: '2026-12-27T00:00:00.000Z',
    });

    const screen = await render(
      <WordLookup
        word="clearance"
        sentence="Hold short awaiting clearance."
        onClose={jest.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText('取消收藏')).toBeTruthy();
      expect(screen.getByText('已收藏')).toBeTruthy();
    });
  });

  it('handles favorite write / auth-state errors gracefully with inline retry', async () => {
    mockMutateVocabulary.mockRejectedValueOnce(new Error('learning_owner_or_generation_changed'));

    const screen = await render(
      <WordLookup
        word="deviation"
        sentence="Request deviation left of track."
        onClose={jest.fn()}
      />,
    );

    const favoriteBtn = await screen.findByLabelText('收藏');
    await waitFor(() => {
      expect(favoriteBtn.props.accessibilityState?.disabled).toBe(false);
    });

    await fireEvent.press(favoriteBtn);
    await waitFor(() => {
      expect(screen.getByTestId('word-lookup-favorite-error')).toBeTruthy();
      expect(screen.getByText('当前账号状态已更新，请登录后重试收藏。')).toBeTruthy();
    });

    // Retry succeeds cleanly using the canonical store.
    await fireEvent.press(screen.getByText('重试'));
    await waitFor(() => {
      expect(screen.queryByTestId('word-lookup-favorite-error')).toBeNull();
      expect(screen.getByLabelText('取消收藏')).toBeTruthy();
    });
  });

  it('renders a calm not-found state without crashing or showing undefined', async () => {
    const onClose = jest.fn();
    const screen = await render(
      <WordLookup
        word="UAL805"
        sentence="UAL805 cleared to land runway 36R."
        onClose={onClose}
      />,
    );

    expect(screen.getByTestId('word-lookup-headword')).toHaveTextContent('UAL805');
    expect(screen.getByTestId('word-lookup-not-found')).toBeTruthy();
    expect(screen.getByText('词典暂未收录该词条的详细释义')).toBeTruthy();
    expect(screen.getByText(/UAL805 cleared to land runway 36R\./)).toBeTruthy();
    expect(screen.getByLabelText('播放UAL805发音')).toBeTruthy();
    expect(screen.queryByTestId('word-lookup-favorite')).toBeNull();
    expect(screen.queryByText(/undefined/i)).toBeNull();

    await fireEvent.press(screen.getByTestId('word-lookup-not-found-close'));
    expect(mockStopVocabularySpeech).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('handles empty word and empty sentence gracefully without crashing', async () => {
    const screen = await render(
      <WordLookup word="   " sentence="" onClose={jest.fn()} />,
    );

    expect(screen.getByTestId('word-lookup-headword')).toHaveTextContent('未选中词条');
    expect(screen.getByText('词典暂未收录该词条的详细释义')).toBeTruthy();
    expect(screen.queryByTestId('word-lookup-pronounce')).toBeNull();
    expect(screen.queryByTestId('word-lookup-sentence')).toBeNull();
    expect(screen.queryByText(/undefined/i)).toBeNull();
  });

  it('speaks and saves the complete longest phrase independently of the tapped word', async () => {
    const sentence = 'Hold short of runway two.';
    const screen = await render(<WordLookup word="Hold" sentence={sentence} translation="在跑道外等待。" offset={0} source="listen" onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByLabelText('收藏')).not.toBeDisabled());
    expect(screen.getByTestId('word-lookup-headword')).toHaveTextContent('hold short of');
    expect(screen.getByText('在跑道外等待。')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('播放hold short of发音'));
    expect(screen.queryByLabelText('朗读例句')).toBeNull();
    expect(mockSpeakVocabulary.mock.calls.map(([word]) => word)).toEqual(['hold short of']);
    await fireEvent.press(screen.getByLabelText('收藏'));
    await waitFor(() => expect(screen.getByLabelText('取消收藏')).toBeTruthy());
    await fireEvent.press(screen.getByText('单词 · Hold'));
    expect(screen.getByTestId('word-lookup-headword')).toHaveTextContent('hold');
    await fireEvent.press(screen.getByLabelText('收藏'));
    await waitFor(() => expect(screen.getByLabelText('取消收藏')).toBeTruthy());
    const state = JSON.parse((await Storage.getItem(VOCABULARY_STORAGE_KEY))!);
    expect(state.words[favoriteKeyForWord('hold short of')!].favorite).toBe(true);
    expect(state.words[favoriteKeyForWord('hold')!].favorite).toBe(true);
    expect(JSON.stringify(state)).not.toContain('listen');
  });

  it('only enables an example button for a verified vocabulary recording and its exact sentence', async () => {
    const sentence = 'Request deviation.';
    const vocabularyWord = {
      word: 'deviation', id: 'sample', bookId: 'preview' as const, level: 1 as const,
      example: sentence, exampleTranslation: '申请偏航。', meaning: '偏航', source: { rowIndex: 1, name: 'test', sourceNo: 1 },
      learningContent: { schemaVersion: 1 as const, examples: [{text: sentence, translation: '申请偏航。', source: {
        kind: 'question-bank' as const, bankId: 'sentences900', topicId: 'test', cardId: '1', field: 'audioText' as const, label: '900 句',
      }}], derivatives: [], collocations: [], roots: [],
      coverage: { example: 'question-bank', derivatives: 'unverified', collocations: 'unverified', roots: 'unverified' } as const },
    };
    const props = { word: 'deviation', source: 'vocabulary' as const, onClose: jest.fn(), vocabularyWord };
    const screen = await render(<WordLookup {...props} sentence={sentence} />);
    await fireEvent.press(screen.getByLabelText('朗读例句'));
    expect(mockSpeakVocabulary).toHaveBeenCalledWith(sentence);
    await screen.rerender(<WordLookup {...props} sentence="Request deviation due weather." />);
    expect(screen.queryByLabelText('朗读例句')).toBeNull();
  });

  it('never presents a save control in read-only study', async () => {
    const screen = await render(<WordLookup word="runway" sentence="Cross runway 25." readOnly onClose={jest.fn()} />);
    expect(screen.queryByLabelText('收藏')).toBeNull();
    expect(screen.queryByLabelText('朗读例句')).toBeNull();
  });

  it('reads a selected technical abbreviation independently of the same ordinary word', async () => {
    mockSpeakVocabulary.mockResolvedValue(true);
    const props = { word: 'row', source: 'bank' as const, readOnly: true, onClose: jest.fn() };
    const screen = await render(<WordLookup {...props} sentence="A row of lights. ROW is active." offset={17} />);
    expect(screen.getByText('/ɑr oʊ dʌbəljuː/')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('播放ROW发音'));
    await waitFor(() => expect(mockSpeakVocabulary).toHaveBeenCalledWith('ROW'));
    await screen.rerender(<WordLookup {...props} sentence="A row of lights. ROW is active." offset={2} />);
    await fireEvent.press(screen.getByLabelText('播放row发音'));
    await waitFor(() => expect(mockSpeakVocabulary).toHaveBeenCalledWith('row'));
  });

  it('stops active pronunciation on close, background transition, and unmount', async () => {
    let finishSpeech!: (played: boolean) => void;
    mockSpeakVocabulary.mockReturnValue(
      new Promise<boolean>((resolve) => {
        finishSpeech = resolve;
      }),
    );

    let appStateListener: ((state: string) => void) | undefined;
    const addEventListenerSpy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type, handler) => {
        appStateListener = handler as (state: string) => void;
        return { remove: jest.fn() } as ReturnType<typeof AppState.addEventListener>;
      });

    try {
      const onClose = jest.fn();
      const screen = await render(
        <WordLookup
          word="runway"
          sentence="Line up and wait runway 28L."
          onClose={onClose}
        />,
      );

      await fireEvent.press(screen.getByLabelText('播放runway发音'));
      expect(mockSpeakVocabulary).toHaveBeenCalledWith('runway');

      // Backgrounding stops playback cleanly.
      await act(async () => {
        appStateListener?.('background');
      });
      expect(mockStopVocabularySpeech).toHaveBeenCalledTimes(1);

      // Closing after a background stop must not interrupt audio from another screen.
      await fireEvent.press(screen.getByTestId('word-lookup-close'));
      expect(mockStopVocabularySpeech).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);

      // Unmounting ignores late speech settlement without another global stop.
      await screen.unmount();
      expect(mockStopVocabularySpeech).toHaveBeenCalledTimes(1);

      await act(async () => {
        finishSpeech(false);
      });
    } finally {
      addEventListenerSpy.mockRestore();
    }
  });

});
