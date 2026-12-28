import { fireEvent, render } from '@testing-library/react-native';

import { DiscoverHomeScreen as DiscoverTab } from '@/features/content/DiscoverHomeScreen.native';
import ToolsTab from '../(tabs)/tools';
jest.mock('@react-navigation/native',()=>({...jest.requireActual('@react-navigation/native'),useFocusEffect:()=>undefined}));
jest.mock('@/platform/product-clicks.native',()=>({trackProductClick:jest.fn()}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/features/native-commercial-testflight/CommerceRuntimeProvider', () => ({useCommerceRuntime:()=>({phase:'ready', entitlement:{membership:{active:false}}})}));

jest.mock('lucide-react-native', () => {
  const { View } = jest.requireActual('react-native');
  const Icon = (props: object) => <View {...props} />;
  return new Proxy({}, { get: () => Icon });
});
jest.mock('@/features/account/profile-store.native', () => ({ useProfile: () => ({displayName: '测试用户'}) }));
jest.mock('@/features/radio-player/RadioPlayerProvider', () => ({ useRadioPlayer: () => ({ playing: false }) }));
jest.mock('@/features/editorial/use-editorial.native', () => ({ useResourceEditorial: () => ({status:'empty'}) }));
jest.mock('@/features/search/use-discovery-content', () => ({ useDiscoveryBriefs: () => [{id:'today',date:'2026-12-12',centers:['成都'],topics:[{topicTitle:'考情速报',cardIds:[]}]}], bookArt:{icao4:'vocab-level4'} }));
jest.mock('@/features/vocabulary/use-vocabulary-catalog', () => ({
  useVocabularyCatalog: () => ({loadResult:{dataset:{books:[{id:'icao4',name:'四级核心词',words:[]}]}}}),
}));
jest.mock('@/features/vocabulary/progress-store.native', () => ({
  useVocabularyState: () => ({ ready:true }), statsForBook: () => ({ learned: 12, total:300 }),
}));
const mockPush = jest.fn();
const mockRememberPendingPath = jest.fn();
let mockCanAccessApp = true;
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ canAccessApp: mockCanAccessApp, rememberPendingPath: mockRememberPendingPath }) }));
jest.mock('expo-router', () => ({ usePathname: () => '/tools', useRouter: () => ({ push: mockPush }) }));

describe('<ToolsTab />', () => {
  beforeEach(() => { jest.clearAllMocks(); mockCanAccessApp = true; });
  it('lets guests open free discovery features without login', async () => {
    mockCanAccessApp = false;
    const screen = await render(<ToolsTab />);
    expect(mockPush).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('打开单词学习'));
    expect(mockRememberPendingPath).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith('/content/vocab');
  });
  it('moves public OPI to the first tool, leaving discovery and guest access intact', async () => {
    mockCanAccessApp = false;
    const screen = await render(<DiscoverTab />);
    expect(screen.queryByText('最新 OPI 热点速报')).toBeNull();
    expect(screen.queryByText('单词学习')).toBeNull();
    expect(screen.queryByText('OPI 热点')).toBeNull();
    for (const label of ['900 句场景演绎','陆空通话精听','航空英语精读','备考经验分享']) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByText('飞猪 ICAO · 系统备考课程')).toBeTruthy();
    const tools = await render(<ToolsTab />);
    await fireEvent.press(tools.getByLabelText('OPI 热点，最新 OPI 热点速报，查看热点'));
    expect(mockPush).toHaveBeenCalledWith('/content/hotspot');
    expect(mockRememberPendingPath).not.toHaveBeenCalled();
  });
  it('shows production features and keeps the two retired entries off the new gallery', async () => {
    const screen = await render(<ToolsTab />);
    ['AI 口语对练', '单词学习', '随身听', '模拟练习'].forEach((label) => {
      expect(screen.getByText(label)).toBeTruthy();
    });
    ['AI 模考','学习报告','体系课程','专项训练'].forEach(label => expect(screen.queryByText(label)).toBeNull());
    await fireEvent.press(screen.getByLabelText('历史记录'));
    expect(mockPush).toHaveBeenCalledWith('/content/voice-study?history=1');
  });
  it('opens mock history independently of voice history', async () => {
    const screen = await render(<ToolsTab />);
    await fireEvent.press(screen.getByLabelText('模拟历史'));
    expect(mockPush).toHaveBeenCalledWith('/learning-records?filter=mock_exam');
  });
  it('opens the radio queue', async () => {
    const screen = await render(<ToolsTab />);
    await fireEvent.press(screen.getByLabelText('播放列表'));
    expect(mockPush).toHaveBeenCalledWith('/content/radio?queue=1');
  });
  it('distinguishes opening the word list from resuming study', async () => {
    const screen = await render(<ToolsTab />);
    expect(screen.getByText(/12\s*\/\s*300/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('四级核心词'));
    expect(mockPush).toHaveBeenCalledWith('/content/vocab?bookId=icao4');
  });
  it('resumes the requested book', async () => {
    const screen = await render(<ToolsTab />);
    await fireEvent.press(screen.getByLabelText('直接继续学习四级核心词'));
    expect(mockPush).toHaveBeenCalledWith('/content/vocab?bookId=icao4&action=continue');
  });
  it('keeps training out of discovery and opens AI practice', async () => {
    const screen = await render(<ToolsTab />);
    expect(screen.queryByText('专项训练')).toBeNull();
    await fireEvent.press(screen.getByLabelText('打开AI 口语对练'));
    expect(mockPush).toHaveBeenCalledWith('/content/voice-study');
  });
});

it('sends a guest directly to login when choosing member practice', async () => {
  mockCanAccessApp = false;
  const screen = await render(<ToolsTab />);
  await fireEvent.press(screen.getByLabelText('打开模拟练习'));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/auth/[slug]', params: { slug: 'login', next: '/content/mock-exam', intent: 'feature', returnTo: '/tools' } });
});

it('returns guests to tools when they cancel voice sign-in', async () => {
  mockCanAccessApp = false;
  const screen = await render(<ToolsTab />);
  await fireEvent.press(screen.getByLabelText('打开AI 口语对练'));
  expect(mockPush).toHaveBeenCalledWith({
    pathname: '/auth/[slug]',
    params: { slug: 'login', next: '/content/voice-study', intent: 'feature', returnTo: '/tools' },
  });
});
