import { fireEvent, render } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { RadioTrack } from '../types';
import { RadioPlayerScreen } from '@/features/content/RadioPlayerScreen.native';

jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ canAccessApp: true, account: { accountId: 'radio-learning-entry-test' } }) }));
let mockParams: { bankId?: string; queue?: string; play?: string } = {};
let mockSelectionReady = true;
let mockPlaying = true;
jest.mock('@/features/discovery-next/catalog',()=>({useDiscoveryCatalog:()=>({catalog:{sections:[]}})}));
const mockSelectBank = jest.fn();
const mockPlay = jest.fn();
const mockPause = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockCanGoBack = jest.fn();
const mockSetIntervalSeconds = jest.fn();
let mockSubtitleMode = 'bilingual';
let mockWaitingForNext = false;
let mockIntervalSeconds = 0;
let mockIntervalRemaining = 0;

const mockTrack = {
  id: 'listening-main-001',
  bankId: 'listening',
  bankTitle: '听力',
  categoryId: 'listening-category-01',
  categoryTitle: '第一部分',
  topicId: 'listening-topic-01',
  topicTitle: '题组一',
  title: 'Question 1',
  audioText: 'English transcript',
  audioTextZh: '中文译文',
  audioPath: '/audio/001.mp3',
  durationSeconds: 12,
  stableIndex: 0,
};

const mockArticle = { ...mockTrack, id: 'discovery:fuel', bankId: 'series-articles', title: '燃油监控',
  series: { kind: 'read', id: 'fuel', lines: [{ en: 'Fuel quantity', start: 1, end: 4 }] } };
const mockSeries = { bankId: 'series-articles', title: '航空英语精读', nameEn: 'Reading', seriesKind: 'read', tracks: [mockArticle] };
let mockInSeries = false;
let mockDirectoryTracks: RadioTrack[] = [mockTrack as RadioTrack];
const mockSelectTrack = jest.fn();

jest.mock('expo-router', () => ({ useLocalSearchParams: () => mockParams, useRouter: () => ({
  back: mockBack, push: mockPush, canGoBack: mockCanGoBack, replace: mockReplace,
}) }));
jest.mock('lucide-react-native', () => {
  const { View: MockView } = jest.requireActual('react-native');
  const MockIcon = () => <MockView />;
  return new Proxy({}, { get: () => MockIcon });
});
jest.mock('@/features/radio-player/RadioPlayerProvider', () => ({
  useRadioPlayer: () => ({
    selectionReady: mockSelectionReady,
    catalogs: [{ bankId: 'listening', title: '听力', nameEn: 'Listening', tracks: mockDirectoryTracks }, { bankId: 'opi', title: 'OPI', nameEn: 'OPI', tracks: [] }, mockSeries],
    currentCatalog: mockInSeries ? mockSeries : { bankId: 'listening', title: '听力', nameEn: 'Listening', tracks: mockDirectoryTracks },
    currentTrack: mockInSeries ? mockArticle : mockTrack,
    currentIndex: 0,
    mode: 'order',
    subtitleMode: mockSubtitleMode,
    rate: 1,
    intervalSeconds: mockIntervalSeconds,
    intervalRemaining: mockIntervalRemaining,
    waitingForNext: mockWaitingForNext,
    speedOptions: [0.75, 1, 1.25, 1.5],
    playing: mockPlaying,
    loading: false,
    buffering: false,
    position: 3,
    duration: 12,
    activateSession: jest.fn(),
    pause: mockPause,
    play: mockPlay,
    toggle: jest.fn(),
    seek: jest.fn(),
    next: jest.fn(),
    previous: jest.fn(),
    selectBank: mockSelectBank,
    selectTrack: mockSelectTrack,
    setMode: jest.fn(),
    setSubtitleMode: jest.fn(),
    setRate: jest.fn(),
    setIntervalSeconds: mockSetIntervalSeconds,
    retry: jest.fn(),
    stopAndClear: jest.fn(),
  }),
}));

describe('radio learning entry', () => {
  beforeEach(() => {
    mockDirectoryTracks = [mockTrack as RadioTrack];
    mockSelectTrack.mockReset();
    mockPause.mockReset();
    mockPush.mockReset();
    mockSetIntervalSeconds.mockReset();
    mockSubtitleMode = 'bilingual';
    mockWaitingForNext = false;
    mockIntervalSeconds = 0;
    mockIntervalRemaining = 0;
  });

  it.each([true, false])('returns from Web radio without changing playback when history is %s', async hasHistory => {
    const os = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    mockCanGoBack.mockReturnValue(hasHistory);
    mockBack.mockClear(); mockReplace.mockClear();
    try {
      const screen = await render(
        <SafeAreaProvider initialMetrics={{ frame: { height: 812, width: 375, x: 0, y: 0 }, insets: { bottom: 34, left: 0, right: 0, top: 47 } }}>
          <RadioPlayerScreen />
        </SafeAreaProvider>,
      );
      await fireEvent.press(screen.getByLabelText('返回'));
      expect(mockBack).toHaveBeenCalledTimes(hasHistory ? 1 : 0);
      if (hasHistory) expect(mockReplace).not.toHaveBeenCalled();
      else expect(mockReplace).toHaveBeenCalledWith('/(tabs)/tools');
      expect(mockPause).not.toHaveBeenCalled();
    } finally { Object.defineProperty(Platform, 'OS', { configurable: true, value: os }); }
  });

  it('pauses radio and opens the exact source card with a radio return target', async () => {
    const screen = await render(
      <SafeAreaProvider initialMetrics={{ frame: { height: 812, width: 375, x: 0, y: 0 }, insets: { bottom: 34, left: 0, right: 0, top: 47 } }}>
        <RadioPlayerScreen />
      </SafeAreaProvider>,
    );

    fireEvent.press(screen.getByLabelText('进入当前题目学习'));

    expect(mockPause).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/question-bank/[bankId]/study/[categoryId]/[topicId]',
      params: {
        bankId: 'listening',
        categoryId: 'listening-category-01',
        topicId: 'listening-topic-01',
        cardId: 'listening-main-001',
        returnTo: 'radio',
      },
    });
  });

  it('uses the lightweight waveform while subtitles are off and exposes interval presets', async () => {
    mockSubtitleMode = 'off';
    mockWaitingForNext = true;
    mockIntervalSeconds = 5;
    mockIntervalRemaining = 3;
    const screen = await render(
      <SafeAreaProvider initialMetrics={{ frame: { height: 812, width: 375, x: 0, y: 0 }, insets: { bottom: 34, left: 0, right: 0, top: 47 } }}>
        <RadioPlayerScreen />
      </SafeAreaProvider>,
    );

    expect(screen.getByLabelText('等待下一题，剩余3秒')).toBeTruthy();
    expect(screen.queryByText('English transcript')).toBeNull();

    await fireEvent.press(screen.getByLabelText('播放间隔：5秒'));
    await fireEvent.press(screen.getByLabelText('设置播放间隔8秒'));

    expect(mockSetIntervalSeconds).toHaveBeenCalledWith(8);
  });
});

it('applies a playback interval preset without a second update on completion', async () => {
  mockIntervalSeconds = 0;
  mockSetIntervalSeconds.mockClear();
  const screen = await render(
    <SafeAreaProvider initialMetrics={{ frame: { height: 812, width: 375, x: 0, y: 0 }, insets: { bottom: 34, left: 0, right: 0, top: 47 } }}>
      <RadioPlayerScreen />
    </SafeAreaProvider>,
  );
  await fireEvent.press(screen.getByLabelText('播放间隔：0秒'));
  await fireEvent.press(screen.getByLabelText('设置播放间隔8秒'));
  expect(mockSetIntervalSeconds).toHaveBeenCalledWith(8);
  await fireEvent.press(screen.getByText('完成'));
  expect(mockSetIntervalSeconds).toHaveBeenCalledTimes(1);
});


it('uses the existing hierarchy to select an unloaded question without search', async () => {
  mockDirectoryTracks = [
    { ...mockTrack, id: 'entry-0', title: 'First question', bankId: 'listening', contentLoaded: false, audioPath: '', audioText: '' },
    { ...mockTrack, id: 'entry-99', title: 'Late question', categoryId: 'late-category', categoryTitle: '后续分类', topicId: 'late-topic', topicTitle: '后续分组', stableIndex: 99, bankId: 'listening', contentLoaded: false, audioPath: '', audioText: '' },
  ];
  const screen = await render(<SafeAreaProvider initialMetrics={{ frame: { height: 812, width: 375, x: 0, y: 0 }, insets: { bottom: 34, left: 0, right: 0, top: 47 } }}><RadioPlayerScreen /></SafeAreaProvider>);
  expect(screen.getByText(/1 \/ 2/)).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('打开播放队列'));
  expect(screen.queryByLabelText('搜索播放队列')).toBeNull();
  expect(screen.queryByText('播放全部')).toBeNull();
  await fireEvent.press(screen.getByLabelText('展开后续分类'));
  await fireEvent.press(screen.getByLabelText('播放 Late question'));
  expect(mockSelectTrack).toHaveBeenCalledWith('entry-99', true);
  await screen.unmount();
  mockDirectoryTracks = [mockTrack as RadioTrack];
});

describe('radio entry actions', () => {
  const screen = () => <SafeAreaProvider initialMetrics={{ frame: { height: 812, width: 375, x: 0, y: 0 }, insets: { bottom: 34, left: 0, right: 0, top: 47 } }}>
    <RadioPlayerScreen />
  </SafeAreaProvider>;
  beforeEach(() => {
    mockParams = {};
    mockSelectionReady = true;
    mockPlaying = false;
    mockSelectBank.mockClear();
    mockPlay.mockClear();
  });
  it('waits for restoration before selecting the requested bank and never plays audio from the previous bank', async () => {
    mockParams = { bankId: 'opi', play: '1' };
    mockSelectionReady = false;
    const view = await render(screen());
    expect(mockSelectBank).not.toHaveBeenCalled();
    mockSelectionReady = true;
    await view.rerender(screen());
    await view.rerender(screen());
    expect(mockSelectBank).toHaveBeenCalledTimes(1);
    expect(mockSelectBank).toHaveBeenCalledWith('opi');
    expect(mockPlay).not.toHaveBeenCalled();
  });
  it('starts a restored selection only once without resetting its position', async () => {
    mockParams = { bankId: 'listening', play: '1' };
    const view = await render(screen());
    await view.rerender(screen());
    expect(mockSelectBank).not.toHaveBeenCalled();
    expect(mockPlay).toHaveBeenCalledTimes(1);
  });
  it('opens only the queue for the discovery queue action', async () => {
    mockParams = { queue: '1' };
    const view = await render(screen());
    expect(view.getByText('播放队列')).toBeTruthy();
    expect(mockSelectBank).not.toHaveBeenCalled();
    expect(mockPlay).not.toHaveBeenCalled();
  });
});


it('switches to a discovery source within the same player and opens the current book at the precise playback time', async () => {
  mockParams = {}; mockPush.mockReset(); mockSelectBank.mockReset(); mockPause.mockReset(); mockPlay.mockReset();
  const tree = () => <SafeAreaProvider initialMetrics={{ frame: { height: 812, width: 375, x: 0, y: 0 }, insets: { bottom: 34, left: 0, right: 0, top: 47 } }}><RadioPlayerScreen /></SafeAreaProvider>;
  const view = await render(tree());
  await fireEvent.press(view.getByLabelText('切换随身听内容'));
  await fireEvent.press(view.getByLabelText('切换到航空英语精读'));
  expect(mockPush).not.toHaveBeenCalled();
  expect(mockSelectBank).toHaveBeenCalledWith('series-articles');
  mockInSeries = true;
  await view.rerender(tree());
  await fireEvent.press(view.getByLabelText('进入当前文章'));
  expect(mockPause).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/discovery-item', params: { id: 'fuel', fromRadio: '3' } });
  await view.rerender(tree());
  expect(mockPlay).not.toHaveBeenCalled();
  await view.unmount();
  mockInSeries = false;
});
