jest.mock('expo-network', () => ({ getNetworkStateAsync: async () => ({ isConnected: true }), addNetworkStateListener: () => ({ remove() {} }) }));
/* eslint-disable import/first */
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { StyleSheet, type View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { VocabularyBook, VocabularyDataset } from '../types';

let mockLocalBack: (() => void) | undefined;
jest.mock('@react-navigation/native', () => ({ ...jest.requireActual('@react-navigation/native'), usePreventRemove: (enabled: boolean, back: () => void) => { mockLocalBack = enabled ? back : undefined; } }));

jest.mock('lucide-react-native', () => {
  const { View } = jest.requireActual('react-native');
  const Icon = (props: object) => <View {...props} />;
  return new Proxy({}, { get: () => Icon });
});

let mockParams: Record<string,string> = {};
const mockBack = jest.fn();
beforeEach(()=> {mockParams = {}; mockBack.mockClear();});
jest.mock('@/features/sync/learning-sync.native',()=>({captureLearningWriteContext:()=>({}),assertLearningWriteContext:jest.fn()}));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ back: mockBack, replace: jest.fn(), canGoBack: () => true }),
}));

jest.mock('../speech', () => ({ speakVocabulary: jest.fn(async () => true), speakVocabularyWithFeedback: jest.fn(async () => true), stopVocabularySpeech: jest.fn(async () => undefined) }));
jest.mock('@/features/auth/use-login-entry', () => ({ useLoginEntry: () => jest.fn() }));

function createBook(id: VocabularyBook['id'], name: string, count: number): VocabularyBook {
  const level = id === 'preview' ? 1 : id === 'icao4' ? 2 : 3;
  return {
    id,
    level,
    name,
    description: `${name}描述`,
    words: Array.from({ length: count }, (_, index) => ({
      id: `${id}-${index}`,
      bookId: id,
      level,
      word: `word ${index}`,
      meaning: `meaning ${index}`,
      example: `Example ${index}.`,
      exampleTranslation: `例句 ${index}`,
      source: { name: 'test', rowIndex: index, sourceNo: index },
    })),
  };
}

const mockSetStatus = jest.fn(async (_id: string, _status: string): Promise<void> => undefined);

const mockBooks = [
  createBook('preview', 'ICAO考前预习', 360),
  createBook('icao4', 'ICAO 4 必会', 372),
  createBook('icao5', 'ICAO 5 冲刺', 106),
];
const mockDataset: VocabularyDataset = {
  schemaVersion: 1,
  version: 1,
  source: { name: 'test', generatedAt: '2026-07-13T00:00:00.000Z', sourceRows: 838, validRows: 838, ignoredRows: 0, invalidRows: 0 },
  books: mockBooks,
};

jest.mock('../repository', () => ({
  loadVocabulary: jest.fn(async () => ({ dataset: mockDataset, source: 'remote' })),
}));

jest.mock('../progress-store.native', () => ({
  statsForBook: jest.requireActual('../progress-store.native').statsForBook,
  progressFor: (wordId: string, state: { words: Record<string, { status: string; favorite: boolean; updatedAt: string }> }) => state.words[wordId] ?? { status: 'new', favorite: false, updatedAt: new Date(0).toISOString() },
  useVocabularyProgress: () => ({
    ready: true,
    state: { schemaVersion: 1, words: {}, updatedAt: new Date(0).toISOString() },
    statsByBook: Object.fromEntries(mockBooks.map((book) => [book.id, { total: book.words.length, learned: 0, known: 0, vague: 0, forgot: 0, wrong: 0, favorite: 0 }])),
    saveStudySession: jest.fn(async () => undefined),
    setStatus: mockSetStatus,
    toggleFavorite: jest.fn(async () => undefined),
    resetBook: jest.fn(async () => undefined),
    saveTestResult: jest.fn(async () => undefined),
  }),
}));

import { VocabularyScreen } from '../VocabularyScreen';
import { VocabularyTestResultView, VocabularyTestRunner } from '../components/VocabularyTestViews';
import { VocabularyOrderSelector } from '../components/VocabularyOrderSelector';
import { buildVocabularyTestResult } from '../test-engine';

function withSafeArea(node: React.ReactNode) {
  return <SafeAreaProvider initialMetrics={{ frame: { height: 812, width: 375, x: 0, y: 0 }, insets: { bottom: 34, left: 0, right: 0, top: 47 } }}>{node}</SafeAreaProvider>;
}

describe('VocabularyScreen', () => {
  it('keeps a single working back action while loading and on a failed catalog request', async () => {
    const repository = jest.requireMock('../repository') as { loadVocabulary: jest.Mock };
    let fail!: () => void;
    repository.loadVocabulary.mockReturnValueOnce(new Promise((_, reject) => {
      fail = () => reject({ status: 503 });
    }));
    const screen = await render(withSafeArea(<VocabularyScreen />));
    expect(screen.getByText('单词学习')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('返回'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    await act(async () => fail());
    expect(screen.getByText('重试')).toBeTruthy();
    expect(screen.getAllByLabelText('返回')).toHaveLength(1);
    await fireEvent.press(screen.getByText('重试'));
    expect(await screen.findByText('航空词书')).toBeTruthy();
  });

  it('clears an empty filter and dismisses search before leaving the word list', async () => {
    const screen = await render(withSafeArea(<VocabularyScreen />));
    await fireEvent.press(await screen.findByLabelText('查看ICAO考前预习详情'));
    await fireEvent.press(screen.getByLabelText('筛选收藏'));
    expect(screen.getByText('没有符合条件的单词')).toBeTruthy();
    await fireEvent.press(screen.getByText('清除筛选'));
    expect(screen.getByLabelText('筛选收藏').props.accessibilityState.checked).toBe(false);
    const search = screen.getByLabelText('在「ICAO考前预习」中查找');
    await fireEvent(search, 'focus');
    await fireEvent.changeText(search, 'missing');
    await act(async () => mockLocalBack?.());
    expect(screen.queryByLabelText('退出查找')).toBeNull();
    expect(screen.getByText('掌握分布')).toBeTruthy();
    await act(async () => mockLocalBack?.());
    expect(screen.getByText('航空词书')).toBeTruthy();
  });

  it('aligns the order popup with the measured trigger in a full desktop viewport', async () => {
    const rn = jest.requireActual<typeof import('react-native')>('react-native');
    const viewport = jest.spyOn(rn, 'useWindowDimensions').mockReturnValue({ width: 1360, height: 900, scale: 1, fontScale: 1 });
    const close = jest.fn();
    const trigger = { measureInWindow: (callback: (x:number,y:number,w:number,h:number) => void) => callback(1224, 55, 40, 40) } as View;
    try {
      const screen = await render(withSafeArea(<VocabularyOrderSelector anchor={{ current: trigger }}
        value="frequency" onChange={jest.fn()} onClose={close} onReset={jest.fn()} />));
      expect(StyleSheet.flatten(screen.getByTestId('vocabulary-order-menu').props.style)).toMatchObject({ right: 96, top: 101 });
      await fireEvent.press(screen.getByLabelText('关闭菜单'));
      expect(close).toHaveBeenCalledTimes(1);
    } finally { viewport.mockRestore(); }
  });

  it('keeps both assessment columns within a narrow phone and wrong-word audio actionable', async () => {
    const result = buildVocabularyTestResult([{ wordId: 'preview-1', word: 'deviation', meaning: '偏离',
      bookId: 'preview', bookName: '考前预习', level: 3, questionNo: 1, mode: 'normal', phase: 'calibration', correct: false }]);
    const screen = await render(withSafeArea(<VocabularyTestResultView result={result} onBack={jest.fn()} onRestart={jest.fn()} />));
    for (const column of ['vocabulary-result-summary', 'vocabulary-result-words']) {
      expect(StyleSheet.flatten(screen.getByTestId(column).props.style)).toMatchObject({ flexShrink: 1, maxWidth: '100%', minWidth: 0 });
    }
    await fireEvent.press(screen.getByLabelText('播放deviation发音'));
    expect(jest.requireMock('../speech').speakVocabularyWithFeedback).toHaveBeenCalledWith('deviation');
  });

  it('renders all three real-size books and opens the 30-question assessment', async () => {
    const screen = await render(withSafeArea(<VocabularyScreen />));
    await waitFor(() => expect(screen.getByText('ICAO考前预习')).toBeTruthy());
    expect(screen.queryByText('从 838 条 ICAO 词汇中选择词书，按自己的节奏学习。')).toBeNull();
    expect(screen.queryByText(/纳入学习数据同步/)).toBeNull();
    expect(screen.getAllByText('单词学习')).toHaveLength(1);
    expect(screen.getByText('ICAO考前预习')).toBeTruthy();
    expect(screen.getByText('360 词')).toBeTruthy();
    expect(screen.getByText('372 词')).toBeTruthy();
    expect(screen.getByText('106 词')).toBeTruthy();
    expect(screen.getByText('提前熟悉民航基础词汇，为 ICAO 学习打好基础。')).toBeTruthy();
    expect(screen.queryByText('请选择至少一本词书')).toBeNull();
    fireEvent.press(screen.getByLabelText('开始30题词汇测评'));
    await waitFor(() => expect(screen.getByText('每题 10 秒')).toBeTruthy());
    expect(screen.getByText('开始 30 题测评')).toBeTruthy();
    fireEvent.press(screen.getByText('开始 30 题测评'));
    await waitFor(() => expect(screen.getByLabelText('返回')).toBeTruthy());
    expect(screen.queryByLabelText('退出测评')).toBeNull();
    fireEvent.press(screen.getByLabelText('返回'));
    await waitFor(() => expect(screen.getByText('开始 30 题测评')).toBeTruthy());
    await act(async () => { mockLocalBack?.(); });
    await waitFor(() => expect(screen.getByText('ICAO考前预习')).toBeTruthy());
    expect(mockLocalBack).toBeUndefined();
  });
});

it('leaves a replay started from the completed word list without cycling between list and result', async () => {
  const words = mockBooks[0].words;
  mockBooks[0].words = words.slice(0, 1);
  let now = 1000;
  const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
  try {
    const screen = await render(withSafeArea(<VocabularyScreen />));
    await fireEvent.press(screen.getByLabelText('直接开始学习ICAO考前预习'));
    await fireEvent.press(screen.getByText('认识'));
    await fireEvent.press(screen.getByText('完成本轮'));
    await fireEvent.press(screen.getByText('查看本轮单词'));
    await fireEvent.press(screen.getByText('学习当前 1 词'));
    await fireEvent.press(screen.getByText('认识'));
    await fireEvent.press(screen.getByText('完成本轮'));
    await act(async () => mockLocalBack?.());
    expect(screen.getByText('ICAO考前预习')).toBeTruthy();
    expect(mockLocalBack).toBeUndefined();
    now += 451;
  } finally { mockBooks[0].words = words; clock.mockRestore(); }
});

it('labels the completion return for the originating word list and returns there', async () => {
  const words = mockBooks[0].words;
  mockBooks[0].words = words.slice(0, 1);
  try {
    const screen = await render(withSafeArea(<VocabularyScreen />));
    await fireEvent.press(screen.getByLabelText('查看ICAO考前预习详情'));
    expect(screen.queryByText('查看单词列表')).toBeNull();
    await fireEvent.press(screen.getByLabelText('筛选未学'));
    await fireEvent.press(screen.getByText('学习这 1 词'));
    await fireEvent.press(screen.getByText('认识'));
    await fireEvent.press(screen.getByText('完成本轮'));
    expect(screen.getByText('返回词书详情')).toBeTruthy();
    expect(screen.queryByText('返回词书')).toBeNull();
    await fireEvent.press(screen.getByText('查看本轮单词'));
    expect(screen.getByText('本轮单词')).toBeTruthy();
    await act(async () => mockLocalBack?.());
    expect(screen.getByText('返回词书详情')).toBeTruthy();
    await fireEvent.press(screen.getByText('返回词书详情'));
    expect(screen.getByText('掌握分布')).toBeTruthy();
    await act(async () => mockLocalBack?.());
    expect(screen.getByText('航空词书')).toBeTruthy();
  } finally { mockBooks[0].words = words; }
});


it('confirms a wrong mark only after saving and clears the feedback on the next word', async () => {
 const words=mockBooks[0].words;mockBooks[0].words=words.slice(0,2);mockSetStatus.mockClear();
 try {
  const screen=await render(withSafeArea(<VocabularyScreen/>));
  await fireEvent.press(screen.getByLabelText('直接开始学习ICAO考前预习'));
  await fireEvent.press(screen.getByText('认识'));
  let complete!:()=>void;mockSetStatus.mockImplementationOnce(()=>new Promise<void>(resolve=>{complete=resolve;}));
  await fireEvent.press(screen.getByLabelText('记错了'));
  expect(screen.queryByText('已标记记错')).toBeNull();expect(screen.getByText('word 0')).toBeTruthy();
  await act(async()=>complete());expect(screen.getByText('已标记记错')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('已标记记错'));expect(mockSetStatus).toHaveBeenCalledTimes(2);
  await fireEvent.press(screen.getByText('下一词'));expect(screen.queryByText('已标记记错')).toBeNull();
  expect(screen.getByText('word 1')).toBeTruthy();await fireEvent.press(screen.getByText('模糊'));
  mockSetStatus.mockRejectedValueOnce(new Error('write failed'));await fireEvent.press(screen.getByLabelText('记错了'));
  expect(screen.queryByText('已标记记错')).toBeNull();expect(screen.getByText('保存尚未完成')).toBeTruthy();
  await fireEvent.press(screen.getByText('重试保存'));expect(screen.getByText('已标记记错')).toBeTruthy();
 } finally {mockBooks[0].words=words;mockSetStatus.mockReset().mockResolvedValue(undefined);}
});

it('uses only the three reorganized books and exposes order before starting without changing the study controls', async () => {
  const catalog = jest.requireActual('../../../../content/vocabulary/three-books/dataset.json') as {books:VocabularyBook[]};
  const original = [...mockBooks];
  mockBooks.splice(0,mockBooks.length,...catalog.books);
  try {
    const screen = await render(withSafeArea(<VocabularyScreen />));
    await waitFor(() => expect(screen.getByText('ICAO 4 必会')).toBeTruthy());
    expect(screen.queryByText('全题库高频核心词')).toBeNull();
    await fireEvent.press(screen.getByLabelText('查看ICAO 4 必会详情'));
    await fireEvent.press(screen.getByLabelText('词书设置'));
    expect(screen.getByLabelText('按字母')).toBeTruthy();
    expect(screen.getByLabelText('乱序')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('按考频'));
    await fireEvent.press(screen.getByText('开始学习'));
    const first = [...catalog.books[1]!.words].sort((a,b)=>(b.frequency?.occurrences??0)-(a.frequency?.occurrences??0))[0]!;
    expect(screen.getByText(first.word)).toBeTruthy();
    expect(screen.getByLabelText(/词频档位 .*\+/)).toBeTruthy();
    expect(screen.getByText('忘记')).toBeTruthy();
    expect(screen.getByText('模糊')).toBeTruthy();
    expect(screen.getByText('认识')).toBeTruthy();
    expect(jest.requireMock('../speech').speakVocabulary).toHaveBeenCalledWith(first.pronunciationText);
    await screen.unmount();
  } finally { mockBooks.splice(0,mockBooks.length,...original); }
});

it('moves the guide from a single book directly to its integrated study button', async () => {
  const { GuideBindingContext } = jest.requireActual('@/features/usage-guide/GuideBindings') as typeof import('@/features/usage-guide/GuideBindings');
  const confirm = jest.fn(), event = jest.fn();
  const binding = {
    current: 'vocab', step: 'vocab-book', target: 'vocab-book', confirm, event,
    availability: jest.fn(), register: jest.fn(), modal: jest.fn(), surface: () => null,
    offer: jest.fn(), exit: jest.fn(), start: jest.fn(async () => undefined),
    suspend: jest.fn(), pause: jest.fn(), checkpoint: jest.fn(),
  };
  const screen = await render(withSafeArea(<GuideBindingContext.Provider value={binding}><VocabularyScreen /></GuideBindingContext.Provider>));
  await waitFor(() => expect(screen.getByText('ICAO考前预习')).toBeTruthy());
  expect(screen.getAllByTestId('guide-anchor-vocab-book')).toHaveLength(1);
  expect(confirm).toHaveBeenLastCalledWith('vocab-book', false);
  await fireEvent.press(screen.getByLabelText('查看ICAO考前预习详情'));
  expect(screen.getByText('掌握分布')).toBeTruthy();
  expect(screen.getAllByTestId('guide-anchor-vocab-start')).toHaveLength(1);
  expect(event).toHaveBeenCalledWith('vocab-book');
  expect(confirm).toHaveBeenLastCalledWith('vocab-book', true);
  await fireEvent.press(screen.getByLabelText('返回'));
  expect(confirm).toHaveBeenLastCalledWith('vocab-book', false);
  expect(screen.queryByLabelText('选择ICAO 4 必会')).toBeNull();
});

it('opens the assessment from Discover without selecting a book',async()=>{
  mockParams={action:'test'};
  const screen=await render(withSafeArea(<VocabularyScreen/>));
  await waitFor(()=>expect(screen.getByText('开始 30 题测评')).toBeTruthy());
});

it('opens an exact word in the requested book from global search without starting a study session',async()=>{
  mockParams={bookId:'icao4',wordId:'icao4-320'};
  const screen=await render(withSafeArea(<VocabularyScreen/>));
  await waitFor(()=>expect(screen.getByLabelText('收起word 320')).toBeTruthy());
  expect(screen.getByText('学习这 1 词')).toBeTruthy();
  expect(screen.getByText('ICAO 4 必会')).toBeTruthy();
  expect(screen.queryByLabelText('展开word 32')).toBeNull();
});

it('starts the requested book from the Discover shortcut',async()=>{
  mockParams={bookId:'icao5',action:'continue'};
  const screen=await render(withSafeArea(<VocabularyScreen/>));
  await waitFor(()=>expect(screen.getByText('已学 0 / 106')).toBeTruthy());
  expect(screen.getByLabelText('返回上一页')).toBeTruthy();
});

it('shows a correction button and keeps the running test stable when the catalog refreshes', async () => {
  const finish = jest.fn(); const exit = jest.fn();
  const books = [createBook('icao4', '当前词书', 35)];
  const screen = await render(withSafeArea(<VocabularyTestRunner books={books} onExit={exit} onFinish={finish} />));
  await fireEvent.press(screen.getByText('认识'));
  expect(screen.getByRole('button', { name: '改为不认识' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '改为不认识' }));
  expect(screen.queryByText('改为不认识')).toBeNull();
  expect(screen.getByText('不认识')).toBeTruthy();
  await screen.rerender(withSafeArea(<VocabularyTestRunner books={[]} onExit={exit} onFinish={finish} />));
  await fireEvent.press(screen.getByText('下一题'));
  expect(screen.getByText('2 / 30')).toBeTruthy();
  expect(finish).not.toHaveBeenCalled();
});
