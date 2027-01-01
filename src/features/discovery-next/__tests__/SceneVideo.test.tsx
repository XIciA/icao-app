import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AppState, type AppStateStatus, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { audioSessionOrchestrator } from '@/platform/audio';
import Storage from '@/platform/storage';

import type { Detail, Resource } from '../catalog';

type MockPlayerListener = (payload?: unknown) => void;

type MockVideoPlayer = {
  source: unknown;
  loop: boolean;
  staysActiveInBackground: boolean;
  showNowPlayingNotification: boolean;
  preservesPitch: boolean;
  playbackRate: number;
  timeUpdateEventInterval: number;
  currentTime: number;
  duration: number;
  playing: boolean;
  status: 'idle' | 'loading' | 'readyToPlay' | 'error';
  play: jest.Mock;
  pause: jest.Mock;
  replace: jest.Mock;
  replaceAsync: jest.Mock;
  addListener: jest.Mock;
  emit: (event: string, payload?: unknown) => void;
};

const mockCreatedPlayers: MockVideoPlayer[] = [];
const mockEnterFullscreen = jest.fn(async () => undefined);
const mockExitFullscreen = jest.fn(async () => undefined);
let mockLastVideoViewProps: Record<string, unknown> = {};

function mockCreatePlayer(source: unknown): MockVideoPlayer {
  const listeners = new Map<string, Set<MockPlayerListener>>();
  const player: MockVideoPlayer = {
    source,
    loop: false,
    staysActiveInBackground: true,
    showNowPlayingNotification: true,
    preservesPitch: false,
    playbackRate: 1,
    timeUpdateEventInterval: 0,
    currentTime: 0,
    duration: 21,
    playing: false,
    status: 'readyToPlay',
    play: jest.fn(() => {
      player.playing = true;
      player.emit('playingChange', { isPlaying: true, oldIsPlaying: false });
    }),
    pause: jest.fn(() => {
      const prev = player.playing;
      player.playing = false;
      if (prev) {
        player.emit('playingChange', { isPlaying: false, oldIsPlaying: true });
      }
    }),
    replace: jest.fn((nextSource: unknown) => {
      player.source = nextSource;
    }),
    replaceAsync: jest.fn(async (nextSource: unknown) => {
      player.source = nextSource;
    }),
    addListener: jest.fn((event: string, cb: MockPlayerListener) => {
      const set = listeners.get(event) ?? new Set<MockPlayerListener>();
      set.add(cb);
      listeners.set(event, set);
      return {
        remove: () => {
          set.delete(cb);
        },
      };
    }),
    emit: (event: string, payload?: unknown) => {
      const set = listeners.get(event);
      if (!set) return;
      for (const cb of [...set]) {
        cb(payload);
      }
    },
  };
  return player;
}

jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn(async () => undefined),
  setIsAudioActiveAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-status-bar', () => ({
  StatusBar: () => null,
}));

jest.mock('expo-image', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Image: (props: Record<string, unknown>) => React.createElement(View, props),
  };
});

jest.mock('expo-video', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const MockVideoView = React.forwardRef(function MockVideoView(
    props: Record<string, unknown>,
    ref: React.ForwardedRef<unknown>,
  ) {
    mockLastVideoViewProps = props;
    React.useImperativeHandle(ref, () => ({
      enterFullscreen: mockEnterFullscreen,
      exitFullscreen: mockExitFullscreen,
    }));
    const testID = typeof props.testID === 'string' ? props.testID : 'mock-video-view';
    return React.createElement(View, { testID });
  });
  return {
    useVideoPlayer: (source: unknown, setup?: (player: MockVideoPlayer) => void) => {
      const key = JSON.stringify(source);
      return React.useMemo(() => {
        const player = mockCreatePlayer(source);
        setup?.(player);
        mockCreatedPlayers.push(player);
        return player;
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [key]);
    },
    VideoView: MockVideoView,
  };
});

// eslint-disable-next-line import/first
import { SceneVideo } from '../SceneVideo';

const sampleItems: Resource[] = [
  {
    id: 'scene-900-102',
    kind: 'video',
    title: '你能说慢点吗？',
    subtitle: '第 102 句 · 通信与监视',
    intro: 'Can you speak slower?',
    cover: 'https://cdn.example.com/covers/102.jpg',
    duration: 15,
  },
  {
    id: 'scene-900-272',
    kind: 'video',
    title: '一点钟方向，两机正在汇聚',
    subtitle: '第 272 句 · 交通与间隔',
    intro: "Traffic indication at our 1 o'clock, 4 miles, same altitude, converging.",
    cover: 'https://cdn.example.com/covers/272.jpg',
    duration: 21,
  },
  {
    id: 'scene-900-315',
    kind: 'video',
    title: '请保持当前航向',
    subtitle: '第 315 句 · 雷达引导',
    intro: 'Maintain present heading.',
    cover: 'https://cdn.example.com/covers/315.jpg',
    duration: 18,
  },
];

const detailItem: Detail = {
  ...sampleItems[1],
  media: 'https://cdn.example.com/media/scene-900-272.mp4',
};

function withSafeArea(node: ReactNode, width = 390, height = 844) {
  return (
    <SafeAreaProvider
      initialMetrics={{
        frame: { height, width, x: 0, y: 0 },
        insets: { bottom: 34, left: 0, right: 0, top: 47 },
      }}
    >
      {node}
    </SafeAreaProvider>
  );
}

describe('SceneVideo production player', () => {
  let appStateListeners: ((state: AppStateStatus) => void)[] = [];
  let appStateSpy: jest.SpyInstance;

  beforeEach(async () => {
    mockCreatedPlayers.length = 0;
    mockLastVideoViewProps = {};
    mockEnterFullscreen.mockClear();
    mockExitFullscreen.mockClear();
    audioSessionOrchestrator.resetForTests();
    await Storage.clear();
    appStateListeners = [];
    Object.defineProperty(AppState, 'currentState', {
      configurable: true,
      value: 'active',
    });
    appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      appStateListeners.push(listener as (state: AppStateStatus) => void);
      return {
        remove: () => {
          appStateListeners = appStateListeners.filter((entry) => entry !== listener);
        },
      };
    });
  });

  afterEach(() => {
    appStateSpy.mockRestore();
  });

  it('renders V4 Canvas ④ dark stage with Detail/Resource[], enforces loop=true, preserves 16:9, and never auto-advances on playToEnd', async () => {
    const onSelect = jest.fn();
    const onBack = jest.fn();

    const screen = await render(
      withSafeArea(
        <SceneVideo item={detailItem} items={sampleItems} onBack={onBack} onSelect={onSelect} />,
      ),
    );

    const stage = screen.getByTestId('scene-video-stage');
    expect(StyleSheet.flatten(stage.props.style)).toMatchObject({ backgroundColor: '#0C0D12' });
    expect(screen.getByText('场景演绎 · 2 / 3')).toBeTruthy();
    expect(screen.getByText('第 272 句')).toBeTruthy();
    expect(screen.getByText('一点钟方向，两机正在汇聚')).toBeTruthy();
    expect(screen.getByText('单条循环')).toBeTruthy();
    expect(screen.getByTestId('scene-video-duration').props.children).toBe('0:21');
    expect(mockLastVideoViewProps.contentFit).toBe('contain');
    expect(mockLastVideoViewProps.nativeControls).toBe(false);

    // Responsive 16:9 uncropped sizing checks across 320px, 390px, and 1280px containers.
    await act(async () => {
      screen.getByTestId('scene-video-media-wrap').props.onLayout({
        nativeEvent: { layout: { width: 390, height: 520, x: 0, y: 0 } },
      });
    });
    const phoneFrameStyle = StyleSheet.flatten(screen.getByTestId('scene-video-frame').props.style);
    expect(phoneFrameStyle.width).toBe(390);
    expect(phoneFrameStyle.height).toBe(219);

    await act(async () => {
      screen.getByTestId('scene-video-media-wrap').props.onLayout({
        nativeEvent: { layout: { width: 320, height: 360, x: 0, y: 0 } },
      });
    });
    const narrowFrameStyle = StyleSheet.flatten(screen.getByTestId('scene-video-frame').props.style);
    expect(narrowFrameStyle.width).toBe(320);
    expect(narrowFrameStyle.height).toBe(180);

    await act(async () => {
      screen.getByTestId('scene-video-media-wrap').props.onLayout({
        nativeEvent: { layout: { width: 1280, height: 560, x: 0, y: 0 } },
      });
    });
    const desktopFrameStyle = StyleSheet.flatten(screen.getByTestId('scene-video-frame').props.style);
    expect(desktopFrameStyle.width).toBe(960);
    expect(desktopFrameStyle.height).toBe(540);

    const player = mockCreatedPlayers[mockCreatedPlayers.length - 1]!;
    expect(player.loop).toBe(true);
    expect(player.staysActiveInBackground).toBe(false);

    await waitFor(() => expect(player.play).toHaveBeenCalledTimes(1));

    // Emitting playToEnd must NEVER auto-advance to another item.
    await act(async () => {
      player.emit('playToEnd');
    });
    expect(onSelect).not.toHaveBeenCalled();

    // Time updates reflect tabular-nums current time & scrubber accessibility seek works.
    await act(async () => {
      player.emit('timeUpdate', { currentTime: 9.4 });
    });
    expect(screen.getByTestId('scene-video-current-time').props.children).toBe('0:09');

    await act(async () => {
      screen.getByTestId('scene-video-scrubber').props.onAccessibilityAction({
        nativeEvent: { actionName: 'increment' },
      });
    });
    expect(player.currentTime).toBeCloseTo(10.4, 1);

    await screen.unmount();
  });

  it('toggles play/pause via stage tap and controls, switches speed, and triggers fullscreen', async () => {
    const screen = await render(
      withSafeArea(
        <SceneVideo item={detailItem} items={sampleItems} onBack={jest.fn()} onSelect={jest.fn()} />,
      ),
    );

    const player = mockCreatedPlayers[mockCreatedPlayers.length - 1]!;
    await waitFor(() => expect(player.play).toHaveBeenCalledTimes(1));

    // Tap video stage to pause -> shows crisp center Play button & releases audio lease.
    await fireEvent.press(screen.getByTestId('scene-video-stage-tap'));
    expect(player.pause).toHaveBeenCalled();
    expect(screen.getByTestId('scene-video-center-play')).toBeTruthy();
    await waitFor(() => expect(audioSessionOrchestrator.getActiveOwner()).toBeUndefined());

    // Tap center play button to resume.
    player.play.mockClear();
    await fireEvent.press(screen.getByTestId('scene-video-center-play'));
    await waitFor(() => expect(player.play).toHaveBeenCalledTimes(1));
    expect(audioSessionOrchestrator.getActiveOwner()).toBe('study');

    // Open speed popover and switch to 1.25x.
    await fireEvent.press(screen.getByTestId('scene-video-speed-button'));
    expect(screen.getByTestId('scene-video-speed-menu')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('scene-video-speed-1.25'));
    expect(player.playbackRate).toBe(1.25);
    expect(screen.getByText('1.25×')).toBeTruthy();

    // Fullscreen toggle calls native VideoView.enterFullscreen.
    await fireEvent.press(screen.getByTestId('scene-video-fullscreen'));
    expect(mockEnterFullscreen).toHaveBeenCalledTimes(1);

    await screen.unmount();
  });

  it('switches items via Prev/Next buttons and light Directory BottomSheet without auto-advancing', async () => {
    const onSelect = jest.fn();
    const screen = await render(
      withSafeArea(
        <SceneVideo item={detailItem} items={sampleItems} onBack={jest.fn()} onSelect={onSelect} />,
      ),
    );

    const player = mockCreatedPlayers[mockCreatedPlayers.length - 1]!;
    await waitFor(() => expect(player.play).toHaveBeenCalledTimes(1));

    await fireEvent.press(screen.getByTestId('scene-video-prev'));
    expect(player.pause).toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith('scene-900-102');

    await fireEvent.press(screen.getByTestId('scene-video-next'));
    expect(onSelect).toHaveBeenCalledWith('scene-900-315');

    // Open Directory BottomSheet -> active item highlighted, tap selects item 1.
    await fireEvent.press(screen.getByTestId('scene-video-directory-button'));
    expect(screen.getByTestId('scene-video-directory-list')).toBeTruthy();
    expect(
      screen.getByTestId('scene-video-directory-item-scene-900-272').props.accessibilityState,
    ).toMatchObject({ selected: true });

    await fireEvent.press(screen.getByTestId('scene-video-directory-item-scene-900-102'));
    expect(onSelect).toHaveBeenLastCalledWith('scene-900-102');

    await screen.unmount();
  });

  it('pauses playback and releases audio lease immediately on onBack and on AppState background', async () => {
    const onBack = jest.fn();
    const screen = await render(
      withSafeArea(
        <SceneVideo item={detailItem} items={sampleItems} onBack={onBack} onSelect={jest.fn()} />,
      ),
    );

    const player = mockCreatedPlayers[mockCreatedPlayers.length - 1]!;
    await waitFor(() => expect(player.play).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(audioSessionOrchestrator.getActiveOwner()).toBe('study'));

    // App goes to background -> pauses automatically and releases lease.
    player.pause.mockClear();
    await act(async () => {
      Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'background' });
      for (const listener of appStateListeners) listener('background');
    });
    expect(player.pause).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(audioSessionOrchestrator.getActiveOwner()).toBeUndefined());

    // Return to foreground, resume playback, then press Back -> pauses before calling onBack.
    await act(async () => {
      Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
      for (const listener of appStateListeners) listener('active');
    });
    await fireEvent.press(screen.getByTestId('scene-video-play-toggle'));
    await waitFor(() => expect(player.playing).toBe(true));

    player.pause.mockClear();
    await fireEvent.press(screen.getByTestId('scene-video-back'));
    expect(player.pause).toHaveBeenCalledTimes(1);
    expect(onBack).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(audioSessionOrchestrator.getActiveOwner()).toBeUndefined());

    await screen.unmount();
  });

  it('integrates bidirectionally with AudioSessionOrchestrator (pauses Radio on play, pauses Video when another owner takes over)', async () => {
    const deactivateRadio = jest.fn(async () => undefined);
    const unregisterRadio = audioSessionOrchestrator.register('radio', {
      deactivate: deactivateRadio,
    });
    await audioSessionOrchestrator.acquire('radio', 'test-radio-playing');
    expect(audioSessionOrchestrator.getActiveOwner()).toBe('radio');

    const screen = await render(
      withSafeArea(
        <SceneVideo item={detailItem} items={sampleItems} onBack={jest.fn()} onSelect={jest.fn()} />,
      ),
    );

    const player = mockCreatedPlayers[mockCreatedPlayers.length - 1]!;
    await waitFor(() => expect(player.play).toHaveBeenCalledTimes(1));
    expect(deactivateRadio).toHaveBeenCalledTimes(1);
    expect(audioSessionOrchestrator.getActiveOwner()).toBe('study');

    // Another owner (Radio) re-acquires the audio session -> SceneVideo pauses immediately!
    player.pause.mockClear();
    await act(async () => {
      await audioSessionOrchestrator.acquire('radio', 'radio-resume');
    });
    expect(player.pause).toHaveBeenCalledTimes(1);
    expect(audioSessionOrchestrator.getActiveOwner()).toBe('radio');
    expect(screen.getByTestId('scene-video-center-play')).toBeTruthy();

    await screen.unmount();
    unregisterRadio();
  });

  it('renders graceful missing-media fallback while keeping onSelect and onBack 100% functional, and supports error retry', async () => {
    const onSelect = jest.fn();
    const onBack = jest.fn();
    const missingMediaItem: Detail = { ...sampleItems[1], media: undefined };

    const screen = await render(
      withSafeArea(
        <SceneVideo item={missingMediaItem} items={sampleItems} onBack={onBack} onSelect={onSelect} />,
      ),
    );

    expect(screen.getByTestId('scene-video-error')).toBeTruthy();
    expect(screen.getByText('视频暂未就绪')).toBeTruthy();
    expect(screen.queryByTestId('scene-video-view')).toBeNull();
    expect(mockCreatedPlayers[mockCreatedPlayers.length - 1]!.play).not.toHaveBeenCalled();

    // Navigation & Back stay 100% functional when media is missing.
    await fireEvent.press(screen.getByTestId('scene-video-next'));
    expect(onSelect).toHaveBeenCalledWith('scene-900-315');

    await fireEvent.press(screen.getByTestId('scene-video-directory-button'));
    await fireEvent.press(screen.getByTestId('scene-video-directory-item-scene-900-102'));
    expect(onSelect).toHaveBeenCalledWith('scene-900-102');

    await fireEvent.press(screen.getByTestId('scene-video-back'));
    expect(onBack).toHaveBeenCalledTimes(1);

    // Rerender with valid media, simulate playback error, then retry cleanly.
    await screen.rerender(
      withSafeArea(
        <SceneVideo item={detailItem} items={sampleItems} onBack={onBack} onSelect={onSelect} />,
      ),
    );
    const activePlayer = mockCreatedPlayers[mockCreatedPlayers.length - 1]!;
    await waitFor(() => expect(activePlayer.play).toHaveBeenCalled());

    await act(async () => {
      activePlayer.emit('statusChange', { status: 'error', error: { message: 'network_lost' } });
    });
    expect(screen.getByTestId('scene-video-error')).toBeTruthy();
    expect(screen.getByText('视频暂不可用')).toBeTruthy();

    activePlayer.play.mockClear();
    await fireEvent.press(screen.getByTestId('scene-video-retry'));
    await waitFor(() => expect(activePlayer.replaceAsync).toHaveBeenCalledWith(detailItem.media));
    await waitFor(() => expect(activePlayer.play).toHaveBeenCalledTimes(1));

    await screen.unmount();
  });

  it('waits for real progress, renews a stalled source once, then offers manual retry', async () => {
    jest.useFakeTimers();
    try {
      const refresh = jest.fn(async () => 'https://example.test/renewed.mp4');
      const screen = await render(withSafeArea(
        <SceneVideo item={detailItem} items={sampleItems} onBack={jest.fn()} onSelect={jest.fn()} refreshMedia={refresh} />,
      ));
      const player = mockCreatedPlayers[mockCreatedPlayers.length - 1]!;
      await act(async () => { jest.advanceTimersByTime(550); });
      expect(screen.getByTestId('scene-video-loading')).toBeTruthy();
      await act(async () => { player.emit('timeUpdate', { currentTime: 4 }); });
      expect(screen.queryByTestId('scene-video-loading')).toBeNull();
      await act(async () => { jest.advanceTimersByTime(9600); });
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(player.replaceAsync).toHaveBeenCalledWith('https://example.test/renewed.mp4');
      expect(player.currentTime).toBe(4);
      await act(async () => { jest.advanceTimersByTime(17500); });
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('scene-video-retry')).toBeTruthy();
      await screen.unmount();
    } finally { jest.useRealTimers(); }
  });
});
