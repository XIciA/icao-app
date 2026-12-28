import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';
import { SessionRecapList, type SessionRecapViewState } from '../components/SessionRecapList.native';
import { AnnotationText } from '../components/AnnotationText';
import { contentFingerprint } from '../annotations/text';
import { questionBankCardTargetKey } from '../annotations/card-index.native';
import { DEFAULT_ANNOTATION_HIGHLIGHTS as mockHighlightDefinitions, DEFAULT_ANNOTATION_TAGS as mockTagDefinitions, type QuestionAnnotationEntry } from '../annotations/types';
import type { LearningRecord, QuestionBankDataset, QuestionBankStudyItem } from '../types';
import data from '../data/question-bank.json';

let mockEntries: Record<string, QuestionAnnotationEntry> = {};
let mockFavorites: Record<string, boolean> = {};
let mockFavoritesReady = true;
let mockFavoritesError: string | undefined;
const mockRetryFavorites = jest.fn(async () => undefined);
const mockPersistFavorite = jest.fn(async () => undefined);
jest.mock('../annotations/use-question-annotations-with-save.native', () => ({ useQuestionAnnotations: () => ({
  hydrated: true, store: { entries: mockEntries }, tagDefinitions: mockTagDefinitions, highlightDefinitions: mockHighlightDefinitions,
}) }));
jest.mock('@/features/vocabulary/progress-store.native', () => ({ useWordFavorites: () => {
  const { useState } = jest.requireActual('react');
  const [favorites, setFavorites] = useState(mockFavorites);
  return {
    ready: mockFavoritesReady,
    error: mockFavoritesError,
    retry: mockRetryFavorites,
    isFavorite: ({ word }: { word: string }) => !!favorites[word],
    setFavorite: async ({ word }: { word: string }, value: boolean) => {
      await mockPersistFavorite(); setFavorites((current: Record<string, boolean>) => ({ ...current, [word]: value }));
    },
  };
} }));
jest.mock('@/features/sync/learning-sync.native', () => ({ captureLearningWriteContext: () => ({}), assertLearningWriteContext: () => undefined }));
jest.mock('@/features/vocabulary/speech', () => ({ speakVocabulary: jest.fn(), stopVocabularySpeech: jest.fn() }));
jest.mock('../components/LookupPronunciation', () => ({ LookupPronunciation: () => null }));

const dataset = data.find(bank => bank.id === 'sentences900') as QuestionBankDataset;
const category = dataset.categories[0], topic = category.topics[0];
const card = { ...topic.cards[0], id: 'recap-card', taskTitle: 'Sentence647', audioText: 'Request diversion to suitable terrain.', referenceText: 'Use a suitable airport.', choices: ['Hold position.', 'Request diversion.'] };
const item = { id: card.id, dataset, category, topic, card } as QuestionBankStudyItem;
const makeRecord = (items: QuestionBankStudyItem[] = [item]): LearningRecord => ({
  id: 'recap', bankId: dataset.id, bankTitle: dataset.title, categoryTitle: category.name, topicTitle: topic.name,
  completedCount: 1, totalCount: 1, correctCount: 0, reason: 'complete', durationSeconds: 30, createdAt: '2026-11-04',
  sessionRecap: { annotatedCardIds: [card.id], words: [{ word: 'terrain', favorited: false }, { word: 'diversion', favorited: true }] },
  studyReview: { schemaVersion: 1, items, states: {}, answers: {} },
});
const definitions = new Map(mockHighlightDefinitions.map(d => [d.id, d]));
beforeEach(() => {
  mockEntries = {};
  mockFavorites = { terrain: true, diversion: false };
  mockFavoritesReady = true;
  mockFavoritesError = undefined;
  mockRetryFavorites.mockReset().mockResolvedValue(undefined);
  mockPersistFavorite.mockReset().mockResolvedValue(undefined);
});

it('merges a question once with original-text highlights, tags and its note, including marked options', async () => {
  const entry: QuestionAnnotationEntry = { bankId: dataset.id, categoryId: category.id, topicId: topic.id, cardId: card.id, tagIds: ['memory', 'confused'], note: '注意备降表达', updatedAt: '2026-11-04', highlights: [
    { blockId: 'question', wordIndex: 1, colorId: 'green', quote: 'diversion', sentence: card.audioText, contentFingerprint: contentFingerprint(card.audioText) },
    { blockId: 'choice-1', wordIndex: 0, colorId: 'yellow', quote: 'Request', sentence: 'Request diversion.', contentFingerprint: contentFingerprint('Request diversion.') },
  ] };
  mockEntries[questionBankCardTargetKey(entry)] = entry;
  const open = jest.fn();
  const screen = await render(<SessionRecapList kind="annotations" record={makeRecord([item, { ...item, id: 'repeated' }])} onBack={jest.fn()} onOpen={open} />);
  expect(screen.getAllByLabelText('查看标注题目 Sentence647')).toHaveLength(1);
  expect(screen.getByLabelText('已添加2个标签：记忆、不懂')).toBeTruthy();
  expect(screen.getByLabelText('高亮词：diversion')).toBeTruthy();
  expect(screen.getByLabelText('高亮词：Request')).toBeTruthy();
  expect(screen.getByText('选项 B')).toBeTruthy(); expect(screen.getByText('注意备降表达')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('查看标注题目 Sentence647')); expect(open).toHaveBeenCalledWith('repeated');
});

it('never paints old text positions or a highlight from another block onto current text', async () => {
  const text = 'Request diversion.';
  const screen = await render(<AnnotationText sourceText={text} blockId="question" definitions={definitions} highlights={[
    { blockId: 'question', wordIndex: 0, colorId: 'green', contentFingerprint: contentFingerprint('Old question.'), quote: 'Old', sentence: 'Old question.' },
    { blockId: 'reference', wordIndex: 1, colorId: 'yellow', contentFingerprint: contentFingerprint(text), quote: 'diversion.', sentence: text },
  ]} />);
  expect(screen.queryAllByLabelText(/高亮词/)).toHaveLength(0);
  expect(screen.getByText('Request')).toBeTruthy();
});

it('filters by current favorites, toggles in-place, and retains the view state for source return', async () => {
  const remember = jest.fn(), open = jest.fn();
  const initial: SessionRecapViewState = { onlyFavorites: true, scrollY: 85 };
  const screen = await render(<SessionRecapList kind="words" record={makeRecord()} onBack={jest.fn()} onOpen={open} initialViewState={initial} onViewStateChange={remember} />);
  expect(screen.getByText('terrain')).toBeTruthy(); expect(screen.queryByText('diversion')).toBeNull();
  expect(screen.queryByText('全部查词')).toBeNull(); expect(screen.queryByText('查词与收藏')).toBeNull();
  await fireEvent.press(screen.getByLabelText('查看来源 Sentence647')); expect(open).toHaveBeenCalledWith(card.id);
  await fireEvent.press(screen.getByLabelText('取消收藏 terrain'));
  await waitFor(() => expect(screen.getByText('本次查词中还没有已收藏的单词')).toBeTruthy());
  await fireEvent.press(screen.getByText('查看本次查词'));
  expect(screen.getByText('diversion')).toBeTruthy();
  expect(remember).toHaveBeenLastCalledWith(expect.objectContaining({ onlyFavorites: false, scrollY: 85 }));
  await fireEvent.press(screen.getByLabelText('收藏 diversion'));
  await waitFor(() => expect(screen.getByLabelText('取消收藏 diversion')).toBeTruthy());
});

it('keeps a failed favorite write retryable without showing a false saved state', async () => {
  mockPersistFavorite.mockRejectedValueOnce(new Error('storage full'));
  const screen = await render(<SessionRecapList kind="words" record={makeRecord()} onBack={jest.fn()} onOpen={jest.fn()} />);
  await fireEvent.press(screen.getByLabelText('收藏 diversion'));
  await waitFor(() => expect(screen.getByText('保存尚未完成')).toBeTruthy());
  expect(screen.queryByLabelText('取消收藏 diversion')).toBeNull();
  await fireEvent.press(screen.getByText('重试保存'));
  await waitFor(() => expect(screen.getByLabelText('取消收藏 diversion')).toBeTruthy());
});

it('collapses multiple matching sources and includes words found in options', async () => {
  const second = { ...item, id: 'second', card: { ...card, id: 'second', taskTitle: 'Sentence748', audioText: 'Hold position.', referenceText: '', choices: ['diversion terrain'] } } as QuestionBankStudyItem;
  const open = jest.fn();
  const screen = await render(<SessionRecapList kind="words" record={makeRecord([item, second])} onBack={jest.fn()} onOpen={open} />);
  expect(screen.queryByLabelText('查看来源 Sentence748')).toBeNull();
  await fireEvent.press(screen.getAllByText('来源：Sentence647 等 2 题')[0]);
  await fireEvent.press(screen.getByLabelText('查看来源 Sentence748'));
  expect(open).toHaveBeenCalledWith('second');
});

it('shows a true empty lookup guide with no dead filter or button when 0 words were looked up, even in onlyFavorites mode', async () => {
  const onBack = jest.fn();
  const emptyRecord: LearningRecord = {
    ...makeRecord(),
    sessionRecap: { annotatedCardIds: [], words: [] },
  };
  const screen = await render(
    <SessionRecapList
      kind="words"
      record={emptyRecord}
      onBack={onBack}
      onOpen={jest.fn()}
      initialViewState={{ onlyFavorites: true, scrollY: 0 }}
    />,
  );
  expect(screen.getByText('本次没有查词记录')).toBeTruthy();
  expect(screen.getByText(/做题时长按英文单词，或开启工具栏「查词」后轻触单词/)).toBeTruthy();
  expect(screen.queryByText('本次查词中还没有已收藏的单词')).toBeNull();
  expect(screen.queryByText('查看本次查词')).toBeNull();
  expect(screen.queryByLabelText('仅收藏')).toBeNull();
  expect(screen.queryByText('0 词')).toBeNull();
  await fireEvent.press(screen.getByLabelText('返回'));
  expect(onBack).toHaveBeenCalledTimes(1);
});

it('shows platform-accurate click guidance on web when 0 words were looked up', async () => {
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
  try {
    const emptyRecord: LearningRecord = {
      ...makeRecord(),
      sessionRecap: { annotatedCardIds: [], words: [] },
    };
    const screen = await render(
      <SessionRecapList kind="words" record={emptyRecord} onBack={jest.fn()} onOpen={jest.fn()} />,
    );
    expect(screen.getByText('本次没有查词记录')).toBeTruthy();
    expect(screen.getByText(/做题时开启工具栏「查词」后，点击英文单词/)).toBeTruthy();
    expect(screen.queryByText(/长按/)).toBeNull();
  } finally {
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
  }
});

it('keeps the tinted recovery action and filter when session has looked-up words but no favorites', async () => {
  mockFavorites = { terrain: false, diversion: false };
  const remember = jest.fn();
  const screen = await render(
    <SessionRecapList
      kind="words"
      record={makeRecord()}
      onBack={jest.fn()}
      onOpen={jest.fn()}
      initialViewState={{ onlyFavorites: true, scrollY: 0 }}
      onViewStateChange={remember}
    />,
  );
  expect(screen.getByText('本次查词中还没有已收藏的单词')).toBeTruthy();
  expect(screen.getByText(/本次共查过 2 个单词/)).toBeTruthy();
  expect(screen.getByLabelText('仅收藏')).toBeTruthy();
  expect(screen.queryByText('0 词')).toBeNull();

  const cta = screen.getByRole('button', { name: '查看本次查词' });
  const ctaStyle = StyleSheet.flatten(
    typeof cta.props.style === 'function' ? cta.props.style({ pressed: false }) : cta.props.style,
  );
  expect(ctaStyle?.backgroundColor).toBe('rgba(0, 122, 255, 0.11)');

  await fireEvent.press(cta);
  expect(screen.getByText('terrain')).toBeTruthy();
  expect(screen.getByText('diversion')).toBeTruthy();
  expect(screen.getByText('2 词')).toBeTruthy();
  expect(remember).toHaveBeenLastCalledWith(expect.objectContaining({ onlyFavorites: false }));
});

it('shows inline loading and retryable error states for non-empty lookup sessions without blocking empty sessions', async () => {
  mockFavoritesReady = false;
  const loadingScreen = await render(<SessionRecapList kind="words" record={makeRecord()} onBack={jest.fn()} onOpen={jest.fn()} />);
  expect(loadingScreen.getByText('正在读取收藏状态…')).toBeTruthy();
  expect(loadingScreen.queryByLabelText('仅收藏')).toBeNull();
  await loadingScreen.unmount();

  mockFavoritesReady = true;
  mockFavoritesError = 'favorites_read_failed';
  const errorScreen = await render(<SessionRecapList kind="words" record={makeRecord()} onBack={jest.fn()} onOpen={jest.fn()} />);
  expect(errorScreen.getByText('收藏状态暂时无法读取')).toBeTruthy();
  await fireEvent.press(errorScreen.getByRole('button', { name: '重试' }));
  expect(mockRetryFavorites).toHaveBeenCalledTimes(1);
  await errorScreen.unmount();

  const emptyRecord: LearningRecord = { ...makeRecord(), sessionRecap: { annotatedCardIds: [], words: [] } };
  const emptyStillShows = await render(<SessionRecapList kind="words" record={emptyRecord} onBack={jest.fn()} onOpen={jest.fn()} />);
  expect(emptyStillShows.getByText('本次没有查词记录')).toBeTruthy();
  expect(emptyStillShows.queryByText('收藏状态暂时无法读取')).toBeNull();
});

it('leaves other recap categories unchanged when empty', async () => {
  const emptyRecord: LearningRecord = {
    ...makeRecord([]),
    sessionRecap: { annotatedCardIds: [], words: [] },
  };
  const wrongScreen = await render(
    <SessionRecapList kind="wrong" onKindChange={jest.fn()} record={emptyRecord} onBack={jest.fn()} onOpen={jest.fn()} />,
  );
  expect(wrongScreen.getByText('错题列表')).toBeTruthy();
  expect(wrongScreen.getByText('0 题')).toBeTruthy();
  expect(wrongScreen.getByText('本次没有错题')).toBeTruthy();
  await wrongScreen.unmount();

  const annotatedScreen = await render(
    <SessionRecapList kind="annotations" onKindChange={jest.fn()} record={emptyRecord} onBack={jest.fn()} onOpen={jest.fn()} />,
  );
  expect(annotatedScreen.getByText('本次标注')).toBeTruthy();
  expect(annotatedScreen.getByText('0 题')).toBeTruthy();
  expect(annotatedScreen.getByText('本次没有标注题目')).toBeTruthy();
});

it('filters the current session by annotation kind, preserves the source identity and restores the selected kind', async () => {
  const entries = [item, { ...item, card: { ...item.card, id: 'note-card', taskTitle: '笔记题' }, id: 'note-attempt' }];
  const base = { bankId: dataset.id, categoryId: category.id, topicId: topic.id, updatedAt: '2026-11-04' };
  const first = { ...base, cardId: card.id, tagIds: ['memory'], note: '', highlights: [] };
  const second = { ...base, cardId: 'note-card', tagIds: [], note: '航向复习', highlights: [] };
  mockEntries[questionBankCardTargetKey(first)] = first;
  mockEntries[questionBankCardTargetKey(second)] = second;
  const record = makeRecord(entries);
  record.sessionRecap!.annotatedCardIds.push('note-card');
  const open = jest.fn(), remember = jest.fn();
  const view = await render(<SessionRecapList kind="annotations" record={record} onBack={jest.fn()} onOpen={open} onViewStateChange={remember} />);
  await fireEvent.press(view.getByText('高亮'));
  expect(view.getByText('本次没有高亮')).toBeTruthy();
  await fireEvent.press(view.getByText('标签'));
  expect(view.queryByText('笔记题')).toBeNull();
  expect(view.getByText('Sentence647')).toBeTruthy();
  await fireEvent.press(view.getByText('笔记'));
  expect(view.getByText('航向复习')).toBeTruthy();
  expect(view.queryByText('Sentence647')).toBeNull();
  await fireEvent.press(view.getByLabelText('查看标注题目 笔记题'));
  expect(open).toHaveBeenCalledWith('note-attempt');
  await view.unmount();
  const restored = await render(<SessionRecapList kind="annotations" record={record} onBack={jest.fn()} onOpen={open} initialViewState={remember.mock.calls.at(-1)?.[0]} />);
  expect(restored.getByText('航向复习')).toBeTruthy();
  expect(restored.queryByText('Sentence647')).toBeNull();
});
