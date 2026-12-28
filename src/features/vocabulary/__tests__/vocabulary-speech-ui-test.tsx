import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import Storage from '@/platform/storage';

import {
  speakVocabulary,
  speakVocabularyWithFeedback,
  stopVocabularySpeech,
} from '../speech';
import {
  resetVocabularySpeechSettingsForTests,
  setVocabularySpeechSetting,
} from '../speech-settings';
import {
  VocabularyCompletionView,
  VocabularyStudyView,
} from '../components/VocabularyStudyViews';
import type { VocabularyBook, VocabularyState, VocabularyWord } from '../types';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useFocusEffect: jest.requireActual('react').useEffect,
}));
jest.mock('@/platform/product-clicks.native', () => ({ trackProductClick: jest.fn() }));
jest.mock('../speech', () => ({
  speakVocabulary: jest.fn(async () => true),
  speakVocabularyWithFeedback: jest.fn(async () => true),
  stopVocabularySpeech: jest.fn(async () => undefined),
}));

const mockPush = jest.fn();
const mockLogin = jest.fn();
const mockOpenMember = jest.fn();
let mockRadioState = {
  playing: false,
  waitingForNext: false,
  currentTrack: { id: 't1', title: 'OPI 模拟对讲 · 第 1 题' } as { id: string; title: string } | undefined,
  position: 0,
  toggle: jest.fn(async () => undefined),
};
const mockRadioListeners = new Set<() => void>();
const mockStatsForBook = jest.fn();

jest.mock('@/components/navigation/useAppRouter', () => ({
  useAppRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
}));
jest.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ canAccessApp: true, account: { accountId: 'acct-1' } }),
}));
jest.mock('@/features/auth/use-login-entry', () => ({
  useLoginEntry: () => mockLogin,
}));
jest.mock('@/features/auth/use-member-action', () => ({
  useMemberAction: () => mockOpenMember,
}));
jest.mock('@/features/account/profile-store.native', () => ({
  useProfile: () => ({ avatarUri: null, displayName: '机长' }),
}));
jest.mock('@/features/account/ProfileAvatar', () => ({
  ProfileAvatar: () => null,
}));
jest.mock('@/platform/product-clicks.native', () => ({
  trackProductClick: jest.fn(),
}));
jest.mock('@/features/radio-player/RadioPlayerProvider', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    useRadioPlayer: () => {
      const [, setTick] = React.useState(0);
      React.useEffect(() => {
        const listener = () => setTick((value) => value + 1);
        mockRadioListeners.add(listener);
        return () => {
          mockRadioListeners.delete(listener);
        };
      }, []);
      return { ...mockRadioState };
    },
  };
});

const mockToolsBooks: VocabularyBook[] = [
  {
    id: 'preview',
    level: 1,
    name: 'ICAO考前预习',
    description: '基础词书',
    words: [
      { id: 'p-1', bookId: 'preview', level: 1, word: 'altitude', meaning: '高度', example: '', exampleTranslation: '', source: { name: 't', rowIndex: 1, sourceNo: 1 } },
      { id: 'p-2', bookId: 'preview', level: 1, word: 'runway', meaning: '跑道', example: '', exampleTranslation: '', source: { name: 't', rowIndex: 2, sourceNo: 2 } },
    ],
  },
  {
    id: 'icao4',
    level: 2,
    name: 'ICAO 4 必会',
    description: '核心词书',
    words: [
      { id: 'c-1', bookId: 'icao4', level: 2, word: 'food poisoning', meaning: '食物中毒', example: '', exampleTranslation: '', source: { name: 't', rowIndex: 1, sourceNo: 1 } },
    ],
  },
  {
    id: 'icao5',
    level: 3,
    name: 'ICAO 5 冲刺',
    description: '进阶词书',
    words: [
      { id: 'a-1', bookId: 'icao5', level: 3, word: 'diversion', meaning: '备降', example: '', exampleTranslation: '', source: { name: 't', rowIndex: 1, sourceNo: 1 } },
    ],
  },
];
const mockCatalogResult = {
  dataset: {
    schemaVersion: 1,
    version: 1,
    source: { name: 'test', generatedAt: '2026-12-27T00:00:00.000Z', sourceRows: 4, validRows: 4, ignoredRows: 0, invalidRows: 0 },
    books: mockToolsBooks,
  },
  source: 'remote',
};
const mockVocabState: VocabularyState = {
  schemaVersion: 1,
  words: {
    'p-1': { status: 'known', favorite: false, updatedAt: '2026-12-27T00:00:00.000Z' },
  },
  updatedAt: '2026-12-27T00:00:00.000Z',
};

jest.mock('@/features/vocabulary/use-vocabulary-catalog', () => ({
  useVocabularyCatalog: () => ({ loadResult: mockCatalogResult, loadError: undefined, retry: jest.fn() }),
}));
jest.mock('@/features/vocabulary/progress-store.native', () => {
  const actual = jest.requireActual('@/features/vocabulary/progress-store.native');
  return {
    ...actual,
    statsForBook: (book: VocabularyBook, state: VocabularyState) => {
      mockStatsForBook(book.id);
      return actual.statsForBook(book, state);
    },
    useVocabularyState: () => ({ ready: true, state: mockVocabState }),
  };
});

// eslint-disable-next-line import/first
import { ToolsHomeScreen } from '@/features/content/ToolsHomeScreen';

const sourcedWord: VocabularyWord = {
  id: 'icao4-fp',
  bookId: 'icao4',
  level: 2,
  word: 'food poisoning',
  pronunciationText: 'food poisoning',
  meaning: '食物中毒',
  example: 'Legacy ignored example.',
  exampleTranslation: '旧例句。',
  source: { name: 'test', rowIndex: 1, sourceNo: 1 },
  frequency: {
    scope: 'question-bank-audio-text',
    occurrences: 13,
    cardCount: 10,
    byBank: { opi: 13 },
    corpusVersion: 26,
    corpusChecksum: 'a'.repeat(64),
  },
  learningContent: {
    schemaVersion: 1,
    examples: [
      {
        text: 'We suspect food poisoning on board.',
        translation: '我们怀疑机上发生食物中毒。',
        source: {
          kind: 'question-bank',
          bankId: 'radiotelephony',
          field: 'audioText',
          topicId: 'medical',
          cardId: 'c1',
          label: '陆空通话',
        },
      },
    ],
    collocations: [],
    derivatives: [],
    roots: [],
    coverage: {
      example: 'question-bank',
      collocations: 'unverified',
      derivatives: 'unverified',
      roots: 'unverified',
    },
  },
};

const emptyState: VocabularyState = {
  schemaVersion: 1,
  words: {},
  updatedAt: new Date(0).toISOString(),
};

function withSafeArea(node: React.ReactNode, width = 390) {
  return (
    <SafeAreaProvider
      initialMetrics={{
        frame: { height: 844, width, x: 0, y: 0 },
        insets: { bottom: 34, left: 0, right: 0, top: 47 },
      }}
    >
      {node}
    </SafeAreaProvider>
  );
}

describe('VocabularyStudyView speech settings & 3-stage playback', () => {
  beforeEach(async () => {
    resetVocabularySpeechSettingsForTests();
    await Storage.clear();
    jest.mocked(speakVocabulary).mockClear();
    jest.mocked(speakVocabularyWithFeedback).mockClear();
    jest.mocked(stopVocabularySpeech).mockClear();
  });

  it('stops speech on opening settings, grays out checked sub-switches (#C7C7CC) while keeping thumb right, and preserves study card state without auto-replaying', async () => {
    const onWrong = jest.fn();
    const screen = await render(
      withSafeArea(
        <VocabularyStudyView
          bookName="ICAO 4 必会"
          index={0}
          onChoose={jest.fn()}
          onExit={jest.fn()}
          onNext={jest.fn()}
          onToggleFavorite={jest.fn()}
          onWrong={onWrong}
          revealed
          savedStatus="wrong"
          state={emptyState}
          words={[sourcedWord]}
        />,
      ),
    );

    await waitFor(() => expect(speakVocabulary).toHaveBeenCalledWith('food poisoning'));
    jest.mocked(speakVocabulary).mockClear();
    jest.mocked(stopVocabularySpeech).mockClear();

    // Open speech settings from top-right button next to star.
    await fireEvent.press(screen.getByTestId('vocabulary-speech-settings-button'));
    expect(stopVocabularySpeech).toHaveBeenCalledTimes(1);

    // Header has title + ONLY 完成 (no Save/Reset/close X button).
    expect(screen.getByText('背词设置')).toBeTruthy();
    expect(screen.getByLabelText('完成')).toBeTruthy();
    expect(screen.queryByText('保存')).toBeNull();
    expect(screen.queryByText('重置')).toBeNull();
    expect(screen.getByText('三本词书共用。关闭后仍可手动播放。')).toBeTruthy();

    // Turn off repeat, then turn off master auto.
    await fireEvent.press(screen.getByTestId('vocabulary-speech-switch-repeat'));
    await fireEvent.press(screen.getByTestId('vocabulary-speech-switch-auto'));

    // Top bar now displays muted dot and muted accessibility label.
    expect(screen.getByTestId('vocabulary-speech-muted-dot', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByLabelText('背词设置（自动朗读已关闭）')).toBeTruthy();

    // Checked sub-switch (enter) turns neutral gray #C7C7CC (never green) and retains right thumb position.
    const enterSwitch = screen.getByTestId('vocabulary-speech-switch-enter');
    const enterThumb = screen.getByTestId('vocabulary-speech-thumb-enter');
    expect(enterSwitch.props.accessibilityState).toEqual({ checked: true, disabled: true });
    expect(StyleSheet.flatten(enterSwitch.props.style)).toMatchObject({ backgroundColor: '#C7C7CC' });
    expect(StyleSheet.flatten(enterThumb.props.style)).toMatchObject({ transform: [{ translateX: 20 }] });

    // Unchecked sub-switch (repeat) stays #E5E5EA with thumb at left.
    const repeatSwitch = screen.getByTestId('vocabulary-speech-switch-repeat');
    const repeatThumb = screen.getByTestId('vocabulary-speech-thumb-repeat');
    expect(repeatSwitch.props.accessibilityState).toEqual({ checked: false, disabled: true });
    expect(StyleSheet.flatten(repeatSwitch.props.style)).toMatchObject({ backgroundColor: '#E5E5EA' });
    expect(StyleSheet.flatten(repeatThumb.props.style)).toMatchObject({ transform: [{ translateX: 0 }] });

    // Close via 完成: card still shows current word, highlighted example, revealed meaning, and 已标记记错 without auto-replaying!
    await fireEvent.press(screen.getByLabelText('完成'));
    expect(screen.getByRole('header', { name: 'food poisoning' })).toBeTruthy();
    expect(screen.getByTestId('vocabulary-example-highlight')).toHaveTextContent('food poisoning');
    expect(screen.getByText('食物中毒')).toBeTruthy();
    expect(screen.getByText('已标记记错')).toBeTruthy();
    expect(speakVocabulary).not.toHaveBeenCalled();

    // Manual word & example playback STILL work while auto is OFF!
    await fireEvent.press(screen.getByLabelText('播放food poisoning发音'));
    expect(speakVocabularyWithFeedback).toHaveBeenCalledWith('food poisoning', undefined, expect.any(Function));
    await fireEvent.press(screen.getByLabelText('播放原文例句'));
    expect(speakVocabularyWithFeedback).toHaveBeenCalledWith('We suspect food poisoning on board.');

    // Unmounting stops active speech cleanly.
    jest.mocked(stopVocabularySpeech).mockClear();
    await screen.unmount();
    expect(stopVocabularySpeech).toHaveBeenCalled();
  });

  it('plays only the example on reveal when repeat is OFF and example is ON, and stays silent on enter when muted', async () => {
    await setVocabularySpeechSetting('enter', false);
    await setVocabularySpeechSetting('repeat', false);

    const onChoose = jest.fn();
    const screen = await render(
      withSafeArea(
        <VocabularyStudyView
          bookName="ICAO 4 必会"
          index={0}
          onChoose={onChoose}
          onExit={jest.fn()}
          onNext={jest.fn()}
          onToggleFavorite={jest.fn()}
          onWrong={jest.fn()}
          revealed={false}
          state={emptyState}
          words={[sourcedWord]}
        />,
      ),
    );

    // Stage 1 enter is disabled -> no auto speech on enter.
    expect(speakVocabulary).not.toHaveBeenCalled();

    // Stage 2/3 reveal with repeat=false, example=true -> plays example only.
    await fireEvent.press(screen.getByText('认识'));
    expect(onChoose).toHaveBeenCalledWith('known');
    expect(speakVocabulary).toHaveBeenCalledTimes(1);
    expect(speakVocabulary).toHaveBeenCalledWith('We suspect food poisoning on board.');
  });

  it('does not replay audio when marking wrong after reveal', async () => {
    const onWrong = jest.fn();
    const screen = await render(
      withSafeArea(
        <VocabularyStudyView
          bookName="ICAO 4 必会"
          index={0}
          onChoose={jest.fn()}
          onExit={jest.fn()}
          onNext={jest.fn()}
          onToggleFavorite={jest.fn()}
          onWrong={onWrong}
          revealed
          savedStatus="known"
          state={emptyState}
          words={[sourcedWord]}
        />,
      ),
    );
    await waitFor(() => expect(speakVocabulary).toHaveBeenCalledTimes(1));
    jest.mocked(speakVocabulary).mockClear();

    await fireEvent.press(screen.getByLabelText('记错了'));
    expect(onWrong).toHaveBeenCalledTimes(1);
    expect(speakVocabulary).not.toHaveBeenCalled();
  });

  it('hides settings entry when no active word exists and on completion view', async () => {
    const emptyStudy = await render(
      withSafeArea(
        <VocabularyStudyView
          index={0}
          onChoose={jest.fn()}
          onExit={jest.fn()}
          onNext={jest.fn()}
          onToggleFavorite={jest.fn()}
          onWrong={jest.fn()}
          revealed={false}
          state={emptyState}
          words={[]}
        />,
      ),
    );
    expect(emptyStudy.queryByTestId('vocabulary-speech-settings-button')).toBeNull();

    const completed = await render(
      withSafeArea(
        <VocabularyCompletionView
          onBack={jest.fn()}
          onRestart={jest.fn()}
          onReview={jest.fn()}
          onViewWords={jest.fn()}
          summary={{ known: 1, vague: 0, forgot: 0, wrong: 0 }}
          total={1}
        />,
      ),
    );
    expect(completed.queryByTestId('vocabulary-speech-settings-button')).toBeNull();
    expect(completed.queryByLabelText(/背词设置/)).toBeNull();
  });
});

describe('ToolsHomeScreen production layout & Radio isolation', () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockLogin.mockClear();
    mockOpenMember.mockClear();
    mockStatsForBook.mockClear();
    mockRadioState = {
      playing: false,
      waitingForNext: false,
      currentTrack: { id: 't1', title: 'OPI 模拟对讲 · 第 1 题' },
      position: 0,
      toggle: jest.fn(async () => undefined),
    };
  });

  it('renders Tools title, 3 tool cards, 单词学习 + 词汇测评, 3 wordbooks, zero 实用功能 title, and zero 背词设置 button', async () => {
    const screen = await render(withSafeArea(<ToolsHomeScreen />));

    expect(screen.getByText('工具')).toBeTruthy();
    expect(screen.queryByText('实用功能')).toBeNull();
    expect(screen.queryByLabelText(/背词设置/)).toBeNull();
    expect(screen.queryByTestId('vocabulary-speech-settings-button')).toBeNull();

    expect(screen.getByText('AI 口语对练')).toBeTruthy();
    expect(screen.getByText('模拟练习')).toBeTruthy();
    expect(screen.getByText('随身听')).toBeTruthy();
    expect(screen.getByText('OPI 模拟对讲 · 第 1 题')).toBeTruthy();

    expect(screen.getByText('单词学习')).toBeTruthy();
    expect(screen.getByText('词汇测评')).toBeTruthy();
    expect(screen.getByText('ICAO考前预习')).toBeTruthy();
    expect(screen.getByText('ICAO 4 必会')).toBeTruthy();
    expect(screen.getByText('ICAO 5 冲刺')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('词汇测评'));
    expect(mockPush).toHaveBeenCalledWith('/content/vocab?action=test');

    await fireEvent.press(screen.getByLabelText('直接继续学习ICAO 4 必会'));
    expect(mockPush).toHaveBeenCalledWith('/content/vocab?bookId=icao4&action=continue');

    await fireEvent.press(screen.getByLabelText('ICAO 5 冲刺'));
    expect(mockPush).toHaveBeenCalledWith('/content/vocab?bookId=icao5');

    await fireEvent.press(screen.getByLabelText('播放随身听'));
    expect(mockRadioState.toggle).toHaveBeenCalledTimes(1);
  });

  it('isolates Radio playback progress ticks so book stats are never recomputed while audio ticks', async () => {
    await render(withSafeArea(<ToolsHomeScreen />));

    // Initial render computes stats once for each of the 3 books.
    expect(mockStatsForBook).toHaveBeenCalledTimes(3);
    mockStatsForBook.mockClear();

    // Simulate 5 playback progress ticks (every 250ms) while playing.
    for (let second = 1; second <= 5; second += 1) {
      await act(async () => {
        mockRadioState = { ...mockRadioState, playing: true, position: second };
        mockRadioListeners.forEach((listener) => listener());
      });
    }

    // Zero vocabulary stats recomputations occurred during Radio playback ticks!
    expect(mockStatsForBook).not.toHaveBeenCalled();
  });
});
