import { notifyLearningProgress } from '@/features/sync/learning-progress-events';
import { loadCatalogProgress } from '../lib/catalog-progress';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';

import type { QuestionBankDataset } from '../types';
import { QuestionBankCatalog } from '../components/QuestionBankCatalog.native';

jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ account: { accountId: 'catalog-test' } }) }));
const mockPush = jest.fn();
jest.mock('@/components/visual/Artwork', () => {
  const { View } = jest.requireActual('react-native');
  return { Artwork: ({id}: {id: string}) => <View testID={'illustration-' + id} /> };
});
jest.mock('@/features/auth/use-login-entry', () => ({ useLoginEntry: () => mockPush }));
jest.mock('../export/SentenceExportScreen',()=>({SentenceExportScreen:({onBack}:{onBack:()=>void})=>{const {Button}=jest.requireActual('react-native');return <Button title="关闭测试导出" onPress={onBack}/>;}}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: mockPush, replace: jest.fn() }),
  useFocusEffect: (callback: () => void) => jest.requireActual('react').useEffect(callback, [callback]),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));
jest.mock('../lib/catalog-progress', () => ({
  loadCatalogProgress: jest.fn(async () => ({})),
}));

const dataset: QuestionBankDataset = {
  id: 'opi',
  title: 'OPI',
  nameEn: 'OPI',
  description: 'description',
  summary: 'summary',
  enabled: true,
  statusLabel: 'ready',
  icon: 'mic',
  declaredTopicCount: 1,
  declaredCardCount: 8,
  categoryUnit: '分类',
  topicUnit: '话题',
  cardUnit: '题',
  study: {
    interaction: 'speaking',
    tools: { recorder: true, choices: false, notes: true, dictionary: true, highlights: true, tags: true },
    copy: { transcriptLabel: '题目', referenceLabel: '参考' },
    audioTitlePattern: 'card-title',
    consoleTabs: ['mine', 'reference', 'notes'],
  },
  access: {
    policyVersion: 'content-access-v2',
    environment: null,
    membershipActive: false,
    membershipExpiresAt: null,
  },
  categories: [{
    id: 'opi-category-01',
    name: '会员话题',
    declaredTopicCount: 1,
    declaredCardCount: 8,
    topics: [{
      id: 'opi-topic-0004',
      name: '应急设备',
      declaredCardCount: 8,
      cards: [],
      access: { level: 'member', availableCardCount: 0, declaredCardCount: 8 },
    }],
  }],
};

describe('<QuestionBankCatalog /> Native content access', () => {
  beforeEach(() => mockPush.mockClear());

  it('shows locked catalog metadata and routes a free user to membership', async () => {
    const screen = await render(<QuestionBankCatalog dataset={dataset} />);

    expect(screen.getByText('会员')).toBeTruthy();
    // Lock status must not replace the category's content meaning.
    expect(within(screen.getByTestId('catalog-icon-opi-category-01')).getByTestId('illustration-opi-weather')).toBeTruthy();
    await fireEvent.press(screen.getByText('会员话题'));
    expect(mockPush).toHaveBeenCalledWith('/account/membership?next=%2Fquestion-bank%2Fopi%2Fstudy%2Fopi-category-01%2Fopi-topic-0004', '登录后查看会员题库');
  });
});

it('keeps semantic covers with stable category IDs after filtering, reordering and renaming', async () => {
  const weather = { ...dataset.categories[0], name: '气象' };
  const systems = { ...weather, id: 'opi-category-06', name: '飞机系统' };
  const screen = await render(<QuestionBankCatalog dataset={{ ...dataset, categories: [weather, systems] }} />);
  await screen.rerender(<QuestionBankCatalog dataset={{ ...dataset, categories: [{ ...systems, name: 'Aircraft systems' }, { ...weather, name: 'Weather' }] }} />);
  expect(within(screen.getByTestId(`catalog-icon-${systems.id}`)).getByTestId('illustration-opi-systems')).toBeTruthy();
  expect(within(screen.getByTestId(`catalog-icon-${weather.id}`)).getByTestId('illustration-opi-weather')).toBeTruthy();
});

it('retains specialty and airline art when opening topic pages and returning', async () => {
  const bank: QuestionBankDataset = { ...dataset, id: 'radiotelephony', icon: 'radioTower', categories: [
    { ...dataset.categories[0], id: 'atc-scoring-points', name: '专项训练', declaredTopicCount: 2, topics: [
      { ...dataset.categories[0].topics[0], id: 'special-a', name: '放行许可', practiceKind: 'scoring-points' },
      { ...dataset.categories[0].topics[0], id: 'special-b', name: '初始联系', practiceKind: 'scoring-points' },
    ] },
    { ...dataset.categories[0], id: 'airline', name: 'CCA', declaredTopicCount: 2, topics: [
      { ...dataset.categories[0].topics[0], id: 'airline-a', name: '场景 1' }, { ...dataset.categories[0].topics[0], id: 'airline-b', name: '场景 2' },
    ] },
  ] };
  const screen = await render(<QuestionBankCatalog dataset={bank} />);
  for (const category of bank.categories) {
    const artId = category.id === 'airline' ? 'atc-cca' : 'atc-special';
    const icon = () => within(screen.getByTestId('catalog-icon-' + category.id)).getByTestId('illustration-' + artId);
    expect(icon()).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: category.name + '，展开' }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/question-bank/[bankId]', params: { bankId: bank.id, categoryId: category.id } });
    await screen.rerender(<QuestionBankCatalog dataset={bank} initialCategoryId={category.id} />);
    expect(screen.getByText('全部题组')).toBeTruthy();
    expect(screen.getByText(category.topics[1].name)).toBeTruthy();
    await screen.rerender(<QuestionBankCatalog key={category.id} dataset={bank} />);
    expect(icon()).toBeTruthy();
  }
});

it('pauses automatic export teaching when returning to the catalog without a route change',async()=>{
 const {GuideBindingContext}=jest.requireActual('@/features/usage-guide/GuideBindings') as typeof import('@/features/usage-guide/GuideBindings');
 const pause=jest.fn();
 const guide={current:'export',event:jest.fn(),availability:jest.fn(),register:jest.fn(),modal:jest.fn(),surface:()=>null,offer:jest.fn(),exit:jest.fn(),start:jest.fn(async()=>undefined),suspend:jest.fn(),pause,checkpoint:jest.fn()};
 const screen=await render(<GuideBindingContext.Provider value={guide}><QuestionBankCatalog dataset={{...dataset,id:'sentences900'}}/></GuideBindingContext.Provider>);
 await fireEvent.press(screen.getByLabelText('导出900句 PDF'));
 await fireEvent.press(screen.getByText('关闭测试导出'));expect(pause).toHaveBeenCalledTimes(1);
 expect(screen.getByLabelText('导出900句 PDF')).toBeTruthy();
});

it('switches sentence browsing from the icon menu while retaining the export action', async () => {
  const screen = await render(<QuestionBankCatalog dataset={{ ...dataset, id: 'sentences900' }} />);
  expect(screen.queryByText('按场景')).toBeNull();
  expect(screen.queryByLabelText('导出900句 PDF')).toBeNull();
  await fireEvent.press(screen.getByLabelText('900句浏览方式'));
  expect(screen.getByLabelText('导出900句 PDF')).toBeTruthy();
  await fireEvent.press(screen.getByText('按场景'));
  expect(screen.getByText('基本通话术语')).toBeTruthy();
  expect(screen.getByText('其它情况通话术语')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('900句浏览方式'));
  expect(screen.getByRole('radio', { name: '按场景' }).props.accessibilityState.checked).toBe(true);
  await fireEvent.press(screen.getByText('按等级'));
  expect(screen.queryByText('基本通话术语')).toBeNull();
  expect(screen.getByText('会员话题')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('900句浏览方式'));
  await fireEvent.press(screen.getByLabelText('导出900句 PDF'));
  expect(screen.getByText('关闭测试导出')).toBeTruthy();
});

it('reloads a focused catalog after a durable remote progress change', async () => {
  const screen = await render(<QuestionBankCatalog dataset={dataset} />);
  const load = jest.mocked(loadCatalogProgress);
  await waitFor(() => expect(load).toHaveBeenCalled());
  const count = load.mock.calls.length;
  await act(async () => { notifyLearningProgress(); await new Promise(resolve => setTimeout(resolve, 80)); });
  await waitFor(() => expect(load.mock.calls.length).toBeGreaterThan(count));
  await screen.unmount();
});

it('repeatedly switches scene and level presentation without reloading learning progress', async () => {
  const screen = await render(<QuestionBankCatalog dataset={{ ...dataset, id: 'sentences900' }} />);
  await waitFor(() => expect(loadCatalogProgress).toHaveBeenCalled());
  const reads = jest.mocked(loadCatalogProgress).mock.calls.length;
  for (let index = 0; index < 6; index += 1) {
    await fireEvent.press(screen.getByLabelText('900句浏览方式'));
    await fireEvent.press(screen.getByText('按场景'));
    await waitFor(() => expect(screen.getByText('基本通话术语')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('900句浏览方式'));
    await fireEvent.press(screen.getByText('按等级'));
    await waitFor(() => expect(screen.queryByText('基本通话术语')).toBeNull());
  }
  expect(jest.mocked(loadCatalogProgress).mock.calls.length).toBe(reads);
});

it('opens the selected OPI topic from its AI action without changing ordinary topic navigation', async () => {
  mockPush.mockClear();
  const unlocked = { ...dataset, access: { ...dataset.access!, membershipActive: true } };
  const screen = await render(<QuestionBankCatalog dataset={unlocked} />);
  await fireEvent.press(screen.getByLabelText('与应急设备进行 AI 对练'));
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/question-bank/[bankId]/study/[categoryId]/[topicId]', params: { bankId: 'opi', categoryId: 'opi-category-01', topicId: 'opi-topic-0004', voice: 'opi' } });
  await screen.unmount();
  const ordinary = await render(<QuestionBankCatalog dataset={unlocked} />);
  await fireEvent.press(ordinary.getByText('会员话题'));
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/question-bank/[bankId]/study/[categoryId]/[topicId]', params: { bankId: 'opi', categoryId: 'opi-category-01', topicId: 'opi-topic-0004' } });
});

it('AI actions select the exact expanded OPI topic and retain membership checks', async () => {
  mockPush.mockClear();
  const category = { ...dataset.categories[0], declaredTopicCount: 2, topics: [dataset.categories[0].topics[0], { ...dataset.categories[0].topics[0], id: 'second-topic', name: '低能见度' }] };
  const screen = await render(<QuestionBankCatalog dataset={{ ...dataset, categories: [category] }} />);
  await fireEvent.press(screen.getByLabelText('会员话题，展开'));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/question-bank/[bankId]', params: { bankId: dataset.id, categoryId: category.id } });
  await screen.rerender(<QuestionBankCatalog dataset={{ ...dataset, categories: [category] }} initialCategoryId={category.id} />);
  await fireEvent.press(screen.getByLabelText('与低能见度进行 AI 对练'));
  expect(mockPush).toHaveBeenLastCalledWith('/account/membership?next=%2Fquestion-bank%2Fopi%2Fstudy%2Fopi-category-01%2Fsecond-topic%3Fvoice%3Dopi', '登录后查看会员题库');
});

it('does not add an OPI AI entry to other question banks', async () => {
  const screen = await render(<QuestionBankCatalog dataset={{ ...dataset, id: 'radiotelephony' }} />);
  expect(screen.queryByText('AI 对练')).toBeNull();
});

it('searches actual prompts within the selected drill-down and opens the matching card', async () => {
  const target = { ...dataset.categories[0].topics[0], cards: [{id:'matching', taskTitle:'指定题卡', audioText:'clear ice'}] };
  const category = { ...dataset.categories[0], topics:[target] };
  const other = { ...category, id:'other',topics:[{ ...target, id:'other-topic', cards:[{id:'other-card',taskTitle:'非本组题卡',audioText:'clear ice'}] }] };
  const bank = { ...dataset, access:{...dataset.access!, membershipActive:true}, categories:[category,other] };
  const screen = await render(<QuestionBankCatalog dataset={bank} initialCategoryId={category.id} />);
  const input = screen.getByPlaceholderText('在「会员话题」中查找');
  await fireEvent(input,'focus');
  await fireEvent.changeText(input,'CLEAR');
  expect(screen.queryByText('非本组题卡')).toBeNull();
  await fireEvent.press(await screen.findByText('指定题卡'));
  expect(mockPush).toHaveBeenLastCalledWith({pathname:'/question-bank/[bankId]/study/[categoryId]/[topicId]',
    params:{bankId:'opi',categoryId:category.id,topicId:target.id,cardId:'matching'}});
});

it('passes a missing local search to the global search page',async()=>{
  const screen = await render(<QuestionBankCatalog dataset={dataset} />);
  const input = screen.getByPlaceholderText('在「OPI」中查找');
  await fireEvent.changeText(input,'icing');
  await fireEvent.press(await screen.findByText('在全站搜索“icing”'));
  expect(mockPush).toHaveBeenLastCalledWith({pathname:'/search',params:{from:'bank',q:'icing'}});
});
