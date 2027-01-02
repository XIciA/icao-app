import { isWideLayout } from '@/components/platform/adaptive-layout';
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  type AppStateStatus,
  Easing,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText, BottomSheet } from '@/components/ui';
import {
  AlertCircle,
  AudioLines,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Pause,
  Play,
  Repeat1,
  RotateCcw,
  X,
} from '@/components/ui/icons';
import { audioSessionOrchestrator, type AudioLease } from '@/platform/audio';
import Storage from '@/platform/storage';
import { colors, radii } from '@/theme';

import type { Detail, Resource } from './catalog';
import { formatPlaybackRate, formatReaderTime } from './ui/helpers';

export type SceneVideoProps = {
  item: Detail;
  items: Resource[];
  onSelect: (id: string) => void;
  onBack: () => void;
  refreshMedia?: (signal: AbortSignal) => Promise<string | undefined>;
};

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5] as const;
const SPEED_STORAGE_KEY = 'icao.discovery.video.speed.v1';
const SWIPE_MIN_Y = 56;
const SWIPE_FLICK_MIN_Y = 36;
const SWIPE_FLICK_MIN_VY = 0.45;
const SWIPE_RATIO = 1.4;
const THUMB_SIZE = 14;
const CINEMA_IDLE_MS = 2_000;
const BUFFERING_DELAY_MS = 220;
const DIRECTORY_ROW_ESTIMATED_HEIGHT = 64;

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  mozFullScreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  mozCancelFullScreen?: () => Promise<void> | void;
  msExitFullscreen?: () => Promise<void> | void;
};

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
  mozRequestFullScreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
};

type NavigatorWithActivation = Navigator & {
  userActivation?: {
    hasBeenActive?: boolean;
  };
};

function getWebFullscreenElement(): Element | null {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  const doc = document as FullscreenDocument;
  return (
    doc.fullscreenElement ??
    doc.webkitFullscreenElement ??
    doc.mozFullScreenElement ??
    doc.msFullscreenElement ??
    null
  );
}

function exitWebFullscreen(): Promise<void> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return Promise.resolve();
  if (!getWebFullscreenElement()) return Promise.resolve();
  const doc = document as FullscreenDocument;
  const exitFn =
    doc.exitFullscreen ??
    doc.webkitExitFullscreen ??
    doc.mozCancelFullScreen ??
    doc.msExitFullscreen;
  if (typeof exitFn !== 'function') return Promise.resolve();
  try {
    return Promise.resolve(exitFn.call(doc)).catch(() => undefined);
  } catch {
    return Promise.resolve();
  }
}

function normalizeSpeed(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 1;
  for (const option of SPEED_OPTIONS) {
    if (Math.abs(option - num) < 0.01) return option;
  }
  return 1;
}

function safePositiveDuration(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function parseSentenceMeta(
  entry: Pick<Resource, 'subtitle' | 'intro'>,
  fallbackIndex: number,
): { badge: string; detailSubtitle?: string } {
  const rawSub = entry.subtitle?.trim() ?? '';
  const rawIntro = entry.intro?.trim() ?? '';
  const match = rawSub.match(/^(第\s*\d+\s*句)(?:\s*[·•|/]\s*(.*))?$/);
  if (match) {
    const badge = match[1].replace(/\s+/g, ' ').trim();
    const rest = match[2]?.trim() ?? '';
    const detail = [rest, rawIntro].filter(Boolean).join(' · ') || undefined;
    return { badge, detailSubtitle: detail };
  }
  const badge = `第 ${Math.max(1, fallbackIndex + 1)} 句`;
  const detail = [rawSub, rawIntro].filter(Boolean).join(' · ') || undefined;
  return { badge, detailSubtitle: detail };
}

function MenuListIcon({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <Svg fill="none" height={size} viewBox="0 0 24 24" width={size}>
      <Path
        d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"
        stroke={color}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.9}
      />
    </Svg>
  );
}

function FullscreenToggleIcon({
  active,
  color,
  size = 17,
}: {
  active: boolean;
  color: string;
  size?: number;
}) {
  return (
    <Svg fill="none" height={size} viewBox="0 0 24 24" width={size}>
      {active ? (
        <Path
          d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"
          stroke={color}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={1.85}
        />
      ) : (
        <Path
          d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"
          stroke={color}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={1.85}
        />
      )}
    </Svg>
  );
}

export function SceneVideo({ item, items, onSelect, onBack, refreshMedia }: SceneVideoProps) {
  const insets = useSafeAreaInsets();
  const { width: viewportWidth, height: viewportHeight } = useAppViewportDimensions();

  const mediaUrl = typeof item.media === 'string' && item.media.trim().length > 0
    ? item.media.trim()
    : null;
  const coverUrl = typeof item.cover === 'string' && item.cover.trim().length > 0
    ? item.cover.trim()
    : null;

  const list = useMemo<Resource[]>(() => (items.length > 0 ? items : [item]), [item, items]);
  const currentIndex = useMemo(() => {
    const found = list.findIndex((entry) => entry.id === item.id);
    return found >= 0 ? found : list.length === 1 && items.length === 0 ? 0 : -1;
  }, [item.id, items.length, list]);

  const totalCount = list.length;
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < totalCount - 1;
  const prevItem = hasPrev ? list[currentIndex - 1] : undefined;
  const nextItem = hasNext ? list[currentIndex + 1] : undefined;

  const isWide = isWideLayout(viewportWidth);
  const isNarrow = viewportWidth <= 365;
  const isShortLandscape = viewportWidth > viewportHeight && viewportHeight <= 520;

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [hasError, setHasError] = useState(!mediaUrl);
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(() => safePositiveDuration(item.duration));
  const [speed, setSpeed] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsIdle, setControlsIdle] = useState(false);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [hudIcon, setHudIcon] = useState<'play' | 'pause' | null>(null);
  const [stageLayout, setStageLayout] = useState({ width: 0, height: 0 });
  const [trackWidth, setTrackWidth] = useState(0);
  const [scrubTime, setScrubTime] = useState<number | null>(null);

  const isCinema = isShortLandscape || isFullscreen;

  const stageRef = useRef<View>(null);
  const videoViewRef = useRef<VideoView>(null);
  const trackViewRef = useRef<View>(null);
  const trackWidthRef = useRef(0);
  const trackPageXRef = useRef(0);

  const unmountedRef = useRef(false);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const audioLeaseRef = useRef<AudioLease | undefined>(undefined);
  const playGenerationRef = useRef(0);
  const wantsPlayingRef = useRef(false);
  const progressAt = useRef(0);
  const position = useRef(0);
  const retried = useRef(false);
  const refreshing = useRef<AbortController | null>(null);
  const isPlayingRef = useRef(false);
  const hasErrorRef = useRef(!mediaUrl);
  const speedRef = useRef(speed);
  const durationRef = useRef(duration);
  const isScrubbingRef = useRef(false);
  const scrubTimeRef = useRef<number | null>(null);
  const dirOpenRef = useRef(false);
  const speedOpenRef = useRef(false);
  const isFullscreenRef = useRef(false);
  const isCinemaRef = useRef(isCinema);
  const lastSwipeAtRef = useRef(0);
  const switchDirectionRef = useRef<-1 | 0 | 1>(0);
  const hasUserInteractedRef = useRef(false);
  const mediaUrlRef = useRef(mediaUrl);

  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bufferTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dragY = useRef(new Animated.Value(0)).current;
  const hudOpacity = useRef(new Animated.Value(0)).current;

  isPlayingRef.current = isPlaying;
  hasErrorRef.current = hasError;
  speedRef.current = speed;
  durationRef.current = duration;
  dirOpenRef.current = directoryOpen;
  speedOpenRef.current = speedOpen;
  isFullscreenRef.current = isFullscreen;
  isCinemaRef.current = isCinema;
  mediaUrlRef.current = mediaUrl;

  const configurePlayer = useCallback((target: VideoPlayer) => {
    try {
      target.loop = true;
    } catch {
      // Ignore read-only mock properties.
    }
    try {
      target.staysActiveInBackground = false;
    } catch {
      // Ignore unsupported platforms.
    }
    try {
      target.showNowPlayingNotification = false;
    } catch {
      // Ignore unsupported platforms.
    }
    try {
      target.preservesPitch = true;
    } catch {
      // Ignore unsupported platforms.
    }
    try {
      target.playbackRate = speedRef.current;
    } catch {
      // Ignore unsupported platforms.
    }
    try {
      target.timeUpdateEventInterval = 0.25;
    } catch {
      // Ignore unsupported platforms.
    }
  }, []);

  const player = useVideoPlayer(mediaUrl, configurePlayer);
  const playerRef = useRef<VideoPlayer>(player);
  playerRef.current = player;

  const clearTimer = useCallback((ref: { current: ReturnType<typeof setTimeout> | null }) => {
    if (ref.current !== null) {
      clearTimeout(ref.current);
      ref.current = null;
    }
  }, []);

  const showToast = useCallback((message: string) => {
    if (unmountedRef.current) return;
    clearTimer(toastTimerRef);
    setToastMessage(message);
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      if (!unmountedRef.current) setToastMessage(null);
    }, 1_800);
  }, [clearTimer]);

  const flashHud = useCallback((icon: 'play' | 'pause') => {
    if (unmountedRef.current || hasErrorRef.current) return;
    clearTimer(hudTimerRef);
    setHudIcon(icon);
    hudOpacity.setValue(1);
    Animated.timing(hudOpacity, {
      toValue: 0,
      duration: 420,
      easing: Easing.out(Easing.quad),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
    hudTimerRef.current = setTimeout(() => {
      hudTimerRef.current = null;
      if (!unmountedRef.current) setHudIcon(null);
    }, 440);
  }, [clearTimer, hudOpacity]);

  const clearBuffering = useCallback(() => {
    clearTimer(bufferTimerRef);
    setIsBuffering(false);
  }, [clearTimer]);

  const scheduleBuffering = useCallback(() => {
    if (hasErrorRef.current || bufferTimerRef.current !== null) return;
    bufferTimerRef.current = setTimeout(() => {
      bufferTimerRef.current = null;
      if (!unmountedRef.current && !hasErrorRef.current && wantsPlayingRef.current) {
        setIsBuffering(true);
      }
    }, BUFFERING_DELAY_MS);
  }, []);

  const resetCinemaIdleTimer = useCallback(() => {
    clearTimer(idleTimerRef);
    setControlsIdle(false);
    if (!isCinemaRef.current || !isPlayingRef.current || hasErrorRef.current) return;
    idleTimerRef.current = setTimeout(() => {
      idleTimerRef.current = null;
      if (
        unmountedRef.current ||
        !isCinemaRef.current ||
        !isPlayingRef.current ||
        isScrubbingRef.current ||
        dirOpenRef.current ||
        speedOpenRef.current
      ) {
        return;
      }
      setControlsIdle(true);
    }, CINEMA_IDLE_MS);
  }, [clearTimer]);

  useEffect(() => {
    resetCinemaIdleTimer();
  }, [isCinema, isPlaying, directoryOpen, speedOpen, hasError, scrubTime, resetCinemaIdleTimer]);

  const safePausePlayer = useCallback((target: VideoPlayer = playerRef.current) => {
    try {
      target.pause();
    } catch {
      // Ignore already released players.
    }
  }, []);

  const safePlayPlayer = useCallback((target: VideoPlayer = playerRef.current) => {
    try {
      target.loop = true;
      target.playbackRate = speedRef.current;
      target.play();
      return true;
    } catch {
      return false;
    }
  }, []);

  const releaseAudioLease = useCallback(async (lease = audioLeaseRef.current) => {
    if (!lease) return;
    if (audioLeaseRef.current?.token === lease.token) {
      audioLeaseRef.current = undefined;
    }
    await audioSessionOrchestrator.release(lease).catch(() => undefined);
  }, []);

  const pauseAndRelease = useCallback(
    (targetPlayer: VideoPlayer = playerRef.current) => {
      playGenerationRef.current += 1;
      wantsPlayingRef.current = false;
      refreshing.current?.abort();
      refreshing.current = null;
      clearBuffering();
      safePausePlayer(targetPlayer);
      if (!unmountedRef.current) {
        setIsPlaying(false);
      }
      const heldLease = audioLeaseRef.current;
      audioLeaseRef.current = undefined;
      if (heldLease) {
        void audioSessionOrchestrator.release(heldLease).catch(() => undefined);
      }
    },
    [clearBuffering, safePausePlayer],
  );

  const isForegroundActive = useCallback(() => {
    if (appStateRef.current !== 'active') return false;
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      if (document.hidden || document.visibilityState === 'hidden') return false;
    }
    return true;
  }, []);

  const startPlayback = useCallback(
    (reason: string, fromUserGesture: boolean) => {
      if (unmountedRef.current || !mediaUrlRef.current || hasErrorRef.current) return;
      if (!isForegroundActive()) return;
      if (fromUserGesture) {
        hasUserInteractedRef.current = true;
      }

      const targetPlayer = playerRef.current;
      const generation = ++playGenerationRef.current;
      wantsPlayingRef.current = true;
      progressAt.current = Date.now();
      scheduleBuffering();

      if (Platform.OS === 'web') {
        if (audioSessionOrchestrator.getActiveOwner?.() === 'recording') {
          wantsPlayingRef.current = false;
          clearBuffering();
          setIsPlaying(false);
          showToast('正在录音，暂无法播放视频');
          return;
        }
        const leasePromise = audioSessionOrchestrator.acquire('study', reason);
        if (!safePlayPlayer(targetPlayer)) {
          wantsPlayingRef.current = false;
          clearBuffering();
          setIsPlaying(false);
          void leasePromise.then((lease) => releaseAudioLease(lease), () => undefined);
          return;
        }
        void leasePromise.then(
          async (lease) => {
            if (
              unmountedRef.current ||
              generation !== playGenerationRef.current ||
              !isForegroundActive() ||
              playerRef.current !== targetPlayer
            ) {
              safePausePlayer(targetPlayer);
              await audioSessionOrchestrator.release(lease).catch(() => undefined);
              return;
            }
            audioLeaseRef.current = lease;
          },
          () => {
            if (unmountedRef.current || generation !== playGenerationRef.current) return;
            wantsPlayingRef.current = false;
            clearBuffering();
            safePausePlayer(targetPlayer);
            setIsPlaying(false);
            showToast('当前音频通道被占用，请稍后再试');
          },
        );
        return;
      }

      void (async () => {
        let lease: AudioLease | undefined;
        try {
          lease = await audioSessionOrchestrator.acquire('study', reason);
          if (
            unmountedRef.current ||
            generation !== playGenerationRef.current ||
            !isForegroundActive() ||
            playerRef.current !== targetPlayer
          ) {
            await audioSessionOrchestrator.release(lease).catch(() => undefined);
            return;
          }
          audioLeaseRef.current = lease;
          if (!safePlayPlayer(targetPlayer)) {
            throw new Error('scene_video_play_failed');
          }
        } catch (error) {
          if (lease) {
            await releaseAudioLease(lease);
          }
          if (!unmountedRef.current && generation === playGenerationRef.current) {
            wantsPlayingRef.current = false;
            clearBuffering();
            setIsPlaying(false);
            const code =
              typeof error === 'object' && error !== null && 'code' in error
                ? String((error as { code?: unknown }).code)
                : '';
            if (code === 'recording_exclusive') {
              showToast('正在录音，暂无法播放视频');
            }
          }
        }
      })();
    },
    [isForegroundActive, releaseAudioLease, safePausePlayer, safePlayPlayer, showToast, scheduleBuffering, clearBuffering],
  );

  // Load persisted playback rate once.
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const stored = await Storage.getItem(SPEED_STORAGE_KEY);
        if (!active || !stored) return;
        const nextRate = normalizeSpeed(stored);
        speedRef.current = nextRate;
        setSpeed(nextRate);
        try {
          playerRef.current.playbackRate = nextRate;
        } catch {
          // Ignore unsupported platform/mock.
        }
      } catch {
        // Unreadable preference falls back to 1.0x.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Register with the global AudioSessionOrchestrator so other audio owners can cleanly pause video.
  useEffect(() => {
    return audioSessionOrchestrator.register('study', {
      deactivate: async () => {
        playGenerationRef.current += 1;
        wantsPlayingRef.current = false;
        refreshing.current?.abort();
        refreshing.current = null;
        audioLeaseRef.current = undefined;
        clearBuffering();
        safePausePlayer(playerRef.current);
        if (!unmountedRef.current) {
          setIsPlaying(false);
        }
      },
    });
  }, [clearBuffering, safePausePlayer]);

  // Configure player, subscribe to expo-video events, and sync item transitions.
  useEffect(() => {
    configurePlayer(player);
    setHasError(!mediaUrl);
    hasErrorRef.current = !mediaUrl;
    setHasFirstFrame(false);
    position.current = 0;
    retried.current = false;
    setIsPlaying(false);
    setCurrentTime(0);
    setScrubTime(null);
    scrubTimeRef.current = null;
    isScrubbingRef.current = false;
    const fallbackDuration = safePositiveDuration(item.duration);
    setDuration(fallbackDuration);
    durationRef.current = fallbackDuration;
    clearBuffering();

    if (switchDirectionRef.current !== 0) {
      const startOffset = switchDirectionRef.current > 0 ? 22 : -22;
      switchDirectionRef.current = 0;
      dragY.setValue(startOffset);
      Animated.timing(dragY, {
        toValue: 0,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
      }).start();
    } else {
      dragY.setValue(0);
    }

    const syncDurationFromPlayer = (candidate?: number) => {
      const next = safePositiveDuration(candidate) || safePositiveDuration(player.duration);
      if (next > 0) {
        durationRef.current = next;
        setDuration(next);
      }
    };

    const subscriptions: { remove?: () => void }[] = [];
    if (typeof player.addListener === 'function') {
      subscriptions.push(
        player.addListener('playingChange', (payload) => {
          if (unmountedRef.current || playerRef.current !== player) return;
          const playing = Boolean(payload?.isPlaying);
          // AVPlayer can report "playing" while waiting for the first frame.
          // A moving timebase, not a successful play() call, confirms playback.
          if (!playing) {
            setIsPlaying(false);
            if (wantsPlayingRef.current) scheduleBuffering();
          } else if (wantsPlayingRef.current) {
            syncDurationFromPlayer();
          } else {
            safePausePlayer(player);
          }
        }),
      );

      subscriptions.push(
        player.addListener('statusChange', (payload) => {
          if (unmountedRef.current || playerRef.current !== player) return;
          const nextStatus = payload?.status;
          if (nextStatus === 'error') {
            clearBuffering();
            hasErrorRef.current = true;
            setHasError(true);
            pauseAndRelease(player);
            return;
          }
          if (nextStatus === 'loading') {
            if (wantsPlayingRef.current) scheduleBuffering();
            return;
          }
          if (nextStatus === 'readyToPlay') {
            syncDurationFromPlayer();
          }
        }),
      );

      subscriptions.push(
        player.addListener('sourceLoad', (payload) => {
          if (unmountedRef.current || playerRef.current !== player) return;
          syncDurationFromPlayer(payload?.duration);
        }),
      );

      subscriptions.push(
        player.addListener('timeUpdate', (payload) => {
          if (unmountedRef.current || playerRef.current !== player || isScrubbingRef.current) return;
          const nextTime =
            typeof payload?.currentTime === 'number' && Number.isFinite(payload.currentTime)
              ? Math.max(0, payload.currentTime)
              : 0;
          syncDurationFromPlayer();
          if (refreshing.current || hasErrorRef.current) return;
          if (wantsPlayingRef.current && Math.abs(nextTime - position.current) > 0.001) {
            progressAt.current = Date.now();
            clearBuffering();
            setIsPlaying(true);
          }
          position.current = nextTime;
          setCurrentTime(nextTime);
        }),
      );

      subscriptions.push(
        player.addListener('playbackRateChange', (payload) => {
          if (unmountedRef.current || playerRef.current !== player) return;
          const rate = payload?.playbackRate;
          if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) {
            const matched = normalizeSpeed(rate);
            speedRef.current = matched;
            setSpeed(matched);
          }
        }),
      );

      // Auto-loop safety fallback: NEVER auto-advance to the next video.
      subscriptions.push(
        player.addListener('playToEnd', () => {
          if (unmountedRef.current || playerRef.current !== player || hasErrorRef.current) return;
          if (wantsPlayingRef.current && !player.playing) {
            try {
              player.currentTime = 0;
              player.loop = true;
              player.play();
            } catch {
              // Ignore if player already looped natively.
            }
          }
        }),
      );
    }

    if (!mediaUrl) {
      pauseAndRelease(player);
    } else if (isForegroundActive()) {
      const webUserActive =
        Platform.OS !== 'web' ||
        hasUserInteractedRef.current ||
        typeof navigator === 'undefined' ||
        !('userActivation' in navigator) ||
        Boolean((navigator as NavigatorWithActivation).userActivation?.hasBeenActive);
      if (webUserActive) {
        startPlayback('scene-video-auto', false);
      } else {
        setIsPlaying(false);
      }
    }

    return () => {
      pauseAndRelease(player);
      for (const sub of subscriptions) {
        try {
          sub?.remove?.();
        } catch {
          // Ignore teardown errors.
        }
      }
      try {
        player.pause();
      } catch {
        // Ignore already released players.
      }
      try {
        player.timeUpdateEventInterval = 0;
      } catch {
        // Ignore already released players.
      }
    };
  }, [
    clearBuffering,
    configurePlayer,
    dragY,
    isForegroundActive,
    item.duration,
    item.id,
    mediaUrl,
    pauseAndRelease,
    player,
    scheduleBuffering,
    safePausePlayer,
    startPlayback,
  ]);

  // Pause automatically when the app enters background / inactive state.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      appStateRef.current = nextState;
      if (nextState !== 'active') {
        pauseAndRelease(playerRef.current);
      }
    });
    return () => {
      subscription.remove();
    };
  }, [pauseAndRelease]);

  // Pause automatically when Web tab becomes hidden or unloads; keep Web fullscreen state synced.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const handleVisibility = () => {
      if (document.hidden || document.visibilityState === 'hidden') {
        pauseAndRelease(playerRef.current);
      }
    };
    const handlePageHide = () => {
      pauseAndRelease(playerRef.current);
    };
    const handleFullscreenChange = () => {
      if (unmountedRef.current) return;
      setIsFullscreen(Boolean(getWebFullscreenElement()));
    };
    const handlePointerWake = () => {
      if (isCinemaRef.current) {
        resetCinemaIdleTimer();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', handlePageHide);
      window.addEventListener('pointermove', handlePointerWake, { passive: true });
    }
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', handlePageHide);
        window.removeEventListener('pointermove', handlePointerWake);
      }
    };
  }, [pauseAndRelease, resetCinemaIdleTimer]);

  // Final cleanup on unmount.
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      clearTimer(idleTimerRef);
      clearTimer(bufferTimerRef);
      clearTimer(toastTimerRef);
      clearTimer(hudTimerRef);
      pauseAndRelease(playerRef.current);
      void exitWebFullscreen();
    };
  }, [clearTimer, pauseAndRelease]);

  const handleBack = useCallback(() => {
    setSpeedOpen(false);
    setDirectoryOpen(false);
    pauseAndRelease(playerRef.current);
    void exitWebFullscreen();
    onBack();
  }, [onBack, pauseAndRelease]);

  const selectVideoById = useCallback(
    (targetId: string, direction: -1 | 0 | 1) => {
      hasUserInteractedRef.current = true;
      setSpeedOpen(false);
      setDirectoryOpen(false);
      if (targetId === item.id) {
        if (!isPlayingRef.current && mediaUrlRef.current && !hasErrorRef.current) {
          startPlayback('scene-video-replay', true);
        }
        return;
      }
      switchDirectionRef.current = direction;
      pauseAndRelease(playerRef.current);
      onSelect(targetId);
    },
    [item.id, onSelect, pauseAndRelease, startPlayback],
  );

  const handlePrev = useCallback(() => {
    hasUserInteractedRef.current = true;
    resetCinemaIdleTimer();
    if (!prevItem) {
      showToast('已是第一条');
      return;
    }
    selectVideoById(prevItem.id, -1);
  }, [prevItem, resetCinemaIdleTimer, selectVideoById, showToast]);

  const handleNext = useCallback(() => {
    hasUserInteractedRef.current = true;
    resetCinemaIdleTimer();
    if (!nextItem) {
      showToast('已是最后一条');
      return;
    }
    selectVideoById(nextItem.id, 1);
  }, [nextItem, resetCinemaIdleTimer, selectVideoById, showToast]);

  const failPlayback = useCallback(() => {
    hasErrorRef.current = true;
    setHasError(true);
    pauseAndRelease();
  }, [pauseAndRelease]);

  const reloadVideo = useCallback((manual: boolean) => {
    const original = mediaUrlRef.current;
    if (!original || !isForegroundActive() || refreshing.current) return;
    if (manual) {
      hasUserInteractedRef.current = true;
      resetCinemaIdleTimer();
    }
    pauseAndRelease();
    const target = playerRef.current;
    const savedPosition = position.current;
    const controller = new AbortController();
    refreshing.current = controller;
    const generation = playGenerationRef.current;
    const current = () => !controller.signal.aborted && !unmountedRef.current &&
      playerRef.current === target && generation === playGenerationRef.current && isForegroundActive();
    retried.current = true;
    wantsPlayingRef.current = true;
    progressAt.current = Date.now();
    hasErrorRef.current = false;
    setHasError(false);
    setIsBuffering(true);
    void (async () => {
      try {
        const url = refreshMedia && /^https?:/i.test(original)
          ? await refreshMedia(controller.signal) : original;
        if (!current()) return;
        if (!url) throw new Error('scene_video_unavailable');
        if (typeof target.replaceAsync === 'function') await target.replaceAsync(url);
        else target.replace(url);
        if (!current()) return;
        configurePlayer(target);
        if (savedPosition > 0 && savedPosition < durationRef.current - 0.25) target.currentTime = savedPosition;
        refreshing.current = null;
        startPlayback('scene-video-retry', manual);
      } catch {
        if (current()) failPlayback();
      }
    })();
  }, [configurePlayer, failPlayback, isForegroundActive, pauseAndRelease, refreshMedia, resetCinemaIdleTimer, startPlayback]);
  const handleRetry = useCallback(() => reloadVideo(true), [reloadVideo]);

  useEffect(() => {
    if (!mediaUrl) return;
    const timer = setInterval(() => {
      if (!wantsPlayingRef.current || !isForegroundActive() || unmountedRef.current) return;
      if (isScrubbingRef.current) { progressAt.current = Date.now(); return; }
      const stalled = Date.now() - progressAt.current;
      if (stalled >= 9000) {
        if (retried.current) failPlayback();
        else reloadVideo(false);
      } else if (stalled >= 1200) {
        setIsPlaying(false);
        setIsBuffering(true);
      }
    }, 500);
    return () => clearInterval(timer);
  }, [failPlayback, isForegroundActive, mediaUrl, reloadVideo]);

  const togglePlay = useCallback(
    (withHud: boolean) => {
      hasUserInteractedRef.current = true;
      resetCinemaIdleTimer();
      if (hasErrorRef.current) {
        if (mediaUrlRef.current) {
          handleRetry();
        } else {
          showToast('当前视频暂未就绪');
        }
        return;
      }
      if (wantsPlayingRef.current) {
        pauseAndRelease(playerRef.current);
        if (withHud) flashHud('pause');
      } else {
        if (withHud) flashHud('play');
        startPlayback('scene-video-play', true);
      }
    },
    [flashHud, handleRetry, pauseAndRelease, resetCinemaIdleTimer, showToast, startPlayback],
  );

  const handleApplySpeed = useCallback(
    (nextRate: number) => {
      const normalized = normalizeSpeed(nextRate);
      speedRef.current = normalized;
      setSpeed(normalized);
      setSpeedOpen(false);
      resetCinemaIdleTimer();
      try {
        playerRef.current.playbackRate = normalized;
      } catch {
        // Ignore unsupported platform/mock.
      }
      void Storage.setItem(SPEED_STORAGE_KEY, String(normalized)).catch(() => undefined);
      showToast(`倍速已切换为 ${formatPlaybackRate(normalized)}`);
    },
    [resetCinemaIdleTimer, showToast],
  );

  const toggleFullscreen = useCallback(() => {
    hasUserInteractedRef.current = true;
    resetCinemaIdleTimer();
    setSpeedOpen(false);

    if (Platform.OS === 'web') {
      if (getWebFullscreenElement()) {
        void exitWebFullscreen();
        return;
      }
      const stageNode = stageRef.current as unknown as FullscreenElement | null;
      const requestFs =
        stageNode?.requestFullscreen ??
        stageNode?.webkitRequestFullscreen ??
        stageNode?.mozRequestFullScreen ??
        stageNode?.msRequestFullscreen;

      if (typeof requestFs === 'function' && stageNode) {
        try {
          const promise = requestFs.call(stageNode);
          if (promise && typeof promise.catch === 'function') {
            promise.catch(() => {
              const fallback = videoViewRef.current?.enterFullscreen?.();
              if (fallback && typeof fallback.catch === 'function') {
                fallback.catch(() => showToast('当前浏览器暂不支持全屏'));
              } else {
                showToast('当前浏览器暂不支持全屏');
              }
            });
          }
          return;
        } catch {
          // Fall through to VideoView native fullscreen.
        }
      }

      if (typeof videoViewRef.current?.enterFullscreen === 'function') {
        void videoViewRef.current.enterFullscreen().catch(() => {
          showToast('当前浏览器暂不支持全屏');
        });
        return;
      }
      showToast('当前浏览器暂不支持全屏');
      return;
    }

    if (isFullscreenRef.current) {
      void videoViewRef.current?.exitFullscreen?.().catch(() => undefined);
    } else {
      void videoViewRef.current?.enterFullscreen?.().catch(() => {
        showToast('当前设备暂不支持全屏');
      });
    }
  }, [resetCinemaIdleTimer, showToast]);

  const handleOpenDirectory = useCallback(() => {
    hasUserInteractedRef.current = true;
    setSpeedOpen(false);
    resetCinemaIdleTimer();
    if (Platform.OS === 'web' && getWebFullscreenElement()) {
      void exitWebFullscreen().finally(() => {
        if (!unmountedRef.current) setDirectoryOpen(true);
      });
      return;
    }
    setDirectoryOpen(true);
  }, [resetCinemaIdleTimer]);

  // Desktop Web keyboard shortcuts: ArrowUp, ArrowDown, Space, Escape, F.
  const keyboardHandlersRef = useRef({
    handlePrev,
    handleNext,
    togglePlay,
    handleBack,
    toggleFullscreen,
  });
  keyboardHandlersRef.current = {
    handlePrev,
    handleNext,
    togglePlay,
    handleBack,
    toggleFullscreen,
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (unmountedRef.current || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() ?? '';
      if (tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (tag === 'INPUT' && (target as HTMLInputElement).type !== 'range') return;

      if (event.key === 'Escape') {
        if (speedOpenRef.current) {
          event.preventDefault();
          setSpeedOpen(false);
          return;
        }
        if (dirOpenRef.current) {
          // BottomSheet handles Escape via AppModal; avoid propagating to onBack.
          return;
        }
        if (getWebFullscreenElement()) {
          event.preventDefault();
          void exitWebFullscreen();
          return;
        }
        event.preventDefault();
        keyboardHandlersRef.current.handleBack();
        return;
      }

      if (dirOpenRef.current || speedOpenRef.current) return;

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        keyboardHandlersRef.current.handlePrev();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        keyboardHandlersRef.current.handleNext();
      } else if (event.key === ' ' || event.key === 'Spacebar') {
        if (tag === 'BUTTON' || tag === 'A') return;
        event.preventDefault();
        keyboardHandlersRef.current.togglePlay(true);
      } else if (event.key === 'f' || event.key === 'F') {
        if (tag === 'INPUT') return;
        event.preventDefault();
        keyboardHandlersRef.current.toggleFullscreen();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Scrubber layout & PanResponder (strictly isolated from vertical swipe gesture).
  const measureTrack = useCallback(() => {
    trackViewRef.current?.measureInWindow((x, _y, measuredWidth) => {
      if (Number.isFinite(x)) trackPageXRef.current = x;
      if (Number.isFinite(measuredWidth) && measuredWidth > 0) {
        trackWidthRef.current = measuredWidth;
        setTrackWidth(measuredWidth);
      }
    });
  }, []);

  const handleTrackLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextWidth = event.nativeEvent.layout.width;
      if (Number.isFinite(nextWidth) && nextWidth > 0) {
        trackWidthRef.current = nextWidth;
        setTrackWidth(nextWidth);
      }
      measureTrack();
    },
    [measureTrack],
  );

  const computeTimeFromEvent = useCallback((event: GestureResponderEvent, fallbackPageX?: number) => {
    const w = trackWidthRef.current;
    const dur = durationRef.current;
    if (w <= 0 || dur <= 0) return 0;
    const pageX = fallbackPageX ?? event.nativeEvent.pageX;
    const localX =
      typeof pageX === 'number' && Number.isFinite(pageX) && trackPageXRef.current > 0
        ? pageX - trackPageXRef.current
        : event.nativeEvent.locationX;
    const ratio = Math.max(0, Math.min(1, localX / w));
    return ratio * dur;
  }, []);

  const commitSeek = useCallback(
    (seconds: number) => {
      const dur = durationRef.current;
      const clamped = dur > 0 ? Math.max(0, Math.min(dur, seconds)) : Math.max(0, seconds);
      setCurrentTime(clamped);
      try {
        playerRef.current.currentTime = clamped;
      } catch {
        // Ignore seek errors before metadata loads.
      }
      resetCinemaIdleTimer();
    },
    [resetCinemaIdleTimer],
  );

  const scrubberDisabled = hasError || !mediaUrl || duration <= 0;
  const scrubberDisabledRef = useRef(scrubberDisabled);
  scrubberDisabledRef.current = scrubberDisabled;

  const scrubberPan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !scrubberDisabledRef.current,
        onMoveShouldSetPanResponder: () => !scrubberDisabledRef.current,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (event) => {
          if (scrubberDisabledRef.current) return;
          hasUserInteractedRef.current = true;
          isScrubbingRef.current = true;
          setControlsIdle(false);
          measureTrack();
          const target = computeTimeFromEvent(event);
          scrubTimeRef.current = target;
          setScrubTime(target);
        },
        onPanResponderMove: (event, gesture) => {
          if (scrubberDisabledRef.current) return;
          const target = computeTimeFromEvent(event, gesture.moveX || event.nativeEvent.pageX);
          scrubTimeRef.current = target;
          setScrubTime(target);
        },
        onPanResponderRelease: (event, gesture) => {
          isScrubbingRef.current = false;
          if (scrubberDisabledRef.current) {
            scrubTimeRef.current = null;
            setScrubTime(null);
            return;
          }
          const committed =
            scrubTimeRef.current ??
            computeTimeFromEvent(event, gesture.moveX || event.nativeEvent.pageX);
          scrubTimeRef.current = null;
          setScrubTime(null);
          commitSeek(committed);
        },
        onPanResponderTerminate: () => {
          isScrubbingRef.current = false;
          scrubTimeRef.current = null;
          setScrubTime(null);
        },
      }),
    [commitSeek, computeTimeFromEvent, measureTrack],
  );

  // Vertical swipe PanResponder on the media stage (900 句竖滑).
  const swipeHandlersRef = useRef({ handlePrev, handleNext });
  swipeHandlersRef.current = { handlePrev, handleNext };

  const stageSwipePan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_event, gesture) => {
          if (isScrubbingRef.current || dirOpenRef.current || speedOpenRef.current) return false;
          const absY = Math.abs(gesture.dy);
          const absX = Math.abs(gesture.dx);
          return absY > 14 && absY > absX * 1.25;
        },
        onPanResponderGrant: () => {
          setControlsIdle(false);
        },
        onPanResponderMove: (_event, gesture) => {
          const offset = Math.max(-32, Math.min(32, gesture.dy * 0.22));
          dragY.setValue(offset);
        },
        onPanResponderRelease: (_event, gesture) => {
          lastSwipeAtRef.current = Date.now();
          const absY = Math.abs(gesture.dy);
          const absX = Math.abs(gesture.dx);
          const isVertical = absY > absX * SWIPE_RATIO;
          const isTriggered =
            isVertical &&
            (absY >= SWIPE_MIN_Y ||
              (absY >= SWIPE_FLICK_MIN_Y && Math.abs(gesture.vy) >= SWIPE_FLICK_MIN_VY));

          Animated.spring(dragY, {
            toValue: 0,
            useNativeDriver: Platform.OS !== 'web',
            bounciness: 6,
            speed: 22,
          }).start();

          if (!isTriggered) return;
          if (gesture.dy < 0) {
            swipeHandlersRef.current.handleNext();
          } else {
            swipeHandlersRef.current.handlePrev();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(dragY, {
            toValue: 0,
            useNativeDriver: Platform.OS !== 'web',
            bounciness: 6,
            speed: 22,
          }).start();
        },
      }),
    [dragY],
  );

  // Exact uncropped 16:9 frame sizing across 320px / 390px / 844x390 landscape / 1280px desktop.
  const handleMediaWrapLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setStageLayout((prev) =>
        Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1
          ? prev
          : { width, height },
      );
    }
  }, []);

  const frameSize = useMemo(() => {
    const measuredW = stageLayout.width > 0 ? stageLayout.width : viewportWidth;
    const isFrameWide = isWideLayout(measuredW);
    const padX = isCinema ? 0 : isFrameWide ? 56 : 0;
    const padY = isCinema ? 0 : isFrameWide ? 20 : 12;
    const fallbackH = Math.max(160, viewportHeight - (isCinema ? 0 : 252));
    const availW = Math.max(0, measuredW - padX);
    const availH = Math.max(0, (stageLayout.height > 0 ? stageLayout.height : fallbackH) - padY);
    if (availW <= 0 || availH <= 0) {
      const w = Math.max(240, viewportWidth);
      return { width: w, height: Math.round((w * 9) / 16) };
    }
    const targetW = Math.min(availW, (availH * 16) / 9);
    const targetH = (targetW * 9) / 16;
    return {
      width: Math.floor(targetW),
      height: Math.floor(targetH),
    };
  }, [isCinema, stageLayout.height, stageLayout.width, viewportHeight, viewportWidth]);

  const { badge: sentenceBadge, detailSubtitle } = useMemo(
    () => parseSentenceMeta(item, currentIndex >= 0 ? currentIndex : 0),
    [currentIndex, item],
  );

  const counterText =
    currentIndex >= 0
      ? `场景演绎 · ${currentIndex + 1} / ${totalCount}`
      : `场景演绎 · 共 ${totalCount} 条`;

  const displayTime = scrubTime !== null ? scrubTime : currentTime;
  const safeDur = duration > 0 ? duration : 0;
  const progressRatio = safeDur > 0 ? Math.max(0, Math.min(1, displayTime / safeDur)) : 0;
  const fillWidth = trackWidth > 0 ? progressRatio * trackWidth : 0;
  const thumbLeft =
    trackWidth > 0
      ? Math.max(0, Math.min(trackWidth - THUMB_SIZE, fillWidth - THUMB_SIZE / 2))
      : 0;

  const chromeHidden = isCinema && controlsIdle && !directoryOpen && !speedOpen && !hasError;
  const topInset = Math.max(insets.top, isCinema ? 6 : 10);
  const bottomInset = Math.max(insets.bottom, isCinema ? 8 : 16);
  const horizontalInset = Math.max(
    isNarrow ? 12 : 18,
    isCinema ? Math.max(insets.left, insets.right) : 0,
  );
  const isCustomSpeed = Math.abs(speed - 1) > 0.01;
  const accessibilityStep = safeDur <= 30 ? 1 : 5;
  const initialDirectoryScrollY =
    currentIndex > 0 ? Math.max(0, currentIndex * DIRECTORY_ROW_ESTIMATED_HEIGHT - 120) : 0;

  return (
    <View
      ref={stageRef}
      accessibilityLabel="900 句场景演绎视频播放"
      style={styles.stage}
      testID="scene-video-stage"
    >
      <StatusBar style="light" />

      {/* Top Translucent Bar */}
      <View
        pointerEvents={chromeHidden ? 'none' : 'box-none'}
        style={[
          styles.topBar,
          isCinema ? styles.topBarOverlay : null,
          chromeHidden ? styles.chromeHidden : null,
          {
            paddingTop: topInset,
            paddingLeft: horizontalInset,
            paddingRight: horizontalInset,
          },
        ]}
      >
        <View style={[styles.topInner, isWide ? styles.topInnerWide : null]}>
          <View style={styles.topLeft}>
            <Pressable
              accessibilityLabel="返回"
              accessibilityRole="button"
              hitSlop={8}
              onPress={handleBack}
              style={({ pressed }) => [styles.glassCircle, pressed ? styles.pressedScale : null]}
              testID="scene-video-back"
            >
              <ChevronLeft color="#F5F5F7" size={20} strokeWidth={2} />
            </Pressable>
          </View>

          <View style={styles.topCenter}>
            <View style={styles.counterPill} testID="scene-video-counter">
              <AppText numberOfLines={1} style={[styles.counterText, isNarrow ? styles.counterTextNarrow : null]}>
                {counterText}
              </AppText>
            </View>
          </View>

          <View style={styles.topRight}>
            <Pressable
              accessibilityLabel="打开视频目录"
              accessibilityRole="button"
              hitSlop={8}
              onPress={handleOpenDirectory}
              style={({ pressed }) => [
                styles.glassPill,
                isNarrow ? styles.glassPillNarrow : null,
                pressed ? styles.pressedScale : null,
              ]}
              testID="scene-video-directory-button"
            >
              <MenuListIcon color="#F5F5F7" size={16} />
              <AppText numberOfLines={1} style={styles.glassPillText}>
                目录
              </AppText>
            </Pressable>
          </View>
        </View>
      </View>

      {/* Center 16:9 Uncropped Cinema Video Stage (Swipeable Vertically) */}
      <View
        onLayout={handleMediaWrapLayout}
        style={[
          styles.mediaWrap,
          isWide && !isCinema ? styles.mediaWrapWide : null,
          isCinema ? styles.mediaWrapCinema : null,
        ]}
        testID="scene-video-media-wrap"
        {...stageSwipePan.panHandlers}
      >
        <Animated.View
          style={[
            styles.frame,
            {
              width: frameSize.width,
              height: frameSize.height,
              transform: [{ translateY: dragY }],
            },
            isWide && !isCinema ? styles.frameWide : null,
          ]}
          testID="scene-video-frame"
        >
          {mediaUrl ? (
            <VideoView
              ref={videoViewRef}
              allowsPictureInPicture={false}
              contentFit="contain"
              fullscreenOptions={{ enable: true, orientation: 'landscape' }}
              nativeControls={false}
              onFirstFrameRender={() => setHasFirstFrame(true)}
              onFullscreenEnter={() => setIsFullscreen(true)}
              onFullscreenExit={() => setIsFullscreen(false)}
              player={player}
              playsInline
              style={styles.video}
              testID="scene-video-view"
            />
          ) : null}

          {/* Poster cover before first frame renders (avoid black flash while loading) */}
          {coverUrl && !hasFirstFrame && !hasError ? (
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Image
                accessible={false}
                contentFit="contain"
                source={{ uri: coverUrl }}
                style={styles.posterImage}
              />
            </View>
          ) : null}

          {/* Full-surface tap area for play/pause toggle */}
          {!hasError ? (
            <Pressable
              accessibilityLabel={isBuffering ? '取消视频加载' : isPlaying ? '暂停视频' : '播放视频'}
              accessibilityRole="button"
              onPress={() => {
                if (Date.now() - lastSwipeAtRef.current < 280) return;
                togglePlay(true);
              }}
              style={StyleSheet.absoluteFill}
              testID="scene-video-stage-tap"
            />
          ) : null}

          {/* Center Play Indicator when Paused */}
          {!isPlaying && !isBuffering && !hasError ? (
            <Pressable
              accessibilityLabel="播放视频"
              accessibilityRole="button"
              onPress={() => togglePlay(false)}
              style={({ pressed }) => [styles.centerPlayBtn, pressed ? styles.centerPlayPressed : null]}
              testID="scene-video-center-play"
            >
              <Play color="#FFFFFF" fill="#FFFFFF" size={26} strokeWidth={1.8} style={styles.playTriangleNudge} />
            </Pressable>
          ) : null}

          {/* Transient HUD Pulse on Stage Tap */}
          {hudIcon && !hasError ? (
            <Animated.View pointerEvents="none" style={[styles.hudPulse, { opacity: hudOpacity }]}>
              {hudIcon === 'play' ? (
                <Play color="#FFFFFF" fill="#FFFFFF" size={22} strokeWidth={1.8} style={styles.playTriangleNudge} />
              ) : (
                <Pause color="#FFFFFF" fill="#FFFFFF" size={22} strokeWidth={1.8} />
              )}
            </Animated.View>
          ) : null}

          {/* Buffering Indicator */}
          {isBuffering && !hasError ? (
            <View pointerEvents="none" style={styles.loadingPill} testID="scene-video-loading">
              <ActivityIndicator color="#FFFFFF" size="small" />
            </View>
          ) : null}

          {/* Graceful Missing Media / Playback Error Fallback */}
          {hasError ? (
            <View style={styles.errorOverlay} testID="scene-video-error">
              {coverUrl ? (
                <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                  <Image
                    accessible={false}
                    contentFit="cover"
                    source={{ uri: coverUrl }}
                    style={styles.errorPoster}
                  />
                </View>
              ) : null}
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.errorScrim]} />
              <View style={styles.errorBody}>
                <View style={styles.errorBadge}>
                  <AlertCircle color="rgba(245, 245, 247, 0.88)" size={22} strokeWidth={1.8} />
                </View>
                <AppText style={styles.errorTitle}>
                  {mediaUrl ? '视频暂不可用' : '视频暂未就绪'}
                </AppText>
                <AppText style={styles.errorSub}>
                  {mediaUrl
                    ? '当前条暂无法加载，可重试或切换其他场景。'
                    : '当前条尚未配置视频地址，可切换其他场景继续学习。'}
                </AppText>
                {mediaUrl ? (
                  <Pressable
                    accessibilityLabel="重新加载"
                    accessibilityRole="button"
                    onPress={handleRetry}
                    style={({ pressed }) => [styles.errorRetryBtn, pressed ? styles.pressedScale : null]}
                    testID="scene-video-retry"
                  >
                    <RotateCcw color="#F5F5F7" size={14} strokeWidth={1.9} />
                    <AppText style={styles.errorRetryText}>重新加载</AppText>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}
        </Animated.View>
      </View>

      {/* Bottom Info & Controls Dock */}
      <View
        pointerEvents={chromeHidden ? 'none' : 'box-none'}
        style={[
          styles.dock,
          isCinema ? styles.dockOverlay : null,
          chromeHidden ? styles.chromeHidden : null,
          {
            paddingBottom: bottomInset,
            paddingLeft: horizontalInset,
            paddingRight: horizontalInset,
          },
        ]}
      >
        <View style={[styles.dockInner, isWide ? styles.dockInnerWide : null]}>
          {/* Row 1: Sentence Metadata (hidden in compact cinema landscape so subtitles stay 100% clear) */}
          {!isCinema ? (
            <View style={styles.infoRow}>
              <View style={styles.infoText}>
                <View style={styles.titleLine}>
                  <View style={styles.numBadge}>
                    <AppText numberOfLines={1} style={styles.numBadgeText}>
                      {sentenceBadge}
                    </AppText>
                  </View>
                  <AppText numberOfLines={2} style={[styles.title, isWide ? styles.titleWide : null]}>
                    {item.title || '场景演绎'}
                  </AppText>
                </View>
                {detailSubtitle ? (
                  <AppText numberOfLines={1} style={styles.subtitle}>
                    {detailSubtitle}
                  </AppText>
                ) : null}
              </View>
              <View accessibilityLabel="当前条自动循环" style={styles.loopBadge}>
                <Repeat1 color="rgba(245, 245, 247, 0.78)" size={13} strokeWidth={1.85} />
                <AppText numberOfLines={1} style={styles.loopBadgeText}>
                  单条循环
                </AppText>
              </View>
            </View>
          ) : null}

          {/* Row 2: Scrubbable Progress Bar */}
          <View style={styles.progressRow}>
            <AppText style={[styles.timeText, styles.timeCurrent]} testID="scene-video-current-time">
              {formatReaderTime(displayTime)}
            </AppText>

            <View
              ref={trackViewRef}
              accessible
              accessibilityActions={[
                { name: 'increment', label: '快进' },
                { name: 'decrement', label: '后退' },
              ]}
              accessibilityLabel="播放进度"
              accessibilityRole="adjustable"
              accessibilityState={{ disabled: scrubberDisabled }}
              accessibilityValue={{
                min: 0,
                max: Math.max(0, Math.round(safeDur)),
                now: Math.max(0, Math.round(displayTime)),
                text: `${formatReaderTime(displayTime)} / ${formatReaderTime(safeDur)}`,
              }}
              onAccessibilityAction={(event) => {
                if (scrubberDisabled) return;
                const delta =
                  event.nativeEvent.actionName === 'increment'
                    ? accessibilityStep
                    : -accessibilityStep;
                commitSeek(displayTime + delta);
              }}
              onLayout={handleTrackLayout}
              style={[styles.scrubberHitArea, scrubberDisabled ? styles.scrubberDisabled : null]}
              testID="scene-video-scrubber"
              {...scrubberPan.panHandlers}
            >
              <View pointerEvents="none" style={styles.trackBase} />
              <View pointerEvents="none" style={[styles.trackFill, { width: fillWidth }]} />
              <View
                pointerEvents="none"
                style={[
                  styles.thumb,
                  scrubTime !== null ? styles.thumbActive : null,
                  { left: thumbLeft },
                ]}
              />
            </View>

            <AppText style={[styles.timeText, styles.timeDuration]} testID="scene-video-duration">
              {formatReaderTime(safeDur)}
            </AppText>
          </View>

          {/* Row 3: Primary Control Bar */}
          <View style={styles.controlsRow}>
            <View style={styles.ctrlLeft}>
              <Pressable
                accessibilityLabel={`播放倍速 ${formatPlaybackRate(speed)}`}
                accessibilityRole="button"
                hitSlop={6}
                onPress={() => {
                  hasUserInteractedRef.current = true;
                  resetCinemaIdleTimer();
                  setSpeedOpen((prev) => !prev);
                }}
                style={({ pressed }) => [
                  styles.ctrlPill,
                  isCustomSpeed ? styles.speedPillCustom : null,
                  pressed ? styles.pressedScale : null,
                ]}
                testID="scene-video-speed-button"
              >
                <AppText
                  numberOfLines={1}
                  style={[styles.ctrlPillText, isCustomSpeed ? styles.speedTextCustom : null]}
                >
                  {formatPlaybackRate(speed)}
                </AppText>
              </Pressable>
            </View>

            <View style={[styles.ctrlCenter, isWide ? styles.ctrlCenterWide : null]}>
              <Pressable
                accessibilityLabel="上一条"
                accessibilityRole="button"
                accessibilityState={{ disabled: !hasPrev }}
                disabled={!hasPrev}
                hitSlop={6}
                onPress={handlePrev}
                style={({ pressed }) => [
                  styles.navBtn,
                  isNarrow ? styles.navBtnCompact : null,
                  !hasPrev ? styles.ctrlDisabled : null,
                  pressed && hasPrev ? styles.pressedScale : null,
                ]}
                testID="scene-video-prev"
              >
                <ChevronUp color="#F5F5F7" size={16} strokeWidth={2} />
                {!isNarrow ? (
                  <AppText numberOfLines={1} style={styles.navBtnText}>
                    上一条
                  </AppText>
                ) : null}
              </Pressable>

              <Pressable
                accessibilityLabel={isBuffering ? '取消加载' : isPlaying ? '暂停' : '播放'}
                accessibilityRole="button"
                accessibilityState={{ disabled: !mediaUrl }}
                disabled={!mediaUrl}
                onPress={() => togglePlay(false)}
                style={({ pressed }) => [
                  styles.playBtn,
                  isWide ? styles.playBtnWide : null,
                  !mediaUrl ? styles.ctrlDisabled : null,
                  pressed && mediaUrl ? styles.pressedScale : null,
                ]}
                testID="scene-video-play-toggle"
              >
                {isBuffering ? <ActivityIndicator color="#0C0D12" size="small" /> : isPlaying ? (
                  <Pause color="#0C0D12" fill="#0C0D12" size={20} strokeWidth={1.8} />
                ) : (
                  <Play
                    color="#0C0D12"
                    fill="#0C0D12"
                    size={20}
                    strokeWidth={1.8}
                    style={styles.playTriangleNudge}
                  />
                )}
              </Pressable>

              <Pressable
                accessibilityLabel="下一条"
                accessibilityRole="button"
                accessibilityState={{ disabled: !hasNext }}
                disabled={!hasNext}
                hitSlop={6}
                onPress={handleNext}
                style={({ pressed }) => [
                  styles.navBtn,
                  isNarrow ? styles.navBtnCompact : null,
                  !hasNext ? styles.ctrlDisabled : null,
                  pressed && hasNext ? styles.pressedScale : null,
                ]}
                testID="scene-video-next"
              >
                {!isNarrow ? (
                  <AppText numberOfLines={1} style={styles.navBtnText}>
                    下一条
                  </AppText>
                ) : null}
                <ChevronDown color="#F5F5F7" size={16} strokeWidth={2} />
              </Pressable>
            </View>

            <View style={styles.ctrlRight}>
              <Pressable
                accessibilityLabel={isFullscreen ? '退出全屏' : '全屏播放'}
                accessibilityRole="button"
                hitSlop={6}
                onPress={toggleFullscreen}
                style={({ pressed }) => [
                  styles.fsBtn,
                  isWide ? styles.fsBtnWide : null,
                  pressed ? styles.pressedScale : null,
                ]}
                testID="scene-video-fullscreen"
              >
                <FullscreenToggleIcon active={isFullscreen} color="#F5F5F7" size={17} />
                {isWide ? (
                  <AppText numberOfLines={1} style={styles.fsBtnText}>
                    {isFullscreen ? '退出全屏' : '全屏'}
                  </AppText>
                ) : null}
              </Pressable>
            </View>
          </View>
        </View>
      </View>

      {/* Level 1 Light High-Contrast Speed Popover */}
      {speedOpen ? (
        <View style={styles.popoverBackdrop} testID="scene-video-speed-menu">
          <Pressable
            accessibilityLabel="关闭倍速菜单"
            onPress={() => setSpeedOpen(false)}
            style={StyleSheet.absoluteFill}
          />
          <View
            pointerEvents="box-none"
            style={[
              styles.speedPopoverAnchorWrap,
              {
                bottom: bottomInset + (isCinema ? 64 : 74),
                paddingLeft: horizontalInset,
                paddingRight: horizontalInset,
              },
            ]}
          >
            <View style={styles.speedPopoverInner}>
              <View style={styles.speedPopover}>
                <AppText style={styles.speedMenuLabel}>播放倍速</AppText>
                {SPEED_OPTIONS.map((option, idx) => {
                  const active = Math.abs(option - speed) < 0.01;
                  return (
                    <Pressable
                      key={option}
                      accessibilityLabel={`倍速 ${formatPlaybackRate(option)}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => handleApplySpeed(option)}
                      style={({ pressed }) => [
                        styles.speedOptionRow,
                        idx > 0 ? styles.speedOptionBorder : null,
                        active ? styles.speedOptionActive : null,
                        pressed ? styles.speedOptionPressed : null,
                      ]}
                      testID={`scene-video-speed-${option}`}
                    >
                      <AppText style={[styles.speedOptionText, active ? styles.speedOptionTextActive : null]}>
                        {formatPlaybackRate(option)}
                      </AppText>
                      {active ? <Check color={colors.primary} size={16} strokeWidth={2.2} /> : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
        </View>
      ) : null}

      {/* Dark-Stage Translucent Toast */}
      {toastMessage ? (
        <View pointerEvents="none" style={[styles.toastWrap, { top: topInset + 56 }]}>
          <View style={styles.toastPill}>
            <AppText numberOfLines={1} style={styles.toastText}>
              {toastMessage}
            </AppText>
          </View>
        </View>
      ) : null}

      {/* Level 2 Light High-Contrast Directory Bottom Sheet */}
      <BottomSheet
        accessibilityLabel="900 句场景演绎目录"
        dismissOnHandleDrag
        initialScrollY={initialDirectoryScrollY}
        onClose={() => setDirectoryOpen(false)}
        visible={directoryOpen}
      >
        <View style={styles.dirHeader}>
          <View style={styles.dirHeaderLeft}>
            <AppText style={styles.dirHeaderTitle}>900 句场景演绎</AppText>
            <AppText style={styles.dirHeaderCount}>{`共 ${totalCount} 条`}</AppText>
          </View>
          <Pressable
            accessibilityLabel="关闭目录"
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => setDirectoryOpen(false)}
            style={({ pressed }) => [styles.dirCloseBtn, pressed ? styles.pressedScale : null]}
            testID="scene-video-directory-close"
          >
            <X color={colors.mutedForeground} size={16} strokeWidth={2.1} />
          </Pressable>
        </View>

        <View style={styles.dirList} testID="scene-video-directory-list">
          {list.map((entry, idx) => {
            const isActive = entry.id === item.id;
            const entryMeta = parseSentenceMeta(entry, idx);
            const entryDuration = safePositiveDuration(entry.duration);
            return (
              <Pressable
                key={entry.id}
                accessibilityLabel={`${entryMeta.badge} ${entry.title}`}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
                onPress={() => selectVideoById(entry.id, idx > currentIndex ? 1 : idx < currentIndex ? -1 : 0)}
                style={({ pressed }) => [
                  styles.dirRow,
                  idx > 0 ? styles.dirRowDivider : null,
                  isActive ? styles.dirRowActive : null,
                  pressed ? styles.dirRowPressed : null,
                ]}
                testID={`scene-video-directory-item-${entry.id}`}
              >
                <View style={[styles.dirNumPill, isActive ? styles.dirNumPillActive : null]}>
                  <AppText
                    numberOfLines={1}
                    style={[styles.dirNumText, isActive ? styles.dirNumTextActive : null]}
                  >
                    {entryMeta.badge}
                  </AppText>
                </View>

                <View style={styles.dirRowMain}>
                  <AppText
                    numberOfLines={2}
                    style={[styles.dirRowTitle, isActive ? styles.dirRowTitleActive : null]}
                  >
                    {entry.title}
                  </AppText>
                  {entryMeta.detailSubtitle ? (
                    <AppText numberOfLines={1} style={styles.dirRowSub}>
                      {entryMeta.detailSubtitle}
                    </AppText>
                  ) : null}
                </View>

                <View style={styles.dirRowRight}>
                  {entryDuration > 0 ? (
                    <AppText style={[styles.dirRowDur, isActive ? styles.dirRowDurActive : null]}>
                      {formatReaderTime(entryDuration)}
                    </AppText>
                  ) : null}
                  {isActive ? <AudioLines color={colors.primary} size={16} strokeWidth={2} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    backgroundColor: colors.stage,
    flex: 1,
    overflow: 'hidden',
    position: 'relative',
    width: '100%',
    ...Platform.select({
      web: {
        height: '100dvh',
        userSelect: 'none',
      } as unknown as ViewStyle,
    }),
  },
  chromeHidden: {
    opacity: 0,
  },
  topBar: {
    flexShrink: 0,
    paddingBottom: 8,
    width: '100%',
    zIndex: 20,
    ...Platform.select({
      web: {
        backgroundImage: 'linear-gradient(180deg, rgba(12, 13, 18, 0.88) 0%, rgba(12, 13, 18, 0) 100%)',
      } as ViewStyle,
    }),
  },
  topBarOverlay: {
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  topInner: {
    alignItems: 'center',
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 10,
    minHeight: 44,
    width: '100%',
  },
  topInnerWide: {
    maxWidth: 1180,
  },
  topLeft: {
    alignItems: 'flex-start',
    flex: 1,
    justifyContent: 'center',
    minWidth: 44,
  },
  topCenter: {
    alignItems: 'center',
    flexShrink: 1,
    justifyContent: 'center',
    minWidth: 0,
  },
  topRight: {
    alignItems: 'flex-end',
    flex: 1,
    justifyContent: 'center',
    minWidth: 44,
  },
  glassCircle: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
    height: 40,
    justifyContent: 'center',
    width: 40,
    ...Platform.select({
      web: {
        backdropFilter: 'blur(24px) saturate(180%)',
        cursor: 'pointer',
      } as ViewStyle,
    }),
  },
  counterPill: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
    borderColor: 'rgba(255, 255, 255, 0.14)',
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
    height: 32,
    justifyContent: 'center',
    maxWidth: '100%',
    paddingHorizontal: 13,
    ...Platform.select({
      web: {
        backdropFilter: 'blur(20px) saturate(170%)',
      } as ViewStyle,
    }),
  },
  counterText: {
    color: 'rgba(245, 245, 247, 0.90)',
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    lineHeight: 17,
  },
  counterTextNarrow: {
    fontSize: 12,
  },
  glassPill: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 6,
    height: 38,
    justifyContent: 'center',
    paddingHorizontal: 13,
    ...Platform.select({
      web: {
        backdropFilter: 'blur(24px) saturate(180%)',
        cursor: 'pointer',
      } as ViewStyle,
    }),
  },
  glassPillNarrow: {
    gap: 4,
    paddingHorizontal: 10,
  },
  glassPillText: {
    color: '#F5F5F7',
    fontSize: 13.5,
    fontWeight: '500',
    lineHeight: 17,
  },
  mediaWrap: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    minHeight: 0,
    overflow: 'hidden',
    paddingVertical: 6,
    position: 'relative',
    width: '100%',
  },
  mediaWrapWide: {
    paddingHorizontal: 28,
    paddingVertical: 10,
  },
  mediaWrapCinema: {
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
  frame: {
    backgroundColor: '#000000',
    overflow: 'hidden',
    position: 'relative',
  },
  frameWide: {
    borderColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 18 },
        shadowOpacity: 0.5,
        shadowRadius: 36,
      },
      web: {
        boxShadow: '0 22px 60px rgba(0, 0, 0, 0.56), 0 1px 0 rgba(255, 255, 255, 0.08)',
      } as ViewStyle,
      android: {
        elevation: 10,
      },
    }),
  },
  video: {
    backgroundColor: '#000000',
    height: '100%',
    width: '100%',
  },
  posterImage: {
    height: '100%',
    width: '100%',
  },
  centerPlayBtn: {
    alignItems: 'center',
    backgroundColor: 'rgba(24, 25, 32, 0.64)',
    borderColor: 'rgba(255, 255, 255, 0.24)',
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
    height: 64,
    justifyContent: 'center',
    left: '50%',
    marginLeft: -32,
    marginTop: -32,
    position: 'absolute',
    top: '50%',
    width: 64,
    zIndex: 4,
    ...Platform.select({
      web: {
        backdropFilter: 'blur(22px) saturate(180%)',
        boxShadow: '0 10px 30px rgba(0, 0, 0, 0.42)',
        cursor: 'pointer',
      } as ViewStyle,
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.42,
        shadowRadius: 16,
      },
      android: {
        elevation: 6,
      },
    }),
  },
  centerPlayPressed: {
    transform: [{ scale: 0.92 }],
  },
  playTriangleNudge: {
    marginLeft: 2,
  },
  hudPulse: {
    alignItems: 'center',
    backgroundColor: 'rgba(24, 25, 32, 0.58)',
    borderColor: 'rgba(255, 255, 255, 0.20)',
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
    height: 56,
    justifyContent: 'center',
    left: '50%',
    marginLeft: -28,
    marginTop: -28,
    position: 'absolute',
    top: '50%',
    width: 56,
    zIndex: 5,
  },
  loadingPill: {
    alignItems: 'center',
    backgroundColor: 'rgba(24, 25, 32, 0.64)',
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
    height: 44,
    justifyContent: 'center',
    left: '50%',
    marginLeft: -22,
    marginTop: -22,
    position: 'absolute',
    top: '50%',
    width: 44,
    zIndex: 5,
  },
  errorOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    backgroundColor: '#10121A',
    justifyContent: 'center',
    padding: 20,
    zIndex: 6,
  },
  errorPoster: {
    height: '100%',
    opacity: 0.34,
    width: '100%',
  },
  errorScrim: {
    backgroundColor: 'rgba(12, 13, 18, 0.68)',
  },
  errorBody: {
    alignItems: 'center',
    gap: 8,
    maxWidth: 280,
    zIndex: 1,
  },
  errorBadge: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  errorTitle: {
    color: '#F5F5F7',
    fontSize: 15.5,
    fontWeight: '600',
    lineHeight: 21,
    textAlign: 'center',
  },
  errorSub: {
    color: 'rgba(245, 245, 247, 0.66)',
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
  },
  errorRetryBtn: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderColor: 'rgba(255, 255, 255, 0.22)',
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 6,
    height: 34,
    justifyContent: 'center',
    marginTop: 4,
    paddingHorizontal: 14,
  },
  errorRetryText: {
    color: '#F5F5F7',
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 17,
  },
  dock: {
    flexShrink: 0,
    paddingTop: 10,
    width: '100%',
    zIndex: 20,
    ...Platform.select({
      web: {
        backgroundImage: 'linear-gradient(180deg, rgba(12, 13, 18, 0) 0%, rgba(12, 13, 18, 0.90) 20%, #0C0D12 100%)',
      } as ViewStyle,
    }),
  },
  dockOverlay: {
    backgroundColor: Platform.OS === 'web' ? undefined : 'rgba(12, 13, 18, 0.72)',
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
  },
  dockInner: {
    alignSelf: 'center',
    gap: 10,
    maxWidth: 880,
    width: '100%',
  },
  dockInnerWide: {
    gap: 12,
  },
  infoRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
    width: '100%',
  },
  infoText: {
    flex: 1,
    minWidth: 0,
  },
  titleLine: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    minWidth: 0,
  },
  numBadge: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.11)',
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
    height: 24,
    justifyContent: 'center',
    paddingHorizontal: 9,
  },
  numBadgeText: {
    color: 'rgba(245, 245, 247, 0.92)',
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    lineHeight: 15,
  },
  title: {
    color: '#F5F5F7',
    flex: 1,
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.25,
    lineHeight: 22,
  },
  titleWide: {
    fontSize: 18,
    lineHeight: 24,
  },
  subtitle: {
    color: 'rgba(245, 245, 247, 0.66)',
    fontSize: 13.5,
    lineHeight: 19,
    marginTop: 4,
  },
  loopBadge: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderColor: 'rgba(255, 255, 255, 0.13)',
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    flexShrink: 0,
    gap: 4,
    height: 24,
    justifyContent: 'center',
    marginTop: 1,
    paddingHorizontal: 9,
  },
  loopBadgeText: {
    color: 'rgba(245, 245, 247, 0.74)',
    fontSize: 11.5,
    fontWeight: '500',
    lineHeight: 15,
  },
  progressRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  timeText: {
    flexShrink: 0,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    lineHeight: 15,
    minWidth: 36,
  },
  timeCurrent: {
    color: 'rgba(245, 245, 247, 0.88)',
    textAlign: 'left',
  },
  timeDuration: {
    color: 'rgba(245, 245, 247, 0.70)',
    textAlign: 'right',
  },
  scrubberHitArea: {
    flex: 1,
    height: 30,
    justifyContent: 'center',
    minWidth: 0,
    position: 'relative',
    ...Platform.select({
      web: {
        cursor: 'pointer',
        touchAction: 'none',
        userSelect: 'none',
      } as ViewStyle,
    }),
  },
  scrubberDisabled: {
    opacity: 0.4,
  },
  trackBase: {
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    borderRadius: radii.full,
    height: 4,
    left: 0,
    position: 'absolute',
    right: 0,
  },
  trackFill: {
    backgroundColor: '#0A84FF',
    borderRadius: radii.full,
    height: 4,
    left: 0,
    position: 'absolute',
  },
  thumb: {
    backgroundColor: '#FFFFFF',
    borderColor: 'rgba(15, 23, 42, 0.14)',
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
    height: THUMB_SIZE,
    position: 'absolute',
    width: THUMB_SIZE,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.42,
        shadowRadius: 4,
      },
      web: {
        boxShadow: '0 1px 5px rgba(0, 0, 0, 0.48)',
      } as ViewStyle,
      android: {
        elevation: 3,
      },
    }),
  },
  thumbActive: {
    transform: [{ scale: 1.2 }],
  },
  controlsRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'space-between',
    width: '100%',
  },
  ctrlLeft: {
    alignItems: 'flex-start',
    flex: 1,
    justifyContent: 'center',
    minWidth: 52,
  },
  ctrlCenter: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'center',
  },
  ctrlCenterWide: {
    gap: 14,
  },
  ctrlRight: {
    alignItems: 'flex-end',
    flex: 1,
    justifyContent: 'center',
    minWidth: 52,
  },
  ctrlPill: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.11)',
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
    height: 40,
    justifyContent: 'center',
    minWidth: 48,
    paddingHorizontal: 12,
    ...Platform.select({
      web: { cursor: 'pointer' } as ViewStyle,
    }),
  },
  speedPillCustom: {
    backgroundColor: 'rgba(10, 132, 255, 0.18)',
    borderColor: 'rgba(10, 132, 255, 0.42)',
  },
  ctrlPillText: {
    color: '#F5F5F7',
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    lineHeight: 16,
  },
  speedTextCustom: {
    color: '#5AC8FA',
  },
  navBtn: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.11)',
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 4,
    height: 40,
    justifyContent: 'center',
    paddingHorizontal: 12,
    ...Platform.select({
      web: { cursor: 'pointer' } as ViewStyle,
    }),
  },
  navBtnCompact: {
    paddingHorizontal: 0,
    width: 40,
  },
  navBtnText: {
    color: '#F5F5F7',
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 16,
  },
  playBtn: {
    alignItems: 'center',
    backgroundColor: '#F5F5F7',
    borderRadius: radii.full,
    height: 48,
    justifyContent: 'center',
    width: 48,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.38,
        shadowRadius: 12,
      },
      web: {
        boxShadow: '0 4px 18px rgba(0, 0, 0, 0.38)',
        cursor: 'pointer',
      } as ViewStyle,
      android: {
        elevation: 5,
      },
    }),
  },
  playBtnWide: {
    height: 52,
    width: 52,
  },
  fsBtn: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.11)',
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 6,
    height: 40,
    justifyContent: 'center',
    width: 40,
    ...Platform.select({
      web: { cursor: 'pointer' } as ViewStyle,
    }),
  },
  fsBtnWide: {
    paddingHorizontal: 13,
    width: 'auto',
  },
  fsBtnText: {
    color: '#F5F5F7',
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 16,
  },
  ctrlDisabled: {
    opacity: 0.32,
  },
  pressedScale: {
    opacity: 0.85,
    transform: [{ scale: 0.94 }],
  },
  popoverBackdrop: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 40,
  },
  speedPopoverAnchorWrap: {
    left: 0,
    position: 'absolute',
    right: 0,
  },
  speedPopoverInner: {
    alignItems: 'flex-start',
    alignSelf: 'center',
    maxWidth: 880,
    width: '100%',
  },
  speedPopover: {
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderColor: 'rgba(15, 23, 42, 0.08)',
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    minWidth: 184,
    overflow: 'hidden',
    paddingVertical: 6,
    ...Platform.select({
      web: {
        backdropFilter: 'blur(28px) saturate(190%)',
        boxShadow: '0 12px 32px rgba(0, 0, 0, 0.34)',
      } as ViewStyle,
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.32,
        shadowRadius: 22,
      },
      android: {
        elevation: 10,
      },
    }),
  },
  speedMenuLabel: {
    color: colors.mutedForeground,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  speedOptionRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 42,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  speedOptionBorder: {
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  speedOptionActive: {
    backgroundColor: colors.primary08,
  },
  speedOptionPressed: {
    backgroundColor: 'rgba(60, 60, 67, 0.08)',
  },
  speedOptionText: {
    color: colors.foreground,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    lineHeight: 20,
  },
  speedOptionTextActive: {
    color: colors.primary,
    fontWeight: '600',
  },
  toastWrap: {
    alignItems: 'center',
    left: 16,
    position: 'absolute',
    right: 16,
    zIndex: 50,
  },
  toastPill: {
    backgroundColor: 'rgba(28, 30, 38, 0.88)',
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: '90%',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  toastText: {
    color: '#F5F5F7',
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 17,
  },
  dirHeader: {
    alignItems: 'center',
    borderBottomColor: colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
    paddingBottom: 12,
  },
  dirHeaderLeft: {
    alignItems: 'baseline',
    flexDirection: 'row',
    gap: 8,
  },
  dirHeaderTitle: {
    color: colors.foreground,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.25,
    lineHeight: 22,
  },
  dirHeaderCount: {
    color: colors.mutedForeground,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    lineHeight: 17,
  },
  dirCloseBtn: {
    alignItems: 'center',
    backgroundColor: colors.secondary,
    borderRadius: radii.full,
    height: 30,
    justifyContent: 'center',
    width: 30,
  },
  dirList: {
    marginHorizontal: -20,
  },
  dirRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 20,
    paddingVertical: 11,
  },
  dirRowDivider: {
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  dirRowActive: {
    backgroundColor: colors.primary08,
  },
  dirRowPressed: {
    backgroundColor: 'rgba(60, 60, 67, 0.06)',
  },
  dirNumPill: {
    alignItems: 'center',
    backgroundColor: colors.secondary,
    borderRadius: 9,
    flexShrink: 0,
    height: 28,
    justifyContent: 'center',
    minWidth: 62,
    paddingHorizontal: 8,
  },
  dirNumPillActive: {
    backgroundColor: colors.primary10,
  },
  dirNumText: {
    color: colors.mutedForeground,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    lineHeight: 16,
  },
  dirNumTextActive: {
    color: colors.primary,
  },
  dirRowMain: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  dirRowTitle: {
    color: colors.foreground,
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 20,
  },
  dirRowTitleActive: {
    color: colors.primary,
    fontWeight: '600',
  },
  dirRowSub: {
    color: colors.mutedForeground,
    fontSize: 12.5,
    lineHeight: 17,
  },
  dirRowRight: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 0,
    gap: 8,
  },
  dirRowDur: {
    color: colors.tertiary,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    lineHeight: 16,
  },
  dirRowDurActive: {
    color: colors.primary,
  },
});
