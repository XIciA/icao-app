import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import type { CollaborationStudyCatalog, TeachingDashboard } from '@icao/contracts/learning-collaboration';
import type { QuestionBankDataset, QuestionBankStudyPackage } from '@/features/question-bank/types';
import { TeachingStudentSpace } from '../TeachingStudentSpace';
import { collaborationRequest } from '../client';

jest.mock('../client', () => ({ collaborationRequest: jest.fn() }));
jest.mock('@/features/auth/use-login-entry', () => ({ useLoginEntry: () => jest.fn() }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/features/question-bank/data/repository.native', () => ({ getEmbeddedQuestionBanks: () => [] }));
jest.mock('@/features/question-bank/platform/remote-resource-service.native', () => ({ clientVisibleSignedResourceUrl: (url: string) => url }));
jest.mock('@/components/navigation/TopBar', () => ({ TopBar: ({ title, onBack }: { title: string; onBack: () => void }) => {
  const { View, Text, Pressable } = jest.requireActual<typeof import('react-native')>('react-native');
  return <View><Text>{title}</Text><Pressable accessibilityLabel="返回" onPress={onBack}><Text>返回</Text></Pressable></View>;
} }));
jest.mock('@/components/screens/TabPlaceholderScreen.native', () => ({ QuestionBankHome: ({ title, entries, onEntryPress }: { title: string; entries: { slug: string; title: string }[]; onEntryPress: (entry: { slug: string; title: string }) => void }) => {
  const { View, Text, Pressable } = jest.requireActual<typeof import('react-native')>('react-native');
  return <View><Text>{title}</Text>{entries.map(entry => <Pressable key={entry.slug} onPress={() => onEntryPress(entry)}><Text>{entry.title}</Text></Pressable>)}</View>;
} }));
jest.mock('@/features/question-bank/components/QuestionBankCatalog.native', () => ({ QuestionBankCatalog: ({ dataset, sharedSource }: { dataset: QuestionBankDataset; sharedSource: { onOpenTopic: (category: QuestionBankDataset['categories'][number], topic: QuestionBankDataset['categories'][number]['topics'][number]) => void } }) => {
  const { View, Text, Pressable } = jest.requireActual<typeof import('react-native')>('react-native');
  return <View><Text>共享题库目录</Text>{dataset.categories.flatMap(category => category.topics.map(topic => <Pressable key={topic.id} onPress={() => sharedSource.onOpenTopic(category, topic)}><Text>{topic.name}</Text></Pressable>))}</View>;
} }));
jest.mock('@/features/question-bank/components/QuestionBankStudyScreen.native', () => ({ QuestionBankStudyScreen: ({ studyPackage }: { studyPackage: QuestionBankStudyPackage }) => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native'); return <Text>{studyPackage.items[0]?.card.taskTitle}</Text>;
} }));

const syncedAt = '2026-12-03T00:00:00.000Z';
const dataset: QuestionBankDataset = { id: 'listening', title: '听力题库', nameEn: 'Listening', description: '', summary: '', enabled: true, statusLabel: '', icon: 'headphones',
  declaredTopicCount: 2, declaredCardCount: 2, categoryUnit: '题组', topicUnit: '组', cardUnit: '题',
  study: { interaction: 'choices', tools: { recorder: false, choices: true, notes: true, dictionary: true, highlights: true, tags: true }, copy: { transcriptLabel: '原文', referenceLabel: '参考' }, audioTitlePattern: 'card-title', consoleTabs: ['notes'] },
  categories: [{ id: 'category', name: '分类', declaredTopicCount: 2, declaredCardCount: 2, topics: [
    { id: 'one', name: '题组一', declaredCardCount: 1, cards: [] }, { id: 'two', name: '题组二', declaredCardCount: 1, cards: [] },
  ] }],
};
const catalog: CollaborationStudyCatalog<QuestionBankDataset> = { syncedAt, banks: [{ dataset, metadataComplete: true, progress: {} }] };
const dashboard: TeachingDashboard = { profile: { userId: 'teacher', role: 'teacher', name: '李老师', status: 'approved', inviteCode: '' }, items: [], relations: [
  { studentId: 'one', teacherId: 'teacher', name: '李同学', sharedAt: syncedAt }, { studentId: 'two', teacherId: 'teacher', name: '王同学', sharedAt: syncedAt },
] };
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (reason?: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function page(topicId: string, title: string) { return { syncedAt, total: 1, nextOffset: null, questions: [{ bankId: 'listening', categoryId: 'category', topicId, cardId: topicId, title, audioText: 'Question', note: '', tags: [], highlights: [], recordingIds: [], updatedAt: syncedAt }] }; }
const request = collaborationRequest as jest.Mock;
beforeEach(() => jest.clearAllMocks());

it('shows an empty shared catalog with a way back and refreshes into the student’s new material', async () => {
  request.mockResolvedValueOnce({ syncedAt, banks: [] }).mockResolvedValueOnce(catalog);
  const onBack = jest.fn();
  const screen = await render(<TeachingStudentSpace dashboard={dashboard} studentId="one" onBack={onBack} onRefresh={jest.fn()} />);
  expect(await screen.findByText('暂无共享题目')).toBeTruthy();
  expect(screen.getByText('李同学的学习空间')).toBeTruthy();
  expect(screen.getByText(/同步于.*学员练习并再次同步后/)).toBeTruthy();
  expect(screen.queryByText('学生尚未共享学习')).toBeNull();
  await fireEvent.press(screen.getByText('返回'));
  expect(onBack).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByText('刷新'));
  expect(await screen.findByText('听力题库')).toBeTruthy();
  expect(screen.queryByText('暂无共享题目')).toBeNull();
  expect(request.mock.calls.map(([path]) => path)).toEqual(['/space/one/catalog', '/space/one/catalog']);
});

it('returns from an unfinished topic immediately and ignores its late result while another topic loads', async () => {
  const first = deferred<ReturnType<typeof page>>(), second = deferred<ReturnType<typeof page>>();
  request.mockImplementation((path: string) => path.endsWith('/catalog') ? Promise.resolve(catalog) : path.includes('topicId=one') ? first.promise : second.promise);
  const screen = await render(<TeachingStudentSpace dashboard={dashboard} studentId="one" onBack={jest.fn()} onRefresh={jest.fn()} />);
  await fireEvent.press(await screen.findByText('听力题库'));
  await fireEvent.press(screen.getByText('题组一'));
  await fireEvent.press(screen.getByLabelText('返回'));
  expect(screen.getByText('共享题库目录')).toBeTruthy();
  await fireEvent.press(screen.getByText('题组二'));
  await act(async () => first.resolve(page('one', '过期题目')));
  expect(screen.queryByText('过期题目')).toBeNull();
  await act(async () => second.resolve(page('two', '当前题目')));
  await waitFor(() => expect(screen.getByText('当前题目')).toBeTruthy());
  expect(screen.queryByText('过期题目')).toBeNull();
});

it('clears the previous student state and ignores its late failure when switching students', async () => {
  const first = deferred<ReturnType<typeof page>>();
  request.mockImplementation((path: string) => path.endsWith('/catalog') ? Promise.resolve(catalog) : first.promise);
  const screen = await render(<TeachingStudentSpace dashboard={dashboard} studentId="one" onBack={jest.fn()} onRefresh={jest.fn()} />);
  await fireEvent.press(await screen.findByText('听力题库'));
  await fireEvent.press(screen.getByText('题组一'));
  await screen.rerender(<TeachingStudentSpace dashboard={dashboard} studentId="two" onBack={jest.fn()} onRefresh={jest.fn()} />);
  await waitFor(() => expect(screen.getByText('王同学的学习空间')).toBeTruthy());
  await act(async () => first.reject(new Error('late failure')));
  expect(screen.getByText('王同学的学习空间')).toBeTruthy();
  expect(screen.queryByText('暂时无法加载')).toBeNull();
  expect(screen.queryByText('李同学的学习空间')).toBeNull();
});

jest.mock('@react-navigation/native', () => ({ ...jest.requireActual('@react-navigation/native'), usePreventRemove: jest.fn() }));
