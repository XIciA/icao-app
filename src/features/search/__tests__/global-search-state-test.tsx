import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { GlobalSearchScreen } from '../GlobalSearchScreen';

const mockVocabulary = jest.fn();
const mockArticles = jest.fn();
const mockLoadBriefs = jest.fn();
const mockRefreshBriefs = jest.fn();
const mockCatalog = jest.fn();
const mockMatchingCatalog = jest.fn();
const mockAuth = jest.fn();
const mockRetryVocabulary = jest.fn();
const mockRetryArticles = jest.fn();
const mockPush = jest.fn();
const mockLookup = jest.fn();
const mockDefinition = jest.fn();
jest.mock('@/features/discovery-next/WordLookup', () => ({ WordLookup: (args: unknown) => mockLookup(args) }));
jest.mock('@/features/question-bank/static-word-lookup/context', () => ({ definitionFor: (term: string) => mockDefinition(term) }));
jest.mock('@/features/question-bank/static-word-lookup/use-word-lookup', () => ({ useWordLookupUpdates: () => 0 }));

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useFocusEffect: (callback: () => void) => jest.requireActual('react').useEffect(callback, [callback]),
}));
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => ({ push: mockPush }) }));
jest.mock('@/components/visual/Artwork', () => ({ Artwork: () => null }));
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => mockAuth() }));
jest.mock('@/features/question-bank/hooks/useStudyCatalog.native', () => ({
  useStudyCatalog: () => mockCatalog(), usePublicStudyCatalog: () => mockCatalog(),
}));
jest.mock('@/features/question-bank/lib/catalog-browser', () => ({
  searchCatalog: () => mockMatchingCatalog(), catalogDestination: () => '/fixture',
}));
jest.mock('@/features/vocabulary/use-vocabulary-catalog', () => ({ useVocabularyCatalog: () => mockVocabulary() }));
jest.mock('@/features/editorial/use-editorial.native', () => ({ useResourceEditorial: () => mockArticles() }));
jest.mock('@/features/content/hotspot/repository.native', () => ({
  loadHotspotBriefs: () => mockLoadBriefs(), refreshHotspotDirectory: () => mockRefreshBriefs(),
}));

const emptyBooks = { dataset: { books: [] } };
const books = { dataset: { books: [{ id: 'icao4', words: [{ id: 'word', word: 'radio', meaning: '无线电' }] }] } };
const brief = { id: 'brief', title: 'Radio brief', topics: [] };
const privateError = new Error('private_details');
const articleFailure = { status: 'error', error: privateError, retry: mockRetryArticles };
const vocabularyFailure = { loadError: privateError, retry: mockRetryVocabulary };
beforeEach(() => {
  jest.clearAllMocks();
  mockDefinition.mockReturnValue({});
  mockLookup.mockReturnValue(null);
  mockAuth.mockReturnValue({ canAccessApp: true });
  mockCatalog.mockReturnValue([{ id: 'bank' }]);
  mockMatchingCatalog.mockReturnValue([]);
  mockVocabulary.mockReturnValue({ loadResult: emptyBooks, retry: mockRetryVocabulary });
  mockArticles.mockReturnValue({ status: 'empty' });
  mockLoadBriefs.mockReturnValue([]);
  mockRefreshBriefs.mockResolvedValue({ briefs: [] });
});

const page = () => <GlobalSearchScreen initialQuery="radio" />;
async function filter(view: Awaited<ReturnType<typeof render>>, label: RegExp) {
  await fireEvent.press(view.getByLabelText('按分类筛选结果'));
  await fireEvent.press(view.getByText(label));
}

it('announces a genuine no-match only after all relevant requests settle', async () => {
  let finish!: () => void;
  mockRefreshBriefs.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ briefs: [] }); }));
  const view = await render(page());
  expect(view.getByText('正在搜索…')).toBeTruthy();
  expect(view.queryByText('未找到相关结果')).toBeNull();
  await act(async () => finish());
  expect(view.getByText('未找到相关结果')).toBeTruthy();
  expect(view.queryByText('重试')).toBeNull();
});

it('distinguishes an incomplete search from a failed filter and retries only the selected source', async () => {
  mockArticles.mockReturnValue(articleFailure);
  mockVocabulary.mockReturnValue(vocabularyFailure);
  const view = await render(page());
  expect(view.getByText('搜索结果可能不完整')).toBeTruthy();
  expect(view.getByText(/航空词汇、备考文章加载失败/)).toBeTruthy();
  expect(view.queryByText('未找到相关结果')).toBeNull();
  expect(view.queryByText(/private_details/)).toBeNull();
  await filter(view, /^备考文章 \(加载失败\)/);
  expect(view.getByText('搜索内容加载失败')).toBeTruthy();
  await fireEvent.press(view.getByText('重试'));
  expect(mockRetryArticles).toHaveBeenCalledTimes(1);
  expect(mockRetryVocabulary).not.toHaveBeenCalled();
  mockArticles.mockReturnValue({ status: 'loading' });
  await view.rerender(page());
  expect(view.getByText('正在搜索…')).toBeTruthy();
  mockArticles.mockReturnValue({ status: 'empty' });
  await view.rerender(page());
  expect(view.getByText('未找到相关结果')).toBeTruthy();
  await fireEvent.press(view.getByText('查看全部结果'));
  expect(view.getByText('搜索结果可能不完整')).toBeTruthy();
});

it('keeps matching rows actionable while unavailable sources retry', async () => {
  mockArticles.mockReturnValue(articleFailure);
  mockVocabulary.mockReturnValue({ loadResult: books, retry: mockRetryVocabulary });
  const view = await render(page());
  expect(view.getByText(/备考文章加载失败/)).toBeTruthy();
  await fireEvent.press(view.getByText('重试'));
  expect(mockRetryArticles).toHaveBeenCalledTimes(1);
  expect(mockRetryVocabulary).not.toHaveBeenCalled();
  await fireEvent.press(view.getByText('radio'));
  expect(mockLookup).toHaveBeenCalledWith(expect.objectContaining({ word: 'radio', source: 'search', readOnly: false }));
  expect(mockPush).not.toHaveBeenCalled();
  await fireEvent.press(view.getByLabelText('学习 radio'));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/content/[slug]', params: { slug: 'vocab', bookId: 'icao4', wordId: 'word' } });
  await filter(view, /^航空词汇 \(1\)/);
  expect(view.queryByText(/加载失败/)).toBeNull();
  expect(view.getByText('radio')).toBeTruthy();
});

it('retries all failed sources when none are available and recovers hotspot matches', async () => {
  mockCatalog.mockReturnValue([]);
  mockArticles.mockReturnValue(articleFailure);
  mockVocabulary.mockReturnValue(vocabularyFailure);
  mockRefreshBriefs.mockRejectedValueOnce(privateError).mockResolvedValueOnce({ briefs: [brief] });
  const view = await render(page());
  expect(view.getByText('搜索内容加载失败')).toBeTruthy();
  await fireEvent.press(view.getByText('重试'));
  await waitFor(() => expect(view.getByText('Radio brief')).toBeTruthy());
  expect(mockRefreshBriefs).toHaveBeenCalledTimes(2);
  expect(mockRetryVocabulary).toHaveBeenCalledTimes(1);
  expect(mockRetryArticles).toHaveBeenCalledTimes(1);
  expect(view.queryByText(/OPI 热点加载失败/)).toBeNull();
});

it('preserves previously indexed hotspots and shows cached article and vocabulary scope', async () => {
  mockLoadBriefs.mockReturnValue([brief]);
  mockRefreshBriefs.mockRejectedValueOnce(privateError);
  mockArticles.mockReturnValue({ status: 'ready', value: [{ title: 'Radio article', slug: 'one', summary: '' }], warning: true });
  mockVocabulary.mockReturnValue({ loadResult: { ...books, warning: 'vocabulary_remote_unavailable' } });
  const view = await render(page());
  for (const title of ['Radio brief', 'Radio article', 'radio']) expect(view.getByText(title)).toBeTruthy();
  expect(view.getByText(/航空词汇、OPI 热点、备考文章仅搜索了本地缓存/)).toBeTruthy();
  expect(view.queryByText('未找到相关结果')).toBeNull();
});

it('keeps cached no-match results distinct and clears stale warnings with the query', async () => {
  mockRefreshBriefs.mockResolvedValueOnce({ briefs: [], warning: true });
  const view = await render(page());
  expect(view.getByText(/OPI 热点加载失败/)).toBeTruthy();
  await fireEvent.press(view.getByLabelText('清空关键词'));
  expect(view.getByText('搜索')).toBeTruthy();
  expect(view.queryByText(/加载失败/)).toBeNull();
  expect(view.queryByText('重试')).toBeNull();
});

it('does not classify account restoration or access checks as an empty search', async () => {
  mockAuth.mockReturnValue({ restoring: true });
  const view = await render(page());
  expect(view.getByText('正在确认账号状态…')).toBeTruthy();
  mockAuth.mockReturnValue({ accountRestoreUnavailable: true });
  await view.rerender(page());
  expect(view.getByText('暂时无法搜索')).toBeTruthy();
  expect(view.queryByText('未找到相关结果')).toBeNull();
  expect(mockMatchingCatalog).not.toHaveBeenCalled();
});

jest.mock('@/features/discovery-next/catalog',()=>({useDiscoveryCatalog:()=>({catalog:{sections:[]}})}));
jest.mock('@/features/discovery-next/navigation',()=>({useOpenResource:()=>jest.fn()}));
jest.mock('@/platform/product-clicks.native',()=>({trackProductClick:jest.fn()}));

it('opens an exact phrase in the common lookup for guests without granting a favorite or a study route', async () => {
  mockAuth.mockReturnValue({ canAccessApp: false });
  mockDefinition.mockReturnValue({ entry: { word: 'hold short of', aviationMeaning: '在界限外等待' } });
  const view = await render(<GlobalSearchScreen initialQuery="hold short of" />);
  await fireEvent.press(view.getByText('在界限外等待'));
  expect(mockLookup).toHaveBeenCalledWith(expect.objectContaining({ word: 'hold short of', source: 'search', readOnly: true }));
  expect(view.queryByLabelText('学习 hold short of')).toBeNull();
  expect(mockPush).not.toHaveBeenCalled();
});
