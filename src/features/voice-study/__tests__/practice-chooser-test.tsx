import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PracticeChooser } from '../practice/PracticeChooser';
import { practiceDirectory, practiceHotspots, practiceTopic } from '../practice/catalog';
import type { PracticeQuestion } from '@icao/contracts/voice-practice';
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => false) };
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => mockRouter }));
jest.mock('../practice/catalog', () => ({ practiceDirectory: jest.fn(), practiceHotspots: jest.fn(), practiceTopic: jest.fn() }));
const q = (id: string, topicId: string): PracticeQuestion => ({ id, text: `Question ${id}?`, category: '气象', kind: 'practice', source: { categoryId: 'wx', topicId, cardId: id } });
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(practiceDirectory).mockResolvedValue({ categories: [{ id: 'wx', name: '气象', topics: [{ id: 'a', name: '飞行气象运行' }, { id: 'b', name: '气象基础' }] }] } as never);
  jest.mocked(practiceHotspots).mockResolvedValue([{ id: 'hot', date: '2026-12-09', title: '更新', topics: [{ topicId: 'a', cardIds: ['a1', 'a2'] }, { topicId: 'a', cardIds: ['a2'] }] }] as never);
  jest.mocked(practiceTopic).mockImplementation(async (_c, t) => t === 'a' ? [q('a1', 'a'), q('a2', 'a')] : [q('b1', 'b')]);
});
it('drills down, excludes existing questions and preserves selection across topics; select all is local to the leaf', async () => {
  const add = jest.fn(async () => undefined);
  const screen = await render(<PracticeChooser onAdd={add} existing={[q('a1','a')]} answeredIds={['a1']} />);
  await waitFor(() => expect(screen.getByLabelText('题库，1 个分类')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('题库，1 个分类'));
  await fireEvent.press(screen.getByLabelText('气象，2 个专题'));
  await fireEvent.press(screen.getByLabelText('飞行气象运行，查看题目'));
  await waitFor(() => expect(screen.getByLabelText('Question a1?').props.accessibilityState.disabled).toBe(true));
  await fireEvent.press(screen.getByText('全选'));
  await fireEvent.press(screen.getByLabelText('返回上一层'));
  await fireEvent.press(screen.getByLabelText('气象基础，查看题目'));
  await waitFor(() => expect(screen.getByLabelText('Question b1?')).toBeTruthy());
  await fireEvent.press(screen.getByText('全选'));
  await fireEvent.press(screen.getByText('取消全选'));
  await fireEvent.press(screen.getByText('加入本轮'));
  expect(add).toHaveBeenCalledWith([q('a2', 'a')]);
});
it('uses the hotspot hierarchy and de-duplicates referenced questions', async () => {
  const add = jest.fn(async () => undefined);
  const screen = await render(<PracticeChooser onAdd={add} />);
  await waitFor(() => expect(screen.getByLabelText('热点日期，1 个日期')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('热点日期，1 个日期'));
  await fireEvent.press(screen.getByLabelText('2026-12-09，更新'));
  await waitFor(() => expect(screen.getAllByLabelText('Question a2?')).toHaveLength(1));
  await fireEvent.press(screen.getByText('全选'));
  await fireEvent.press(screen.getByText('加入本轮'));
  expect(add).toHaveBeenCalledWith([q('a1','a'), q('a2','a')]);
});
it('retains selected questions when adding fails', async () => {
  const add = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  const screen = await render(<PracticeChooser onAdd={add} />);
  await waitFor(() => expect(screen.getByLabelText('热点日期，1 个日期')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('热点日期，1 个日期'));
  await fireEvent.press(screen.getByLabelText('2026-12-09，更新'));
  await waitFor(() => expect(screen.getByLabelText('Question a1?')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('Question a1?'));
  await fireEvent.press(screen.getByText('加入本轮'));
  await waitFor(() => expect(screen.getByText('添加失败，选择已保留，请重试')).toBeTruthy());
  expect(screen.getByLabelText('Question a1?').props.accessibilityState.checked).toBe(true);
  await fireEvent.press(screen.getByText('加入本轮'));
  expect(add).toHaveBeenLastCalledWith([q('a1','a')]);
});

it('classifies load and add errors (401, confirmed membership, non-membership 403, 429, 500, network) while preserving selection', async () => {
  jest.mocked(practiceDirectory).mockRejectedValueOnce(Object.assign(new Error('unauthorized'), { status: 401, code: 'unauthorized' }));
  const authScreen = await render(<PracticeChooser onAdd={jest.fn()} />);
  await waitFor(() => expect(authScreen.getByText(/请重新登录后继续/)).toBeTruthy());
  await fireEvent.press(authScreen.getByText('重新登录'));
  expect(mockRouter.push).toHaveBeenCalledWith({
    pathname: '/auth/[slug]',
    params: { slug: 'login', next: '/content/voice-study', intent: 'feature' },
  });

  jest.mocked(practiceDirectory).mockResolvedValue({ categories: [{ id: 'wx', name: '气象', topics: [{ id: 'a', name: '飞行气象运行' }, { id: 'b', name: '气象基础' }] }] } as never);
  jest.mocked(practiceTopic)
    .mockResolvedValueOnce([q('a1', 'a')])
    .mockRejectedValueOnce(Object.assign(new Error('membership_required'), { status: 403, code: 'membership_required' }))
    .mockRejectedValueOnce(Object.assign(new Error('sandbox_environment_not_authorized'), { status: 403, code: 'sandbox_environment_not_authorized' }))
    .mockRejectedValueOnce(Object.assign(new Error('ai_rate_limited'), { status: 429, code: 'ai_rate_limited' }))
    .mockRejectedValueOnce(Object.assign(new Error('internal_error'), { status: 500, code: 'internal_error' }))
    .mockRejectedValueOnce(new TypeError('Network request failed'));

  const screen = await render(<PracticeChooser onAdd={jest.fn()} />);
  await waitFor(() => expect(screen.getByLabelText('题库，1 个分类')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('题库，1 个分类'));
  await fireEvent.press(screen.getByLabelText('气象，2 个专题'));
  await fireEvent.press(screen.getByLabelText('飞行气象运行，查看题目'));
  await waitFor(() => expect(screen.getByLabelText('Question a1?')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('Question a1?'));
  await fireEvent.press(screen.getByLabelText('返回上一层'));

  await fireEvent.press(screen.getByLabelText('气象基础，查看题目'));
  await waitFor(() => expect(screen.getByText(/这部分内容需要会员/)).toBeTruthy());
  expect(screen.getAllByText('已选 1 题').length).toBeGreaterThan(0);
  await fireEvent.press(screen.getByText('查看会员'));
  expect(mockRouter.push).toHaveBeenCalledWith('/account/membership?next=%2Fcontent%2Fvoice-study');

  await fireEvent.press(screen.getByLabelText('气象基础，查看题目'));
  await waitFor(() => expect(screen.getByText(/当前账号无法访问这部分内容/)).toBeTruthy());
  expect(screen.queryByText('重试加载')).toBeNull();
  expect(screen.getAllByText('已选 1 题').length).toBeGreaterThan(0);

  await fireEvent.press(screen.getByLabelText('气象基础，查看题目'));
  await waitFor(() => expect(screen.getByText(/请求过于频繁/)).toBeTruthy());
  expect(screen.getByText('重试加载')).toBeTruthy();
  expect(screen.getAllByText('已选 1 题').length).toBeGreaterThan(0);

  await fireEvent.press(screen.getByText('重试加载'));
  await waitFor(() => expect(screen.getByText(/服务暂时繁忙/)).toBeTruthy());
  expect(screen.getAllByText('已选 1 题').length).toBeGreaterThan(0);

  await fireEvent.press(screen.getByText('重试加载'));
  await waitFor(() => expect(screen.getByText(/暂时无法连接网络/)).toBeTruthy());
  expect(screen.getAllByText('已选 1 题').length).toBeGreaterThan(0);
});
