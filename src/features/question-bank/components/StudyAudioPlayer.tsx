import { requestErrorActionLabel, type ClassifiedRequestError, type RequestErrorAction } from '@/platform/request-error';
import { GuideAnchor, useGuide, useGuideAvailability } from '@/features/usage-guide/GuideBindings';
import { trackProductClick } from '@/platform/product-clicks.native';
import { useAudioPlayerStatus } from 'expo-audio';
import { AlertCircle, Check, Headphones, Pause, Play, RotateCcw } from '@/components/ui/icons';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, Pressable, StyleSheet, View } from 'react-native';
import type { GestureType } from 'react-native-gesture-handler';

import { AppText } from '@/components/ui';
import { AppModal } from '@/components/platform/AppModal';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { colors, fonts, radii, shadows, spacing } from '@/theme';
import {
  audioSessionOrchestrator,
  type AudioLease,
  useSessionManagedAudioPlayer,
} from '@/platform/audio';
import { useAudioLoadTimeout } from '../hooks/useAudioLoadTimeout';
import { AudioTimeline } from './AudioTimeline';

const speeds = [0.75, 1, 1.25, 1.5];
const SPEED_MENU_WIDTH = 112;
const SPEED_MENU_HEIGHT = 176;
export const WEB_AUDIO_FIRST_FRAME_TIMEOUT_MS = 6_000;

type WebAudioStartState = 'idle' | 'needs-gesture' | 'starting' | 'timed-out';

export function StudyAudioPlayer({
  uri,
  label,
  generatedAudio = false,
  playbackKey,
  autoPlayRequest = 0,
  tagColors = [],
  resolving = false,
  resourceError,
  resourceUnavailable = false,
  resourceFailure,
  onResourceAction,
  onRetry,
  onSeekInteractionChange,
  blockedExternalGesture,
  dismissControlsRequest = 0,
  pauseRequest = 0,
  onPlayed,
  onPlaybackStart,
  onManualPlay,
  onReady,
  practiceControls,
  durationHint,
  variant = 'default',
}: {
  uri?: string;
  label: string;
  generatedAudio?: boolean;
  playbackKey: string;
  autoPlayRequest?: number;
  tagColors?: string[];
  resolving?: boolean;
  resourceError?: string;
  resourceUnavailable?: boolean;
  resourceFailure?: ClassifiedRequestError;
  onResourceAction?: (action: RequestErrorAction) => void;
  onRetry?: () => void;
  onSeekInteractionChange?: (active: boolean) => void;
  blockedExternalGesture?: GestureType;
  dismissControlsRequest?: number;
  pauseRequest?: number;
  onPlayed?: () => void;
  onPlaybackStart?: () => void;
  onManualPlay?: () => void;
  onReady?: () => void;
  practiceControls?: ReactNode;
  durationHint?: number;
  variant?: 'default' | 'integrated-recording';
}) {
  const { height: windowHeight, width: windowWidth } = useAppViewportDimensions();
  const player = useSessionManagedAudioPlayer(null, {
    updateInterval: 250,
    preferredForwardBufferDuration: 10,
  });
  const status = useAudioPlayerStatus(player);
  const [speedIndex, setSpeedIndex] = useState(1);
  const [speedMenuPosition, setSpeedMenuPosition] = useState<{ left: number; top: number }>();
  const speedRef = useRef(1);
  const speedButtonRef = useRef<View>(null);
  const speedMenuAnchorRef = useRef<{ left: number; top: number } | undefined>(undefined);
  const pendingAutoPlayRef = useRef(false);
  const latestStatusRef = useRef(status);
  const statusAtSourceReplacementRef = useRef<typeof status | undefined>(undefined);
  const resumeAfterScrubRef = useRef(false);
  const audioLease = useRef<AudioLease | undefined>(undefined);
  const playGeneration = useRef(0);
  const playedKey = useRef<string | undefined>(undefined);
  const readyNotifiedKeyRef = useRef<string | undefined>(undefined);
  const webAudioUnlockedRef = useRef(false);
  const webStartGenerationRef = useRef(0);
  const webStartTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [webStartState, setWebStartState] = useState<WebAudioStartState>('idle');
  const [nativeStartFailed, setNativeStartFailed] = useState(false);
  const currentAppState = AppState.currentState;
  const appStateRef = useRef<'active' | 'background' | 'inactive' | 'unknown' | 'extension'>(
    typeof currentAppState === 'string' ? currentAppState : 'active',
  );
  const loadTimeout = useAudioLoadTimeout({
    sourceKey: playbackKey,
    uri,
    isLoaded: status.isLoaded,
    hasError: status.playbackState === 'error',
  });
  const integrated = variant === 'integrated-recording';
  const webStartTimedOut = Platform.OS === 'web' && webStartState === 'timed-out';
  const localFallbackKey = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (uri?.startsWith('file:') && status.playbackState === 'error' && statusAtSourceReplacementRef.current !== status
      && onRetry && localFallbackKey.current !== playbackKey) {
      localFallbackKey.current = playbackKey;
      onRetry();
    }
  }, [uri, status, onRetry, playbackKey]);
  const resourceAction = resourceFailure?.action;
  const showResourceAction = resourceAction ? resourceAction !== 'none' && (resourceAction === 'retry' ? Boolean(onRetry) : Boolean(onResourceAction)) : !resourceUnavailable && Boolean(uri || onRetry);
  const resourceActionLabel = resourceAction ? requestErrorActionLabel(resourceAction) : '重试';
  const recoverResource = () => { if (resourceAction && resourceAction !== 'retry') onResourceAction?.(resourceAction); else retry(); };
  const audioFailed = !uri || loadTimeout.timedOut || webStartTimedOut || status.playbackState === 'error';
  const guide = useGuide();
  useGuideAvailability('study', guide?.step === 'study-play' && audioFailed && !resolving ? '音频暂时无法播放，可重试或暂不听音频继续教学。' : undefined);
  const audioControllable = Boolean(uri && status.isLoaded && !loadTimeout.timedOut && !webStartTimedOut && status.playbackState !== 'error');
  const displayDuration = status.duration > 0 ? status.duration : durationHint ?? 0;
  const waitingForFirstFrame = Platform.OS === 'web' && webStartState === 'starting';

  latestStatusRef.current = status;

  const tryPausePlayer = useCallback(() => {
    try {
      player.pause();
      return true;
    } catch {
      return false;
    }
  }, [player]);

  const trySeekPlayer = useCallback(async (position: number) => {
    try {
      await player.seekTo(position);
      return true;
    } catch {
      return false;
    }
  }, [player]);

  const tryReplacePlayer = useCallback((source: string) => {
    try {
      player.replace(source);
      return true;
    } catch {
      return false;
    }
  }, [player]);

  const trySetPlaybackRate = useCallback((rate: number) => {
    try {
      player.setPlaybackRate(rate);
      return true;
    } catch {
      return false;
    }
  }, [player]);

  const tryPlayPlayer = useCallback(() => {
    try {
      player.play();
      return true;
    } catch {
      return false;
    }
  }, [player]);

  const releaseAudioLease = useCallback(async (lease = audioLease.current) => {
    if (lease) await audioSessionOrchestrator.release(lease).catch(() => undefined);
    if (audioLease.current?.token === lease?.token) audioLease.current = undefined;
  }, []);

  const cancelWebStartAttempt = useCallback((nextState: WebAudioStartState = 'idle', updateState = true) => {
    if (Platform.OS !== 'web') return;
    webStartGenerationRef.current += 1;
    if (webStartTimeoutRef.current) clearTimeout(webStartTimeoutRef.current);
    webStartTimeoutRef.current = undefined;
    if (updateState) setWebStartState(nextState);
  }, []);

  const beginWebStartAttempt = useCallback(() => {
    if (Platform.OS !== 'web') return;
    cancelWebStartAttempt('starting');
    const generation = webStartGenerationRef.current;
    webStartTimeoutRef.current = setTimeout(() => {
      if (generation !== webStartGenerationRef.current) return;
      webStartTimeoutRef.current = undefined;
      webStartGenerationRef.current += 1;
      setWebStartState('timed-out');
      playGeneration.current += 1;
      pendingAutoPlayRef.current = false;
      resumeAfterScrubRef.current = false;
      tryPausePlayer();
      void releaseAudioLease();
    }, WEB_AUDIO_FIRST_FRAME_TIMEOUT_MS);
  }, [cancelWebStartAttempt, releaseAudioLease, tryPausePlayer]);

  useEffect(() => audioSessionOrchestrator.register('study', {
    deactivate: async () => {
      playGeneration.current += 1;
      pendingAutoPlayRef.current = false;
      resumeAfterScrubRef.current = false;
      cancelWebStartAttempt();
      if (!tryPausePlayer()) throw new Error('study_player_pause_failed');
      audioLease.current = undefined;
    },
  }), [cancelWebStartAttempt, tryPausePlayer]);

  useEffect(() => {
    playGeneration.current += 1;
    setNativeStartFailed(false);
    const shouldRequestAutoPlay = autoPlayRequest > 0;
    const shouldGateWebAutoPlay = Platform.OS === 'web'
      && shouldRequestAutoPlay
      && !webAudioUnlockedRef.current;
    cancelWebStartAttempt(shouldGateWebAutoPlay ? 'needs-gesture' : 'idle');
    tryPausePlayer();
    void releaseAudioLease();
    pendingAutoPlayRef.current = false;
    resumeAfterScrubRef.current = false;
    setSpeedMenuPosition(undefined);
    onSeekInteractionChange?.(false);
    void trySeekPlayer(0);
    statusAtSourceReplacementRef.current = undefined;
    readyNotifiedKeyRef.current = undefined;
    playedKey.current = undefined;
    if (!uri) return;
    statusAtSourceReplacementRef.current = latestStatusRef.current;
    if (!tryReplacePlayer(uri)) {
      statusAtSourceReplacementRef.current = undefined;
      return;
    }
    if (!trySetPlaybackRate(speedRef.current)) {
      // The source can still play at the native default rate.
    }
    pendingAutoPlayRef.current = shouldRequestAutoPlay && !shouldGateWebAutoPlay;
  }, [autoPlayRequest, cancelWebStartAttempt, onSeekInteractionChange, playbackKey, releaseAudioLease, tryPausePlayer, tryReplacePlayer, trySeekPlayer, trySetPlaybackRate, uri]);

  useEffect(() => {
    if (Platform.OS !== 'web' || webStartState !== 'starting') return;
    if (status.currentTime <= 0 && !status.didJustFinish) return;
    webAudioUnlockedRef.current = true;
    cancelWebStartAttempt();
  }, [cancelWebStartAttempt, status.currentTime, status.didJustFinish, webStartState]);

  useEffect(() => {
    if (!onReady || !uri || !status.isLoaded) return;
    if (statusAtSourceReplacementRef.current === status) return;
    if (readyNotifiedKeyRef.current === playbackKey) return;
    readyNotifiedKeyRef.current = playbackKey;
    onReady();
  }, [onReady, playbackKey, status, uri]);

  useEffect(() => {
    if (!pendingAutoPlayRef.current || appStateRef.current !== 'active') return;
    if (statusAtSourceReplacementRef.current === status) return;
    statusAtSourceReplacementRef.current = undefined;
    if (!status.isLoaded || status.playbackState === 'error') return;
    pendingAutoPlayRef.current = false;
    const operationGeneration = playGeneration.current + 1;
    playGeneration.current = operationGeneration;
    beginWebStartAttempt();
    void (async () => {
      let lease: AudioLease | undefined;
      try {
        lease = await audioSessionOrchestrator.acquire('study', 'study-autoplay');
        if (operationGeneration !== playGeneration.current || appStateRef.current !== 'active') {
          await releaseAudioLease(lease);
          return;
        }
        audioLease.current = lease;
        onPlaybackStart?.();
        if (!tryPlayPlayer()) throw new Error('study_player_play_failed');
        setNativeStartFailed(false);
      } catch {
        if (Platform.OS !== 'web' && operationGeneration === playGeneration.current) setNativeStartFailed(true);
        cancelWebStartAttempt(Platform.OS === 'web' ? 'timed-out' : 'idle');
        if (lease) await releaseAudioLease(lease);
      }
    })();
  }, [beginWebStartAttempt, cancelWebStartAttempt, onPlaybackStart, releaseAudioLease, status, tryPlayPlayer]);

  useEffect(() => {
    if (pauseRequest <= 0) return;
    playGeneration.current += 1;
    pendingAutoPlayRef.current = false;
    resumeAfterScrubRef.current = false;
    cancelWebStartAttempt();
    tryPausePlayer();
    void releaseAudioLease();
  }, [cancelWebStartAttempt, pauseRequest, releaseAudioLease, tryPausePlayer]);

  useEffect(() => {
    if (status.playbackState !== 'error') return;
    playGeneration.current += 1;
    pendingAutoPlayRef.current = false;
    resumeAfterScrubRef.current = false;
    cancelWebStartAttempt();
    tryPausePlayer();
    void releaseAudioLease();
  }, [cancelWebStartAttempt, releaseAudioLease, status.playbackState, tryPausePlayer]);

  useEffect(() => {
    setSpeedMenuPosition(undefined);
    onSeekInteractionChange?.(false);
  }, [dismissControlsRequest, onSeekInteractionChange]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      appStateRef.current = next;
      if (next !== 'active') {
        playGeneration.current += 1;
        pendingAutoPlayRef.current = false;
        resumeAfterScrubRef.current = false;
        cancelWebStartAttempt();
        setSpeedMenuPosition(undefined);
        onSeekInteractionChange?.(false);
        if (player.playing) tryPausePlayer();
        void releaseAudioLease();
      }
    });
    return () => subscription.remove();
  }, [cancelWebStartAttempt, onSeekInteractionChange, player, releaseAudioLease, tryPausePlayer]);

  useEffect(() => {
    if (!loadTimeout.timedOut) return;
    playGeneration.current += 1;
    pendingAutoPlayRef.current = false;
    resumeAfterScrubRef.current = false;
    cancelWebStartAttempt();
    tryPausePlayer();
    void releaseAudioLease();
  }, [cancelWebStartAttempt, loadTimeout.timedOut, releaseAudioLease, tryPausePlayer]);

  // Loading, seeking and requesting playback alone must never advance progress.
  useEffect(() => {
    if (!uri || !audioLease.current || playedKey.current === playbackKey ||
        status === statusAtSourceReplacementRef.current || status.playbackState === 'error') return;
    if (!(status.playing && status.currentTime > 0) && !status.didJustFinish) return;
    playedKey.current = playbackKey;
    onPlayed?.();
  }, [onPlayed, playbackKey, status, uri]);

  useEffect(() => {
    if (status.didJustFinish) {
      playGeneration.current += 1;
      void releaseAudioLease();
    }
  }, [releaseAudioLease, status.didJustFinish]);

  useEffect(() => () => {
    playGeneration.current += 1;
    cancelWebStartAttempt('idle', false);
    tryPausePlayer();
    void releaseAudioLease();
  }, [cancelWebStartAttempt, releaseAudioLease, tryPausePlayer]);

  function startWebPlaybackFromGesture() {
    if (Platform.OS !== 'web' || !uri) return;
    if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration)) {
      void trySeekPlayer(0);
    }
    const operationGeneration = playGeneration.current + 1;
    playGeneration.current = operationGeneration;
    beginWebStartAttempt();

    // iOS browsers only permit audible playback while the user-activation
    // handler is still on the stack. Start the lease transition first, but do
    // not await it before issuing play(); Expo Audio Web does not expose the
    // underlying HTMLMediaElement.play() rejection.
    const leasePromise = audioSessionOrchestrator.acquire('study', 'study-play');
    onPlaybackStart?.();
    if (!tryPlayPlayer()) {
      playGeneration.current += 1;
      cancelWebStartAttempt('timed-out');
      void leasePromise.then(releaseAudioLease, () => undefined);
      return;
    }

    void leasePromise.then(async (lease) => {
      if (operationGeneration !== playGeneration.current || appStateRef.current !== 'active') {
        await releaseAudioLease(lease);
        return;
      }
      audioLease.current = lease;
    }, () => {
      if (operationGeneration !== playGeneration.current) return;
      playGeneration.current += 1;
      pendingAutoPlayRef.current = false;
      cancelWebStartAttempt('timed-out');
      tryPausePlayer();
    });
  }

  async function toggle() {
    if (!uri) return;
    if (status.playing) {
      playGeneration.current += 1;
      cancelWebStartAttempt();
      tryPausePlayer();
      await releaseAudioLease();
    }
    else if (Platform.OS === 'web') {
      onManualPlay?.();
      startWebPlaybackFromGesture();
    }
    else {
      onManualPlay?.();
      if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration)) await trySeekPlayer(0);
      const operationGeneration = playGeneration.current + 1;
      playGeneration.current = operationGeneration;
      beginWebStartAttempt();
      let lease: AudioLease | undefined;
      try {
        lease = await audioSessionOrchestrator.acquire('study', 'study-play');
        if (operationGeneration !== playGeneration.current || appStateRef.current !== 'active') {
          await releaseAudioLease(lease);
          return;
        }
        audioLease.current = lease;
        onPlaybackStart?.();
        if (!tryPlayPlayer()) throw new Error('study_player_play_failed');
        setNativeStartFailed(false);
      } catch {
        if (operationGeneration === playGeneration.current) setNativeStartFailed(true);
        cancelWebStartAttempt();
        if (lease) await releaseAudioLease(lease);
      }
    }
  }

  const closeSpeedMenu = useCallback(() => {
    setSpeedMenuPosition(undefined);
    onSeekInteractionChange?.(false);
  }, [onSeekInteractionChange]);

  function measureSpeedButton(updateVisiblePosition: boolean) {
    speedButtonRef.current?.measureInWindow((x, y, width, height) => {
      const left = Math.max(spacing[2], Math.min(windowWidth - SPEED_MENU_WIDTH - spacing[2], x + width - SPEED_MENU_WIDTH));
      const above = y - SPEED_MENU_HEIGHT - spacing[2];
      const top = above >= spacing[2]
        ? above
        : Math.min(windowHeight - SPEED_MENU_HEIGHT - spacing[2], y + height + spacing[2]);
      const nextPosition = { left, top: Math.max(spacing[2], top) };
      speedMenuAnchorRef.current = nextPosition;
      if (updateVisiblePosition) setSpeedMenuPosition(nextPosition);
    });
  }

  function openSpeedMenu() {
    setSpeedMenuPosition(speedMenuAnchorRef.current ?? {
      left: Math.max(spacing[2], windowWidth - SPEED_MENU_WIDTH - spacing[5]),
      top: Math.max(spacing[2], windowHeight - SPEED_MENU_HEIGHT - spacing[5]),
    });
    onSeekInteractionChange?.(true);
    measureSpeedButton(true);
  }

  function selectSpeed(index: number) {
    setSpeedIndex(index);
    speedRef.current = speeds[index];
    trySetPlaybackRate(speeds[index]);
    closeSpeedMenu();
  }

  function retry() {
    cancelWebStartAttempt(Platform.OS === 'web' ? 'needs-gesture' : 'idle');
    loadTimeout.retry();
    onRetry?.();
    if (!uri) return;
    pendingAutoPlayRef.current = Platform.OS !== 'web' || webAudioUnlockedRef.current;
    if (!tryReplacePlayer(uri) || !trySetPlaybackRate(speeds[speedIndex])) {
      pendingAutoPlayRef.current = false;
    }
  }

  function beginScrub() {
    resumeAfterScrubRef.current = status.playing;
    if (status.playing) tryPausePlayer();
  }

  async function finishScrub(nextPosition: number) {
    const shouldResume = resumeAfterScrubRef.current;
    resumeAfterScrubRef.current = false;
    if (!await trySeekPlayer(nextPosition)) {
      await releaseAudioLease();
      return;
    }
    if (!shouldResume || appStateRef.current !== 'active') return;
    const operationGeneration = playGeneration.current + 1;
    playGeneration.current = operationGeneration;
    let lease: AudioLease | undefined;
    try {
      lease = await audioSessionOrchestrator.acquire('study', 'study-scrub-resume');
      if (operationGeneration !== playGeneration.current || appStateRef.current !== 'active') {
        await releaseAudioLease(lease);
        return;
      }
      audioLease.current = lease;
      onPlaybackStart?.();
      if (!tryPlayPlayer()) throw new Error('study_player_play_failed');
      setNativeStartFailed(false);
    } catch {
      if (Platform.OS !== 'web' && operationGeneration === playGeneration.current) setNativeStartFailed(true);
      if (lease) await releaseAudioLease(lease);
    }
  }

  function cancelScrub() {
    const shouldResume = resumeAfterScrubRef.current;
    resumeAfterScrubRef.current = false;
    if (!shouldResume || appStateRef.current !== 'active') return;
    const operationGeneration = playGeneration.current + 1;
    playGeneration.current = operationGeneration;
    void (async () => {
      let lease: AudioLease | undefined;
      try {
        lease = await audioSessionOrchestrator.acquire('study', 'study-scrub-cancel');
        if (operationGeneration !== playGeneration.current || appStateRef.current !== 'active') {
          await releaseAudioLease(lease);
          return;
        }
        audioLease.current = lease;
        onPlaybackStart?.();
        if (!tryPlayPlayer()) throw new Error('study_player_play_failed');
        setNativeStartFailed(false);
      } catch {
        if (Platform.OS !== 'web' && operationGeneration === playGeneration.current) setNativeStartFailed(true);
        if (lease) await releaseAudioLease(lease);
      }
    })();
  }

  const speedControl = (
    <Pressable
      accessibilityLabel={`播放速度 ${speeds[speedIndex]} 倍`}
      accessibilityState={{ disabled: integrated && !audioControllable, expanded: Boolean(speedMenuPosition) }}
      disabled={integrated && !audioControllable}
      onLayout={() => measureSpeedButton(false)}
      onPress={openSpeedMenu}
      ref={speedButtonRef}
      style={[styles.speed, integrated ? styles.integratedSpeed : null, integrated && !audioControllable ? styles.controlDisabled : null]}
    >
      <AppText style={styles.speedText} variant="caption">{speeds[speedIndex]}x</AppText>
    </Pressable>
  );

  return (
    <View style={[styles.root, integrated ? styles.integratedRoot : null]} testID="study-audio-player">
      {integrated ? (
        <>
          <View style={styles.integratedHeader}>
            <View style={[styles.labelRow, styles.integratedLabelRow]}>
              <Headphones color={colors.mutedForeground} size={15} />
              <AppText numberOfLines={1} style={styles.integratedLabel} variant="button">{label}</AppText>
              {tagColors.length ? <View accessibilityLabel={`已添加${tagColors.length}个标签`} style={styles.tagDots}>{tagColors.map((color, index) => <View key={`${color}-${index}`} style={[styles.tagDot, { backgroundColor: color }, index ? styles.tagDotOverlap : null]} />)}</View> : null}
            </View>
            {speedControl}
          </View>

          {!uri && resolving ? (
            <View style={styles.integratedStatus}>
              <ActivityIndicator color={colors.primary} size="small" />
              <View style={styles.errorCopy}><AppText variant="button">正在获取音频…</AppText><AppText variant="caption">文字学习内容已经可用。</AppText></View>
            </View>
          ) : !uri && generatedAudio ? (
            <View style={styles.integratedStatus}>
              <Headphones color={colors.primary} size={18} />
              <View style={styles.errorCopy}>
                <AppText variant="button">生成语音预留</AppText>
                <AppText variant="caption">OPI 题目按既定方向使用生成语音，本阶段不捆绑本地问题音频。</AppText>
              </View>
            </View>
          ) : audioFailed ? (
            <View style={styles.integratedStatus}>
              <AlertCircle color={resourceUnavailable ? colors.mutedForeground : colors.destructive} size={18} />
              <View style={styles.errorCopy}>
                <AppText variant="button">{resourceUnavailable ? resourceError ?? '音频暂不可用' : webStartTimedOut ? '音频启动超时' : loadTimeout.timedOut ? '音频加载超时' : '音频加载失败'}</AppText>
                <AppText variant="caption">{resourceUnavailable ? '可继续查看文字' : resourceError ?? (webStartTimedOut ? '浏览器未能开始播放；请重新加载后点击播放。' : loadTimeout.timedOut ? '连接可能已中断；重试会重新获取音频地址。' : '原文与题目仍可继续学习。')}</AppText>
              </View>
              {showResourceAction ? (
                <Pressable accessibilityLabel={!resourceAction || resourceAction === 'retry' ? '重试音频' : resourceActionLabel} onPress={recoverResource} style={styles.retry}>
                  <RotateCcw color={colors.destructive} size={15} />
                  <AppText color={colors.destructive} variant="caption">{resourceActionLabel}</AppText>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <View style={styles.integratedTimeline}>
              <AudioTimeline
                blockedExternalGesture={blockedExternalGesture}
                disabled={!status.isLoaded}
                duration={displayDuration}
                onInteractionChange={onSeekInteractionChange}
                onScrubCancel={cancelScrub}
                onScrubEnd={finishScrub}
                onScrubStart={beginScrub}
                position={status.currentTime}
                testID="question-audio-timeline"
              />
            </View>
          )}

          <View style={styles.integratedControls} testID="integrated-audio-controls">
            <View style={styles.sideControl}>
              <Pressable
                accessibilityLabel={waitingForFirstFrame ? '音频正在启动' : status.playing ? '暂停' : '播放'}
                accessibilityState={{ disabled: !audioControllable || waitingForFirstFrame }}
                disabled={!audioControllable || waitingForFirstFrame}
                onPress={() => { if (!status.playing) trackProductClick('audio_play'); void toggle(); }}
                style={({ pressed }) => [styles.integratedPlay, !audioControllable ? styles.controlDisabled : null, pressed ? styles.pressed : null]}
              >
                <GuideAnchor id="sentence-play" />{uri && !audioFailed && (!status.isLoaded || waitingForFirstFrame) ? (
                  <ActivityIndicator color={colors.primaryForeground} size="small" />
                ) : status.playing ? (
                  <Pause color={colors.primaryForeground} fill={colors.primaryForeground} size={18} />
                ) : (
                  <Play color={colors.primaryForeground} fill={colors.primaryForeground} size={18} style={styles.playIcon} />
                )}
              </Pressable>
            </View>
            {practiceControls ? <View style={styles.practiceControls}>{practiceControls}</View> : null}
          </View>
        </>
      ) : (
        <>
          <View style={styles.labelRow}>
            <Headphones color={colors.mutedForeground} size={14} />
            <AppText numberOfLines={1} style={styles.label} variant="caption">{label}</AppText>
            {tagColors.length ? <View accessibilityLabel={`已添加${tagColors.length}个标签`} style={styles.tagDots}>{tagColors.map((color, index) => <View key={`${color}-${index}`} style={[styles.tagDot, { backgroundColor: color }, index ? styles.tagDotOverlap : null]} />)}</View> : null}
          </View>

          {!uri && resolving ? (
            <View style={styles.generated}>
              <ActivityIndicator color={colors.primary} size="small" />
              <View style={styles.errorCopy}><AppText variant="button">正在获取音频…</AppText><AppText variant="caption">文字学习内容已经可用。</AppText></View>
            </View>
          ) : !uri && generatedAudio ? (
            <View style={styles.generated}>
              <Headphones color={colors.primary} size={18} />
              <View style={styles.errorCopy}>
                <AppText variant="button">生成语音预留</AppText>
                <AppText variant="caption">OPI 题目按既定方向使用生成语音，本阶段不捆绑本地问题音频。</AppText>
              </View>
            </View>
          ) : audioFailed ? (
            <View style={resourceUnavailable ? styles.generated : styles.error}>
              <AlertCircle color={resourceUnavailable ? colors.mutedForeground : colors.destructive} size={18} />
              <View style={styles.errorCopy}>
                <AppText variant="button">{resourceUnavailable ? resourceError ?? '音频暂不可用' : webStartTimedOut ? '音频启动超时' : loadTimeout.timedOut ? '音频加载超时' : '音频加载失败'}</AppText>
                <AppText variant="caption">{resourceUnavailable ? '可继续查看文字' : resourceError ?? (webStartTimedOut ? '浏览器未能开始播放；请重新加载后点击播放。' : loadTimeout.timedOut ? '连接可能已中断；重试会重新获取音频地址。' : '原文与题目仍可继续学习。')}</AppText>
              </View>
              {showResourceAction ? (
                <Pressable accessibilityLabel={!resourceAction || resourceAction === 'retry' ? '重试音频' : resourceActionLabel} onPress={recoverResource} style={styles.retry}>
                  <RotateCcw color={colors.destructive} size={15} />
                  <AppText color={colors.destructive} variant="caption">{resourceActionLabel}</AppText>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <View style={styles.playerRow}>
              <Pressable
                accessibilityLabel={waitingForFirstFrame ? '音频正在启动' : status.playing ? '暂停' : '播放'}
                disabled={!status.isLoaded || waitingForFirstFrame}
                onPress={() => { if (!status.playing) trackProductClick('audio_play'); void toggle(); }}
                style={({ pressed }) => [styles.play, pressed ? styles.pressed : null]}
              >
                {!status.isLoaded || waitingForFirstFrame ? (
                  <ActivityIndicator color={colors.primaryForeground} size="small" />
                ) : status.playing ? (
                  <Pause color={colors.primaryForeground} fill={colors.primaryForeground} size={18} />
                ) : (
                  <Play color={colors.primaryForeground} fill={colors.primaryForeground} size={18} style={styles.playIcon} />
                )}
              </Pressable>
              <View style={styles.timeline}>
                <AudioTimeline
                  blockedExternalGesture={blockedExternalGesture}
                  disabled={!status.isLoaded}
                  duration={displayDuration}
                  onInteractionChange={onSeekInteractionChange}
                  onScrubCancel={cancelScrub}
                  onScrubEnd={finishScrub}
                  onScrubStart={beginScrub}
                  position={status.currentTime}
                  testID="question-audio-timeline"
                />
              </View>
              {speedControl}
            </View>
          )}
        </>
      )}

      {nativeStartFailed ? <AppText accessibilityLiveRegion="polite" color={colors.destructive} variant="caption">音频暂时无法启动，请再次点击播放重试。</AppText> : null}

      <AppModal animationType="fade" onRequestClose={closeSpeedMenu} transparent visible={Boolean(speedMenuPosition)}>
        <View style={styles.modalLayer}>
          <Pressable accessibilityLabel="关闭倍速选择" onPressIn={closeSpeedMenu} style={StyleSheet.absoluteFill} />
          {speedMenuPosition ? (
            <View accessibilityLabel="播放速度选项" style={[styles.speedMenu, speedMenuPosition]} testID="speed-menu">
              {speeds.map((speed, index) => {
                const selected = index === speedIndex;
                return (
                  <Pressable accessibilityLabel={`${speed} 倍`} accessibilityState={{ selected }} key={speed} onPress={() => selectSpeed(index)} style={[styles.speedOption, selected ? styles.speedOptionSelected : null]}>
                    <AppText color={selected ? colors.primary : colors.foreground} style={styles.speedOptionText} variant="caption">{speed}x</AppText>
                    {selected ? <Check color={colors.primary} size={14} /> : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>
      </AppModal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignSelf: 'stretch' },
  integratedRoot: { backgroundColor: 'transparent', borderRadius: 0, borderWidth: 0, gap: spacing[4], padding: 0 },
  integratedHeader: { alignItems: 'center', flexDirection: 'row', gap: spacing[3] },
  integratedLabelRow: { flex: 1, marginBottom: 0, minWidth: 0 },
  integratedLabel: { flex: 1 },
  integratedTimeline: { minHeight: 52 },
  integratedControls: { alignItems: 'center', flexDirection: 'row', gap: spacing[3] },
  sideControl: { alignItems: 'center', gap: spacing[1], width: 44 },
  integratedPlay: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: radii.full, height: 44, justifyContent: 'center', width: 44 },
  practiceControls: { flex: 1, minWidth: 0 },
  integratedStatus: { alignItems: 'flex-start', flexDirection: 'row', gap: spacing[2.5], minHeight: 52, paddingVertical: spacing[1] },
  labelRow: { alignItems: 'center', flexDirection: 'row', gap: spacing[1.5], marginBottom: spacing[2] },
  label: { flex: 1, fontFamily: fonts.serifSemibold },
  tagDots: { alignItems: 'center', flexDirection: 'row', paddingRight: 2 },
  tagDot: { borderColor: colors.card, borderRadius: radii.full, borderWidth: 2, height: 13, width: 13 },
  tagDotOverlap: { marginLeft: -5 },
  playerRow: { alignItems: 'center', flexDirection: 'row', gap: spacing[3] },
  play: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: radii.full, height: 42, justifyContent: 'center', width: 42 },
  playIcon: { marginLeft: 2 },
  timeline: { flex: 1 },
  speed: { backgroundColor: colors.card, borderColor: colors.border, borderRadius: radii.full, borderWidth: 1, paddingHorizontal: spacing[2.5], paddingVertical: spacing[1.5] },
  integratedSpeed: { minWidth: 52 },
  speedText: { color: colors.foreground, fontFamily: fonts.monoRegular },
  modalLayer: { flex: 1 },
  speedMenu: { backgroundColor: colors.card80, borderColor: colors.border, borderRadius: radii.xl, borderWidth: 1, padding: spacing[1], position: 'absolute', width: SPEED_MENU_WIDTH, ...shadows.modal },
  speedOption: { alignItems: 'center', borderRadius: radii.lg, flexDirection: 'row', justifyContent: 'space-between', minHeight: 40, paddingHorizontal: spacing[3] },
  speedOptionSelected: { backgroundColor: colors.primary06 },
  speedOptionText: { fontFamily: fonts.monoRegular },
  error: { alignItems: 'flex-start', backgroundColor: 'rgba(219,43,51,0.08)', borderColor: 'rgba(219,43,51,0.25)', borderRadius: radii.xl, borderWidth: 1, flexDirection: 'row', gap: spacing[2.5], padding: spacing[3] },
  generated: { alignItems: 'flex-start', backgroundColor: colors.primary06, borderColor: colors.primary20, borderRadius: radii.xl, borderWidth: 1, flexDirection: 'row', gap: spacing[2.5], padding: spacing[3] },
  errorCopy: { flex: 1 },
  retry: { alignItems: 'center', flexDirection: 'row', gap: spacing[1], padding: spacing[1] },
  controlDisabled: { opacity: 0.42 },
  pressed: { opacity: 0.75, transform: [{ scale: 0.95 }] },
});
