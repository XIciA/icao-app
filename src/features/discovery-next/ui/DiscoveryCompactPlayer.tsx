import { isWideLayout } from '@/components/platform/adaptive-layout';
import { useSyncExternalStore, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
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

import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText } from '@/components/ui';
import {
  AlertCircle,
  Pause,
  Play,
  Repeat1,
  Repeat2,
  RotateCcw,
  SkipBack,
  SkipForward,
  Target,
} from '@/components/ui/icons';
import { colors, radii } from '@/theme';

import { formatPlaybackRate, formatReaderTime } from './helpers';
import type { DiscoveryCompactPlayerProps } from './types';

const THUMB_SIZE = 13;

function SeekFiveIcon({ direction, color }: { direction: 'back' | 'forward'; color: string }) {
  return (
    <View style={styles.seekIconBox}>
      {/* Flip wrapper View rather than Svg directly for native fidelity (DESIGN_SYSTEM §9.5) */}
      <View style={direction === 'forward' ? styles.mirrorX : undefined}>
        <RotateCcw color={color} size={21} strokeWidth={1.85} />
      </View>
      <View pointerEvents="none" style={styles.seekBadgeWrap}>
        <AppText color={color} style={styles.seekFiveNum}>
          5
        </AppText>
      </View>
    </View>
  );
}

const noSubscription = () => () => {};

export function DiscoveryCompactPlayer({
  mode,
  hasStartedAudio = false,
  visible,
  isPlaying,
  currentTimeSec: position, progress,
  durationSec,
  playbackRate,
  isLooping,
  currentUnitIndex,
  totalUnits,
  showLocateCurrent = false,
  locateCurrentLabel = '回到当前句',
  audioUnavailable = false,
  audioErrorMessage = '音频暂不可用 · 仍可完整阅读与查词',
  onTogglePlay,
  onPrevPress,
  onNextPress,
  onSpeedPress,
  onToggleLoop,
  onSeek,
  onSeekStart,
  onScrubPreview,
  onLocateCurrentPress,
  includeBottomInset = true,
  style,
  testID,
}: DiscoveryCompactPlayerProps) {
  const insets = useSafeAreaInsets();
  const { width, height } = useAppViewportDimensions();

  const shouldRender = visible !== undefined ? visible : mode === 'listen' || hasStartedAudio;

  const isWide = isWideLayout(width);
  const isNarrow = width <= 380;
  const isShort = height <= 540;
  const isShortLandscape = isShort && width >= 560;
  const isPhoneLandscape = height <= 440;

  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  // High-frequency player clock updates never have to rebuild hundreds of paragraph views.
  const currentTimeSec = useSyncExternalStore(progress?.subscribe ?? noSubscription,progress?.read ?? (()=>position),()=>position);
  const safeCurrent =
    Number.isFinite(currentTimeSec) && currentTimeSec >= 0
      ? safeDuration > 0
        ? Math.min(currentTimeSec, safeDuration)
        : currentTimeSec
      : 0;

  const [trackWidth, setTrackWidth] = useState(0);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const trackWidthRef = useRef(0);
  const trackPageXRef = useRef(0);
  const trackViewRef = useRef<View>(null);
  const scrubTimeRef = useRef<number | null>(null);

  const callbacksRef = useRef({ onSeek, onSeekStart, onScrubPreview });
  callbacksRef.current = { onSeek, onSeekStart, onScrubPreview };
  const durationRef = useRef(safeDuration);
  durationRef.current = safeDuration;
  const disabledRef = useRef(audioUnavailable || safeDuration <= 0);
  disabledRef.current = audioUnavailable || safeDuration <= 0;

  useEffect(() => {
    if (audioUnavailable) {
      scrubTimeRef.current = null;
      setScrubTime(null);
    }
  }, [audioUnavailable]);

  const measureTrack = useCallback(() => {
    trackViewRef.current?.measureInWindow((x, _y, w) => {
      if (Number.isFinite(x)) trackPageXRef.current = x;
      if (Number.isFinite(w) && w > 0) {
        trackWidthRef.current = w;
        setTrackWidth(w);
      }
    });
  }, []);

  const handleTrackLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextWidth = event.nativeEvent.layout.width;
      trackWidthRef.current = nextWidth;
      setTrackWidth(nextWidth);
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

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !disabledRef.current,
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          !disabledRef.current && Math.abs(gesture.dx) >= Math.abs(gesture.dy),
        onPanResponderGrant: (evt) => {
          if (disabledRef.current) return;
          measureTrack();
          const next = computeTimeFromEvent(evt);
          scrubTimeRef.current = next;
          setScrubTime(next);
          callbacksRef.current.onSeekStart?.();
          callbacksRef.current.onScrubPreview?.(next);
        },
        onPanResponderMove: (evt, gesture) => {
          if (disabledRef.current) return;
          const next = computeTimeFromEvent(evt, gesture.moveX || evt.nativeEvent.pageX);
          scrubTimeRef.current = next;
          setScrubTime(next);
          callbacksRef.current.onScrubPreview?.(next);
        },
        onPanResponderRelease: (evt, gesture) => {
          if (disabledRef.current) return;
          const committed =
            scrubTimeRef.current ??
            computeTimeFromEvent(evt, gesture.moveX || evt.nativeEvent.pageX);
          scrubTimeRef.current = null;
          setScrubTime(null);
          callbacksRef.current.onSeek(committed);
        },
        onPanResponderTerminate: () => {
          scrubTimeRef.current = null;
          setScrubTime(null);
        },
      }),
    [computeTimeFromEvent, measureTrack],
  );

  if (!shouldRender) return null;

  const displayTime = scrubTime !== null ? scrubTime : safeCurrent;
  const ratio = safeDuration > 0 ? Math.max(0, Math.min(1, displayTime / safeDuration)) : 0;
  const fillWidth = trackWidth > 0 ? ratio * trackWidth : 0;
  const thumbLeft =
    trackWidth > 0
      ? Math.max(0, Math.min(trackWidth - THUMB_SIZE, fillWidth - THUMB_SIZE / 2))
      : 0;

  const safeTotalUnits = Math.max(0, Math.floor(totalUnits));
  const clampedUnit =
    safeTotalUnits > 0
      ? Math.max(0, Math.min(safeTotalUnits - 1, Math.floor(Math.max(0, currentUnitIndex))))
      : 0;

  const isListen = mode === 'listen';
  const prevDisabled = audioUnavailable || (isListen && clampedUnit <= 0);
  const nextDisabled = audioUnavailable || (isListen && safeTotalUnits > 0 && clampedUnit >= safeTotalUnits - 1);

  const loopPrefix = isLooping ? (isListen ? '单句循环 · ' : '段落循环 · ') : '';
  const unitSuffix = isListen ? '句' : '段';
  const midStatusText =
    safeTotalUnits > 0
      ? `${loopPrefix}第 ${clampedUnit + 1} / ${safeTotalUnits} ${unitSuffix}`
      : '';

  const playAccessibilityLabel = isPlaying
    ? '暂停'
    : isListen && !isLooping
      ? '连续播放'
      : '播放';
  const prevLabel = isListen ? '上一句' : '后退 5 秒';
  const nextLabel = isListen ? '下一句' : '快进 5 秒';
  const loopLabel = isListen ? '单句循环' : '段落循环';
  const LoopIcon = isListen ? Repeat1 : Repeat2;

  const bottomPad = includeBottomInset
    ? Math.max(isPhoneLandscape ? 5 : isShort ? 6 : 10, insets.bottom)
    : isShort
      ? 6
      : 10;

  const horizontalPad = isShortLandscape
    ? Math.max(16, insets.left, insets.right)
    : isWide
      ? 24
      : isNarrow
        ? 10
        : 14;

  const accessibilityStep = safeDuration <= 30 ? 1 : 5;

  const scrubSection = (
    <View style={[styles.scrubWrap, isShortLandscape ? styles.scrubWrapLandscape : null]}>
      <View
        ref={trackViewRef}
        accessible
        accessibilityActions={[
          { name: 'increment', label: '快进' },
          { name: 'decrement', label: '后退' },
        ]}
        accessibilityLabel="播放进度"
        accessibilityRole="adjustable"
        accessibilityState={{ disabled: audioUnavailable || safeDuration <= 0 }}
        accessibilityValue={{
          min: 0,
          max: Math.max(0, Math.round(safeDuration)),
          now: Math.max(0, Math.round(displayTime)),
          text: `${formatReaderTime(displayTime)} / ${formatReaderTime(safeDuration)}`,
        }}
        onAccessibilityAction={(event) => {
          if (audioUnavailable || safeDuration <= 0) return;
          const delta =
            event.nativeEvent.actionName === 'increment' ? accessibilityStep : -accessibilityStep;
          const next = Math.max(0, Math.min(safeDuration, displayTime + delta));
          onSeek(next);
        }}
        onLayout={handleTrackLayout}
        style={[
          styles.scrubberHitArea,
          isShort ? styles.scrubberHitAreaShort : null,
          audioUnavailable ? styles.scrubberDisabled : null,
        ]}
        {...panResponder.panHandlers}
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

      <View style={[styles.timeRow, isShort ? styles.timeRowShort : null]}>
        <AppText style={styles.timeText}>{formatReaderTime(displayTime)}</AppText>

        <View style={styles.timeCenter}>
          {showLocateCurrent && onLocateCurrentPress ? (
            <Pressable
              accessibilityLabel={locateCurrentLabel}
              accessibilityRole="button"
              hitSlop={6}
              onPress={onLocateCurrentPress}
              style={({ pressed }) => [
                styles.locateBtn,
                isShort ? styles.locateBtnShort : null,
                pressed ? styles.pressedScale : null,
              ]}
            >
              <Target color={colors.primary} size={12} strokeWidth={2.1} />
              <AppText numberOfLines={1} style={styles.locateBtnText}>
                {locateCurrentLabel}
              </AppText>
            </Pressable>
          ) : midStatusText ? (
            <AppText
              numberOfLines={1}
              style={[styles.timeMid, isLooping ? styles.timeMidLoop : null]}
            >
              {midStatusText}
            </AppText>
          ) : null}
        </View>

        <AppText style={[styles.timeText, styles.timeRight]}>
          {formatReaderTime(safeDuration)}
        </AppText>
      </View>
    </View>
  );

  const controlsSection = (
    <View
      style={[
        styles.controlsRow,
        isWide ? styles.controlsRowWide : null,
        isShortLandscape ? styles.controlsRowLandscape : null,
      ]}
    >
      {/* 1. Speed */}
      <View style={[styles.ctrlSlot, isShortLandscape ? styles.ctrlSlotLandscapeWide : null]}>
        <Pressable
          accessibilityLabel={`播放倍速 ${formatPlaybackRate(playbackRate)}`}
          accessibilityRole="button"
          accessibilityState={{ disabled: audioUnavailable }}
          disabled={audioUnavailable}
          hitSlop={4}
          onPress={onSpeedPress}
          style={({ pressed }) => [
            styles.ctrlBtn,
            isShort ? styles.ctrlBtnShort : null,
            audioUnavailable ? styles.ctrlDisabled : null,
            pressed && !audioUnavailable ? styles.ctrlPressed : null,
          ]}
        >
          <AppText
            numberOfLines={1}
            style={[styles.speedText, isNarrow || isShort ? styles.speedTextCompact : null]}
          >
            {formatPlaybackRate(playbackRate)}
          </AppText>
        </Pressable>
      </View>

      {/* 2. Prev sentence / Rewind 5s */}
      <View style={[styles.ctrlSlot, isShortLandscape ? styles.ctrlSlotLandscape : null]}>
        <Pressable
          accessibilityLabel={prevLabel}
          accessibilityRole="button"
          accessibilityState={{ disabled: prevDisabled }}
          disabled={prevDisabled}
          hitSlop={4}
          onPress={onPrevPress}
          style={({ pressed }) => [
            styles.ctrlBtn,
            isShort ? styles.ctrlBtnShort : null,
            prevDisabled ? styles.ctrlDisabled : null,
            pressed && !prevDisabled ? styles.ctrlPressed : null,
          ]}
        >
          {isListen ? (
            <SkipBack color="#3A3A3C" size={20} strokeWidth={1.9} />
          ) : (
            <SeekFiveIcon color="#3A3A3C" direction="back" />
          )}
        </Pressable>
      </View>

      {/* 3. Main Play / Pause (Sole Blue Primary Control) */}
      <Pressable
        accessibilityLabel={playAccessibilityLabel}
        accessibilityRole="button"
        accessibilityState={{ disabled: audioUnavailable }}
        disabled={audioUnavailable}
        onPress={onTogglePlay}
        style={({ pressed }) => [
          styles.playMainBtn,
          isShort ? styles.playMainBtnShort : null,
          isPhoneLandscape ? styles.playMainBtnTiny : null,
          audioUnavailable ? styles.playMainDisabled : null,
          pressed && !audioUnavailable ? styles.playMainPressed : null,
        ]}
      >
        {isPlaying ? (
          <Pause
            color={audioUnavailable ? '#AEAEB2' : '#FFFFFF'}
            fill={audioUnavailable ? '#AEAEB2' : '#FFFFFF'}
            size={18}
            strokeWidth={1.8}
          />
        ) : (
          <Play
            color={audioUnavailable ? '#AEAEB2' : '#FFFFFF'}
            fill={audioUnavailable ? '#AEAEB2' : '#FFFFFF'}
            size={18}
            strokeWidth={1.8}
            style={styles.playTriangleNudge}
          />
        )}
      </Pressable>

      {/* 4. Next sentence / Forward 5s */}
      <View style={[styles.ctrlSlot, isShortLandscape ? styles.ctrlSlotLandscape : null]}>
        <Pressable
          accessibilityLabel={nextLabel}
          accessibilityRole="button"
          accessibilityState={{ disabled: nextDisabled }}
          disabled={nextDisabled}
          hitSlop={4}
          onPress={onNextPress}
          style={({ pressed }) => [
            styles.ctrlBtn,
            isShort ? styles.ctrlBtnShort : null,
            nextDisabled ? styles.ctrlDisabled : null,
            pressed && !nextDisabled ? styles.ctrlPressed : null,
          ]}
        >
          {isListen ? (
            <SkipForward color="#3A3A3C" size={20} strokeWidth={1.9} />
          ) : (
            <SeekFiveIcon color="#3A3A3C" direction="forward" />
          )}
        </Pressable>
      </View>

      {/* 5. Single-Sentence Loop / Paragraph Loop */}
      <View style={[styles.ctrlSlot, isShortLandscape ? styles.ctrlSlotLandscapeWide : null]}>
        <Pressable
          accessibilityLabel={loopLabel}
          accessibilityRole="button"
          accessibilityState={{ disabled: audioUnavailable, selected: isLooping }}
          disabled={audioUnavailable}
          hitSlop={4}
          onPress={onToggleLoop}
          style={({ pressed }) => [
            styles.ctrlBtn,
            isShort ? styles.ctrlBtnShort : null,
            isLooping && !audioUnavailable ? styles.ctrlBtnActive : null,
            audioUnavailable ? styles.ctrlDisabled : null,
            pressed && !audioUnavailable ? styles.ctrlPressed : null,
          ]}
        >
          <LoopIcon
            color={isLooping && !audioUnavailable ? colors.primary : '#3A3A3C'}
            size={19}
            strokeWidth={1.85}
          />
        </Pressable>
      </View>
    </View>
  );

  return (
    <View
      accessibilityLabel="音频播放器"
      style={[
        styles.container,
        {
          paddingBottom: bottomPad,
          paddingLeft: horizontalPad,
          paddingRight: horizontalPad,
          paddingTop: isPhoneLandscape ? 4 : isShort ? 5 : isWide ? 10 : 8,
        },
        style,
      ]}
      testID={testID}
    >
      <View style={[styles.inner, isShortLandscape ? styles.innerLandscape : null]}>
        {audioUnavailable ? (
          <View style={[styles.audioAlert, isShortLandscape ? styles.audioAlertLandscape : null]}>
            <AlertCircle color={colors.mutedForeground} size={14} strokeWidth={1.9} />
            <AppText numberOfLines={1} style={styles.audioAlertText}>
              {audioErrorMessage}
            </AppText>
          </View>
        ) : null}

        {isShortLandscape ? (
          <View style={styles.landscapeRow}>
            {controlsSection}
            {scrubSection}
          </View>
        ) : (
          <>
            {scrubSection}
            {controlsSection}
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Platform.OS === 'web' ? 'rgba(255, 255, 255, 0.94)' : 'rgba(255, 255, 255, 0.97)',
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
    width: '100%',
    ...Platform.select({
      web: {
        backdropFilter: 'blur(24px) saturate(185%)',
        boxShadow: '0 -2px 12px rgba(15, 23, 42, 0.04)',
      } as ViewStyle,
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: -2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
      },
      android: {
        elevation: 6,
      },
    }),
  },
  inner: {
    alignSelf: 'center',
    maxWidth: 740,
    width: '100%',
  },
  innerLandscape: {
    maxWidth: 920,
  },
  landscapeRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 24,
  },
  audioAlert: {
    alignItems: 'center',
    backgroundColor: 'rgba(60, 60, 67, 0.06)',
    borderRadius: 9,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    marginBottom: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  audioAlertLandscape: {
    marginBottom: 4,
    paddingVertical: 3,
  },
  audioAlertText: {
    color: colors.mutedForeground,
    flexShrink: 1,
    fontSize: 12,
    lineHeight: 16,
  },
  scrubWrap: {
    gap: 2,
    width: '100%',
  },
  scrubWrapLandscape: {
    flex: 1,
    minWidth: 180,
  },
  scrubberHitArea: {
    height: 24,
    justifyContent: 'center',
    position: 'relative',
    width: '100%',
    ...Platform.select({
      web: { cursor: 'pointer', touchAction: 'none', userSelect: 'none' } as ViewStyle,
    }),
  },
  scrubberHitAreaShort: {
    height: 20,
  },
  scrubberDisabled: {
    opacity: 0.42,
  },
  trackBase: {
    backgroundColor: 'rgba(60, 60, 67, 0.14)',
    borderRadius: radii.full,
    height: 3.5,
    left: 0,
    position: 'absolute',
    right: 0,
  },
  trackFill: {
    backgroundColor: colors.primary,
    borderRadius: radii.full,
    height: 3.5,
    left: 0,
    position: 'absolute',
  },
  thumb: {
    backgroundColor: '#FFFFFF',
    borderColor: colors.primary,
    borderRadius: radii.full,
    borderWidth: 2,
    height: THUMB_SIZE,
    position: 'absolute',
    width: THUMB_SIZE,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.18,
        shadowRadius: 3,
      },
      web: {
        boxShadow: '0 1px 4px rgba(15, 23, 42, 0.18)',
      } as ViewStyle,
      android: {
        elevation: 2,
      },
    }),
  },
  thumbActive: {
    transform: [{ scale: 1.2 }],
  },
  timeRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    minHeight: 28,
  },
  timeRowShort: {
    minHeight: 22,
  },
  timeText: {
    color: colors.tertiary,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
    lineHeight: 15,
    minWidth: 38,
  },
  timeRight: {
    textAlign: 'right',
  },
  timeCenter: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    minWidth: 0,
  },
  timeMid: {
    color: colors.mutedForeground,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    lineHeight: 15,
  },
  timeMidLoop: {
    color: colors.primary,
    fontWeight: '600',
  },
  locateBtn: {
    alignItems: 'center',
    backgroundColor: 'rgba(0, 122, 255, 0.11)',
    borderRadius: radii.full,
    flexDirection: 'row',
    gap: 4,
    height: 28,
    justifyContent: 'center',
    paddingHorizontal: 11,
  },
  locateBtnShort: {
    height: 24,
    paddingHorizontal: 10,
  },
  locateBtnText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 15,
  },
  controlsRow: {
    alignItems: 'center',
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 4,
    justifyContent: 'space-between',
    marginTop: 6,
    maxWidth: 440,
    width: '100%',
  },
  controlsRowWide: {
    gap: 10,
    maxWidth: 460,
  },
  controlsRowLandscape: {
    gap: 3,
    marginTop: 0,
    maxWidth: undefined,
    width: 'auto',
  },
  ctrlSlot: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  ctrlSlotLandscape: {
    flex: 0,
    width: 42,
  },
  ctrlSlotLandscapeWide: {
    flex: 0,
    width: 48,
  },
  ctrlBtn: {
    alignItems: 'center',
    borderRadius: radii.full,
    height: 40,
    justifyContent: 'center',
    minWidth: 40,
    paddingHorizontal: 8,
  },
  ctrlBtnShort: {
    height: 36,
    minWidth: 36,
    paddingHorizontal: 6,
  },
  ctrlBtnActive: {
    backgroundColor: 'rgba(0, 122, 255, 0.11)',
  },
  ctrlPressed: {
    backgroundColor: 'rgba(60, 60, 67, 0.08)',
    transform: [{ scale: 0.92 }],
  },
  ctrlDisabled: {
    opacity: 0.36,
  },
  speedText: {
    color: '#3A3A3C',
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    lineHeight: 18,
  },
  speedTextCompact: {
    fontSize: 12.5,
  },
  playMainBtn: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radii.full,
    height: 44,
    justifyContent: 'center',
    width: 44,
    ...Platform.select({
      ios: {
        shadowColor: colors.primary,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.28,
        shadowRadius: 8,
      },
      web: {
        boxShadow: '0 4px 12px rgba(0, 122, 255, 0.28)',
      } as ViewStyle,
      android: {
        elevation: 4,
      },
    }),
  },
  playMainBtnShort: {
    height: 40,
    width: 40,
  },
  playMainBtnTiny: {
    height: 38,
    width: 38,
  },
  playMainDisabled: {
    backgroundColor: '#E5E5EA',
    ...Platform.select({
      ios: { shadowOpacity: 0 },
      web: { boxShadow: 'none' } as ViewStyle,
      android: { elevation: 0 },
    }),
  },
  playMainPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.92 }],
  },
  playTriangleNudge: {
    marginLeft: 2,
  },
  pressedScale: {
    opacity: 0.82,
    transform: [{ scale: 0.95 }],
  },
  seekIconBox: {
    alignItems: 'center',
    height: 22,
    justifyContent: 'center',
    position: 'relative',
    width: 22,
  },
  mirrorX: {
    transform: [{ scaleX: -1 }],
  },
  seekBadgeWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 1,
  },
  seekFiveNum: {
    fontSize: 8.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
    lineHeight: 10,
  },
});
