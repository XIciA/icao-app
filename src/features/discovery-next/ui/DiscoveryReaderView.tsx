import { Image, type ImageLoadEventData } from 'expo-image';
import {
  forwardRef,
  Fragment,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText } from '@/components/ui';
import {
  Eye,
  EyeOff,
  History,
  Languages,
  Plane,
  Play,
  Radio,
  RadioTower,
} from '@/components/ui/icons';
import { colors, fonts, radii } from '@/theme';

import { DiscoveryCompactPlayer } from './DiscoveryCompactPlayer';
import {
  buildDiscoveryReadingBlocks,
  estimateLinesDuration,
  formatReaderTime,
  inferSpeakerRole,
  isHudsonCover,
  resolveImageSource,
  tokenizeEnglishText,
} from './helpers';
import type {
  DiscoveryCoverFocal,
  DiscoveryImageSource,
  DiscoveryReaderFontSize,
  DiscoveryReaderMode,
  DiscoveryReaderViewHandle,
  DiscoveryReaderViewProps,
  DiscoverySpeakerRole,
  DiscoveryWordCoordinate,
  DiscoveryWordPressContext,
} from './types';

const FONT_METRICS: Record<
  DiscoveryReaderFontSize,
  { en: TextStyle; zh: TextStyle }
> = {
  sm: {
    en: { fontSize: 15.5, lineHeight: 26 },
    zh: { fontSize: 13.5, lineHeight: 22 },
  },
  md: {
    en: { fontSize: 17, lineHeight: 29 },
    zh: { fontSize: 14.5, lineHeight: 23.5 },
  },
  lg: {
    en: { fontSize: 19, lineHeight: 33.5 },
    zh: { fontSize: 15.5, lineHeight: 25.5 },
  },
};

const ROLE_STYLES: Record<
  DiscoverySpeakerRole,
  { bg: string; fg: string; fallbackLabel: string }
> = {
  atc: { bg: 'rgba(0, 122, 255, 0.11)', fg: '#007AFF', fallbackLabel: '管制员' },
  crew: { bg: 'rgba(183, 118, 16, 0.12)', fg: '#9F6308', fallbackLabel: '机组' },
  other: { bg: 'rgba(118, 118, 128, 0.11)', fg: '#636366', fallbackLabel: '通话' },
};

function EqualizerBars({ playing, color }: { playing: boolean; color: string }) {
  const [reduceMotion, setReduceMotion] = useState(false);
  const bar1 = useRef(new Animated.Value(0.35)).current;
  const bar2 = useRef(new Animated.Value(0.8)).current;
  const bar3 = useRef(new Animated.Value(0.5)).current;

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduceMotion(Boolean(enabled));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!playing || reduceMotion) {
      bar1.stopAnimation();
      bar2.stopAnimation();
      bar3.stopAnimation();
      bar1.setValue(0.45);
      bar2.setValue(0.85);
      bar3.setValue(0.6);
      return;
    }

    const createPulse = (val: Animated.Value, duration: number, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(val, {
            toValue: 1,
            duration,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: false,
          }),
          Animated.timing(val, {
            toValue: 0.25,
            duration,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: false,
          }),
        ]),
      );

    const a1 = createPulse(bar1, 360, 0);
    const a2 = createPulse(bar2, 270, 90);
    const a3 = createPulse(bar3, 330, 170);
    a1.start();
    a2.start();
    a3.start();
    return () => {
      a1.stop();
      a2.stop();
      a3.stop();
    };
  }, [bar1, bar2, bar3, playing, reduceMotion]);

  return (
    <View accessible={false} style={styles.eqWrap}>
      {[bar1, bar2, bar3].map((anim, idx) => (
        <Animated.View
          key={idx}
          style={[
            styles.eqBar,
            {
              backgroundColor: color,
              height: anim.interpolate({
                inputRange: [0, 1],
                outputRange: [3, 12],
              }),
            },
          ]}
        />
      ))}
    </View>
  );
}

function ReaderHeroCover({
  source,
  focal,
  isWide,
  isShort,
  isPhoneLandscape,
}: {
  source: DiscoveryImageSource;
  focal?: DiscoveryCoverFocal;
  isWide: boolean;
  isShort: boolean;
  isPhoneLandscape: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const resolved = resolveImageSource(source);

  useEffect(() => {
    setFailed(false);
  }, [source]);

  if (!resolved || failed) return null;
  const hudson = isHudsonCover(source, focal);

  return (
    <View
      style={[
        styles.heroMedia,
        isWide ? styles.heroMediaWide : null,
        isShort ? styles.heroMediaShort : null,
        isPhoneLandscape ? styles.heroMediaTiny : null,
      ]}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Image
          accessible={false}
          contentFit="cover"
          contentPosition={hudson ? { left: '50%', top: '12%' } : { left: '50%', top: '45%' }}
          onError={() => setFailed(true)}
          source={resolved}
          style={styles.heroImg}
        />
      </View>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.heroHairline]} />
    </View>
  );
}

function ReaderFigure({
  source,
  caption,
  alt,
  aspectRatio: explicitRatio,
  isShort,
}: {
  source: DiscoveryImageSource;
  caption?: string;
  alt?: string;
  aspectRatio?: number;
  isShort: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [measuredRatio, setMeasuredRatio] = useState<number | undefined>(explicitRatio);
  const resolved = resolveImageSource(source);

  useEffect(() => {
    setFailed(false);
    setMeasuredRatio(explicitRatio);
  }, [source, explicitRatio]);

  if (!resolved || failed) return null;

  const ratio = measuredRatio && measuredRatio > 0 ? measuredRatio : 16 / 9;
  const isBanner = ratio > 4.5;

  const handleLoad = (event: ImageLoadEventData) => {
    const w = event.source?.width;
    const h = event.source?.height;
    if (w && h && w > 0 && h > 0) {
      setMeasuredRatio(w / h);
    }
  };

  return (
    <View style={styles.figure}>
      <View style={[styles.figureFrame, isBanner ? styles.figureFrameBanner : null]}>
        <Image
          accessibilityLabel={alt}
          accessible={Boolean(alt)}
          contentFit="contain"
          onError={() => setFailed(true)}
          onLoad={handleLoad}
          source={resolved}
          style={[
            styles.figureImg,
            isBanner
              ? styles.figureImgBanner
              : {
                  aspectRatio: Math.max(0.6, Math.min(4.5, ratio)),
                  maxHeight: isShort ? 260 : 420,
                },
          ]}
        />
      </View>
      {caption ? <AppText style={styles.figureCaption}>{caption}</AppText> : null}
    </View>
  );
}

function TokenizedSentence({
  text,
  lineIndex,
  groupId,
  mode,
  masked,
  hasStartedAudio,
  spokenWord,
  lookupWord,
  onWordPress,
}: {
  text: string;
  lineIndex: number;
  groupId?: string;
  mode: DiscoveryReaderMode;
  masked: boolean;
  hasStartedAudio: boolean;
  spokenWord?: DiscoveryWordCoordinate | null;
  lookupWord?: DiscoveryWordCoordinate | null;
  onWordPress?: (word: string, context: DiscoveryWordPressContext) => void;
}) {
  const tokens = useMemo(() => tokenizeEnglishText(text), [text]);

  return (
    <>
      {tokens.map((token, idx) => {
        if (token.kind !== 'word' || token.wordIndex === undefined) {
          return <Fragment key={idx}>{token.text}</Fragment>;
        }
        const wIdx = token.wordIndex;
        const isSpoken =
          !masked &&
          hasStartedAudio &&
          spokenWord != null &&
          spokenWord.lineIndex === lineIndex &&
          spokenWord.wordIndex === wIdx;
        const isLookup =
          !masked &&
          lookupWord != null &&
          lookupWord.lineIndex === lineIndex &&
          lookupWord.wordIndex === wIdx;

        return (
          <Text
            key={idx}
            onPress={
              masked || !onWordPress
                ? undefined
                : () => {
                    onWordPress(token.text, {
                      rawWord: token.text,
                      normalizedWord: token.normalized ?? token.text.toLowerCase(),
                      lineIndex,
                      wordIndex: wIdx,
                      groupId,
                      sentenceText: text,
                      mode,
                    });
                  }
            }
            suppressHighlighting={masked}
            style={
              isLookup
                ? styles.wordLookup
                : isSpoken
                  ? styles.wordSpoken
                  : undefined
            }
          >
            {token.text}
          </Text>
        );
      })}
    </>
  );
}

function SpeakerRoleIcon({ role, color }: { role: DiscoverySpeakerRole; color: string }) {
  if (role === 'atc') return <RadioTower color={color} size={12} strokeWidth={2} />;
  if (role === 'crew') return <Plane color={color} size={12} strokeWidth={2} />;
  return <Radio color={color} size={12} strokeWidth={2} />;
}

export const DiscoveryReaderView = forwardRef<DiscoveryReaderViewHandle, DiscoveryReaderViewProps>(
  function DiscoveryReaderView(
    {
      mode,
      title,
      subtitle,
      intro,
      recordingTypeLabel,
      source,
      byline,
      publishedDate,
      credits,
      cover,
      coverFocal,
      lines,
      durationSec,
      fontSize = 'md',
      hasStartedAudio = false,
      isPlaying = false,
      activeLineIndex = -1,
      spokenWord,
      lookupWord,
      audioUnavailable = false,
      savedReview,
      onReviewSavedPress,
      initialMasked = true,
      masked: controlledMasked,
      revealedLineIndices: controlledRevealed,
      onToggleAllMask,
      onToggleLineMask,
      showTimestamps = true,
      transcriptBarTitle,
      openTranslationLineIndices: controlledOpenLines,
      onToggleLineTranslation,
      openTranslationGroupIds: controlledOpenGroups,
      onToggleParagraphTranslation,
      onPlayLine,
      onPlayAll,
      onPlayParagraph,
      onWordPress,
      autoFollow = true,
      onUserScrollAwayChange,
      onScrollOffsetChange,
      player,
      footer,
      style,
      testID,
    },
    ref,
  ) {
    const insets = useSafeAreaInsets();
    const { width, height } = useAppViewportDimensions();
    const isWide = width >= 740;
    const isUltraNarrow = width <= 360;
    const isShort = height <= 540;
    const isPhoneLandscape = height <= 440;
    const isListen = mode === 'listen';

    const fontMetrics = FONT_METRICS[fontSize] ?? FONT_METRICS.md;

    // --- Uncontrolled / Controlled Mask State (ATC Listening blind-first default) ---
    const [internalMasked, setInternalMasked] = useState<boolean>(isListen ? initialMasked : false);
    const [internalRevealed, setInternalRevealed] = useState<number[]>([]);

    const isMaskedControlled = controlledMasked !== undefined;
    const effectiveAllMasked = isListen ? (isMaskedControlled ? controlledMasked : internalMasked) : false;

    const prevGlobalMaskRef = useRef(effectiveAllMasked);
    useEffect(() => {
      if (prevGlobalMaskRef.current !== effectiveAllMasked) {
        prevGlobalMaskRef.current = effectiveAllMasked;
        setInternalRevealed([]);
      }
    }, [effectiveAllMasked]);

    const revealedSet = useMemo(() => {
      const list = controlledRevealed ?? internalRevealed;
      return new Set<number>(list);
    }, [controlledRevealed, internalRevealed]);

    const isRowMasked = useCallback(
      (lineIdx: number) => effectiveAllMasked && !revealedSet.has(lineIdx),
      [effectiveAllMasked, revealedSet],
    );

    const handleToggleAllMask = useCallback(() => {
      const next = !effectiveAllMasked;
      if (!isMaskedControlled) {
        setInternalMasked(next);
      }
      if (controlledRevealed === undefined) {
        setInternalRevealed([]);
      }
      onToggleAllMask?.(next);
    }, [controlledRevealed, effectiveAllMasked, isMaskedControlled, onToggleAllMask]);

    const handleToggleLineMask = useCallback(
      (lineIdx: number, nextLineMasked: boolean) => {
        if (controlledRevealed === undefined) {
          const nextSet = new Set(internalRevealed);
          if (nextLineMasked) {
            nextSet.delete(lineIdx);
          } else {
            nextSet.add(lineIdx);
          }
          const nextArr = Array.from(nextSet);
          // Revealing the last remaining masked row restores full-text mode (V4 parity)
          if (!nextLineMasked && effectiveAllMasked && lines.length > 0 && nextArr.length >= lines.length) {
            setInternalRevealed([]);
            if (!isMaskedControlled) {
              setInternalMasked(false);
            }
            onToggleLineMask?.(lineIdx, nextLineMasked);
            onToggleAllMask?.(false);
            return;
          }
          setInternalRevealed(nextArr);
        }
        onToggleLineMask?.(lineIdx, nextLineMasked);
      },
      [
        controlledRevealed,
        effectiveAllMasked,
        internalRevealed,
        isMaskedControlled,
        lines.length,
        onToggleAllMask,
        onToggleLineMask,
      ],
    );

    // --- Uncontrolled / Controlled Translation State ---
    const [internalOpenLines, setInternalOpenLines] = useState<number[]>([]);
    const openLinesSet = useMemo(
      () => new Set<number>(controlledOpenLines ?? internalOpenLines),
      [controlledOpenLines, internalOpenLines],
    );

    const handleToggleLineTranslation = useCallback(
      (lineIdx: number) => {
        const nextOpen = !openLinesSet.has(lineIdx);
        if (controlledOpenLines === undefined) {
          setInternalOpenLines((prev) => {
            const set = new Set(prev);
            if (nextOpen) set.add(lineIdx);
            else set.delete(lineIdx);
            return Array.from(set);
          });
        }
        onToggleLineTranslation?.(lineIdx, nextOpen);
      },
      [controlledOpenLines, onToggleLineTranslation, openLinesSet],
    );

    const [internalOpenGroups, setInternalOpenGroups] = useState<string[]>([]);
    const openGroupsSet = useMemo(
      () => new Set<string>(controlledOpenGroups ?? internalOpenGroups),
      [controlledOpenGroups, internalOpenGroups],
    );

    const handleToggleParagraphTranslation = useCallback(
      (groupId: string) => {
        const nextOpen = !openGroupsSet.has(groupId);
        if (controlledOpenGroups === undefined) {
          setInternalOpenGroups((prev) => {
            const set = new Set(prev);
            if (nextOpen) set.add(groupId);
            else set.delete(groupId);
            return Array.from(set);
          });
        }
        onToggleParagraphTranslation?.(groupId, nextOpen);
      },
      [controlledOpenGroups, onToggleParagraphTranslation, openGroupsSet],
    );

    // --- Reading Paragraph Structure ---
    const readingStructure = useMemo(
      () => (isListen ? null : buildDiscoveryReadingBlocks(lines)),
      [isListen, lines],
    );

    const effectiveDuration = useMemo(() => {
      if (typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0) {
        return durationSec;
      }
      return estimateLinesDuration(lines);
    }, [durationSec, lines]);

    // --- Scroll Tracking, Auto-Follow & Locate Current ---
    const scrollRef = useRef<ScrollView>(null);
    const viewportHeightRef = useRef(0);
    const scrollYRef = useRef(0);
    const contentHeightRef = useRef(0);
    const bodyTopOffsetRef = useRef(0);
    const stickyBarHeightRef = useRef(52);
    const lineLayoutsRef = useRef<Map<number, { y: number; height: number }>>(new Map());
    const programmaticTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isProgrammaticScrollRef = useRef(false);
    const [userScrolledAway, setUserScrolledAway] = useState(false);

    useEffect(() => {
      lineLayoutsRef.current.clear();
    }, [mode, lines]);

    useEffect(() => {
      return () => {
        if (programmaticTimerRef.current) clearTimeout(programmaticTimerRef.current);
      };
    }, []);

    const updateScrolledAway = useCallback(
      (next: boolean) => {
        setUserScrolledAway((prev) => {
          if (prev === next) return prev;
          onUserScrollAwayChange?.(next);
          return next;
        });
      },
      [onUserScrollAwayChange],
    );

    const isLineInSafeZone = useCallback(
      (idx: number) => {
        const box = lineLayoutsRef.current.get(idx);
        const vpH = viewportHeightRef.current;
        if (!box || vpH <= 0) return true;
        const absTop = bodyTopOffsetRef.current + box.y;
        const absBottom = absTop + box.height;
        const padTop = isListen ? stickyBarHeightRef.current + 6 : 14;
        const padBottom = 18;
        const viewTop = scrollYRef.current + padTop;
        const viewBottom = scrollYRef.current + vpH - padBottom;
        if (box.height >= viewBottom - viewTop) {
          return absTop <= viewBottom - 24 && absBottom >= viewTop + 24;
        }
        return absTop >= viewTop && absBottom <= viewBottom;
      },
      [isListen],
    );

    const scrollToLine = useCallback(
      (idx: number, animated = true) => {
        const box = lineLayoutsRef.current.get(idx);
        const vpH = viewportHeightRef.current;
        if (!box || !scrollRef.current) return;
        const absTop = bodyTopOffsetRef.current + box.y;
        const minTop = isListen ? stickyBarHeightRef.current + 8 : 16;
        const desiredOffset =
          vpH > 0 ? Math.max(minTop, Math.min(vpH * 0.32, vpH - box.height - 20)) : minTop;
        const maxTop = Math.max(0, contentHeightRef.current - vpH);
        const nextY = Math.max(0, Math.min(maxTop > 0 ? maxTop : absTop, absTop - desiredOffset));

        isProgrammaticScrollRef.current = true;
        if (programmaticTimerRef.current) clearTimeout(programmaticTimerRef.current);
        scrollRef.current.scrollTo({ y: nextY, animated });
        programmaticTimerRef.current = setTimeout(
          () => {
            isProgrammaticScrollRef.current = false;
          },
          animated ? 650 : 80,
        );
        updateScrolledAway(false);
      },
      [isListen, updateScrolledAway],
    );

    const scrollToTop = useCallback((animated = true) => {
      scrollRef.current?.scrollTo({ y: 0, animated });
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        scrollToLine,
        scrollToTop,
      }),
      [scrollToLine, scrollToTop],
    );

    // A saved position can arrive before the text, header and viewport have
    // reported their sizes. Retry just that pending line as layout completes.
    const pendingFollow = useRef<number | null>(null);
    const finishFollow = useCallback(() => {
      const index = pendingFollow.current;
      if (index === null || !lineLayoutsRef.current.has(index) ||
          viewportHeightRef.current <= 0 || contentHeightRef.current <= 0 ||
          bodyTopOffsetRef.current <= 0) return;
      pendingFollow.current = null;
      if (!isLineInSafeZone(index)) scrollToLine(index, false);
    }, [isLineInSafeZone, scrollToLine]);

    // Auto-follow when activeLineIndex updates while playback is active
    const prevActiveIdxRef = useRef(activeLineIndex);
    useEffect(() => {
      if (!autoFollow || userScrolledAway || !hasStartedAudio) pendingFollow.current = null;
      if (activeLineIndex === prevActiveIdxRef.current) return;
      pendingFollow.current = null;
      prevActiveIdxRef.current = activeLineIndex;
      if (!hasStartedAudio || activeLineIndex < 0) return;

      if (autoFollow && !userScrolledAway) {
        if (!lineLayoutsRef.current.has(activeLineIndex) || viewportHeightRef.current <= 0 ||
            bodyTopOffsetRef.current <= 0 || contentHeightRef.current <= 0) {
          pendingFollow.current = activeLineIndex;
        } else if (!isLineInSafeZone(activeLineIndex)) {
          scrollToLine(activeLineIndex, true);
        }
      } else {
        updateScrolledAway(!isLineInSafeZone(activeLineIndex));
      }
    }, [
      activeLineIndex,
      autoFollow,
      hasStartedAudio,
      isLineInSafeZone,
      scrollToLine,
      updateScrolledAway,
      userScrolledAway,
    ]);

    useEffect(() => {
      if (!hasStartedAudio) {
        updateScrolledAway(false);
      }
    }, [hasStartedAudio, updateScrolledAway]);

    const handleScroll = useCallback(
      (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        const y = event.nativeEvent.contentOffset.y;
        scrollYRef.current = y;
        onScrollOffsetChange?.(y);
        if (isProgrammaticScrollRef.current || !hasStartedAudio || activeLineIndex < 0) return;
        updateScrolledAway(!isLineInSafeZone(activeLineIndex));
      },
      [activeLineIndex, hasStartedAudio, isLineInSafeZone, onScrollOffsetChange, updateScrolledAway],
    );

    const handleManualDragBegin = useCallback(() => {
      pendingFollow.current = null;
      if (isProgrammaticScrollRef.current) {
        isProgrammaticScrollRef.current = false;
        if (programmaticTimerRef.current) clearTimeout(programmaticTimerRef.current);
      }
    }, []);

    // --- Layout Padding Metrics ---
    const hPad = isWide ? 24 : isUltraNarrow ? 14 : 18;
    const playerVisible = Boolean(
      player && (player.visible !== undefined ? player.visible : isListen || (player.hasStartedAudio ?? hasStartedAudio)),
    );
    const scrollBottomPad =
      (isShort ? 28 : isWide ? 56 : 44) + (playerVisible ? 0 : insets.bottom);

    // --- Listening Header (STRICTLY NO source/publisher/credits attribution!) ---
    const renderListenHeader = () => {
      const introText = intro?.trim();
      const reviewLabel =
        savedReview?.label?.trim() ||
        (savedReview ? `上次练到第 ${savedReview.lineIndex + 1} 句 · 复听` : '');

      return (
        <View style={[styles.articleBlock, { paddingHorizontal: hPad }]}>
          <View
            style={[
              styles.listenIntro,
              isWide ? styles.listenIntroWide : null,
              isShort ? styles.listenIntroShort : null,
            ]}
          >
            {recordingTypeLabel?.trim() ? (
              <AppText style={styles.eyebrow}>{recordingTypeLabel.trim()}</AppText>
            ) : null}

            <AppText
              accessibilityRole="header"
              style={[
                styles.title,
                isWide ? styles.titleWide : null,
                isUltraNarrow ? styles.titleNarrow : null,
                isShort ? styles.titleShort : null,
                isPhoneLandscape ? styles.titleTiny : null,
              ]}
            >
              {title}
            </AppText>

            {subtitle?.trim() ? <AppText style={styles.subtitle}>{subtitle.trim()}</AppText> : null}

            {introText ? (
              <AppText
                style={[
                  styles.contextBrief,
                  isUltraNarrow || isShort ? styles.contextBriefCompact : null,
                ]}
              >
                {introText}
              </AppText>
            ) : null}

            {savedReview && !hasStartedAudio && onReviewSavedPress ? (
              <Pressable
                accessibilityLabel={reviewLabel}
                accessibilityRole="button"
                hitSlop={6}
                onPress={onReviewSavedPress}
                style={({ pressed }) => [styles.reviewEntry, pressed ? styles.pressedOpacity : null]}
              >
                <History color={colors.primary} size={14} strokeWidth={1.9} />
                <AppText style={styles.reviewEntryText}>{reviewLabel}</AppText>
              </Pressable>
            ) : null}
          </View>
        </View>
      );
    };

    // --- Sticky Transcript Bar (Listening only) ---
    const renderStickyTranscriptBar = () => {
      const leftLabel =
        transcriptBarTitle?.trim() || (effectiveAllMasked ? '盲听练习' : '通话原文');
      const toggleLabel = effectiveAllMasked ? '显示全文' : '隐藏原文';

      return (
        <View
          onLayout={(event) => {
            stickyBarHeightRef.current = event.nativeEvent.layout.height;
          }}
          style={styles.stickyOuter}
        >
          <View style={[styles.stickyInner, { paddingHorizontal: hPad }]}>
            <View style={[styles.transcriptBar, isShort ? styles.transcriptBarShort : null]}>
              <AppText numberOfLines={1} style={styles.transcriptBarTitle}>
                {leftLabel}
              </AppText>
              <Pressable
                accessibilityLabel={toggleLabel}
                accessibilityRole="button"
                accessibilityState={{ expanded: !effectiveAllMasked }}
                hitSlop={6}
                onPress={handleToggleAllMask}
                style={({ pressed }) => [
                  styles.transcriptToggleBtn,
                  effectiveAllMasked ? styles.transcriptToggleBtnMasked : null,
                  pressed ? styles.pressedScale : null,
                ]}
              >
                {effectiveAllMasked ? (
                  <Eye color={colors.primary} size={15} strokeWidth={1.9} />
                ) : (
                  <EyeOff color={colors.mutedForeground} size={15} strokeWidth={1.9} />
                )}
                <AppText
                  style={[
                    styles.transcriptToggleText,
                    effectiveAllMasked ? styles.transcriptToggleTextMasked : null,
                  ]}
                >
                  {toggleLabel}
                </AppText>
              </Pressable>
            </View>
          </View>
        </View>
      );
    };

    // --- Listening Dialogue Rows ---
    const renderAtcRows = () => (
      <View
        onLayout={(event) => {
          bodyTopOffsetRef.current = event.nativeEvent.layout.y;
          finishFollow();
        }}
        style={[
          styles.articleBlock,
          styles.bodyBlock,
          { paddingBottom: scrollBottomPad, paddingHorizontal: hPad },
        ]}
      >
        <View style={styles.atcList}>
          {lines.map((line, index) => {
            const role = inferSpeakerRole(line.who, line.role);
            const rolePalette = ROLE_STYLES[role];
            const roleLabel = line.who?.trim() || rolePalette.fallbackLabel;
            const masked = isRowMasked(index);
            const isIndividuallyPeeked = effectiveAllMasked && !masked;
            const hasZh = Boolean(line.zh && line.zh.trim().length > 0);
            const zhOpen = !masked && hasZh && openLinesSet.has(index);
            const isActive = hasStartedAudio && activeLineIndex === index;
            const isRowPlaying = isActive && isPlaying;
            const isLast = index === lines.length - 1;

            return (
              <Fragment key={line.id ?? `atc-${index}`}>
                {line.heading?.trim() ? (
                  <AppText style={styles.headingSub}>{line.heading.trim()}</AppText>
                ) : null}
                {line.image ? (
                  <ReaderFigure
                    alt={line.caption || line.heading}
                    aspectRatio={line.imageAspectRatio}
                    caption={line.caption}
                    isShort={isShort}
                    source={line.image}
                  />
                ) : null}

                <View
                  onLayout={(event) => {
                    const { y, height: h } = event.nativeEvent.layout;
                    lineLayoutsRef.current.set(index, { y, height: h });
                    finishFollow();
                  }}
                  style={[
                    styles.atcRow,
                    isWide ? styles.atcRowWide : null,
                    isUltraNarrow ? styles.atcRowNarrow : null,
                    isShort ? styles.atcRowShort : null,
                    isActive ? styles.atcRowActive : null,
                  ]}
                >
                  {isActive ? <View pointerEvents="none" style={styles.atcActiveBar} /> : null}

                  <Pressable
                    accessibilityLabel={`播放第 ${index + 1} 句`}
                    accessibilityRole="button"
                    hitSlop={4}
                    onPress={() => onPlayLine?.(index)}
                    style={({ pressed }) => [
                      styles.linePlayBtn,
                      isActive ? styles.linePlayBtnActive : null,
                      pressed ? styles.pressedScale : null,
                    ]}
                  >
                    {isRowPlaying ? (
                      <EqualizerBars color="#FFFFFF" playing />
                    ) : (
                      <Play
                        color={isActive ? '#FFFFFF' : '#3A3A3C'}
                        fill={isActive ? '#FFFFFF' : '#3A3A3C'}
                        size={14}
                        strokeWidth={1.8}
                        style={styles.playTriangleNudge}
                      />
                    )}
                  </Pressable>

                  <View style={styles.atcBody}>
                    <View style={styles.atcMeta}>
                      <View style={[styles.roleBadge, { backgroundColor: rolePalette.bg }]}>
                        <SpeakerRoleIcon color={rolePalette.fg} role={role} />
                        <AppText color={rolePalette.fg} style={styles.roleBadgeText}>
                          {roleLabel}
                        </AppText>
                      </View>

                      {showTimestamps ? (
                        <AppText style={styles.lineTime}>{formatReaderTime(line.start)}</AppText>
                      ) : null}

                      <View style={styles.metaSpacer} />

                      {!masked ? (
                        <View style={styles.atcOps}>
                          {isIndividuallyPeeked ? (
                            <Pressable
                              accessibilityLabel={`重新隐藏第 ${index + 1} 句`}
                              accessibilityRole="button"
                              hitSlop={6}
                              onPress={() => handleToggleLineMask(index, true)}
                              style={({ pressed }) => [
                                styles.remaskBtn,
                                pressed ? styles.pressedOpacity : null,
                              ]}
                            >
                              <AppText style={styles.remaskBtnText}>隐藏</AppText>
                            </Pressable>
                          ) : null}

                          {hasZh ? (
                            <Pressable
                              accessibilityLabel={`${zhOpen ? '收起' : '展开'}第 ${index + 1} 句译文`}
                              accessibilityRole="button"
                              accessibilityState={{ expanded: zhOpen }}
                              hitSlop={6}
                              onPress={() => handleToggleLineTranslation(index)}
                              style={({ pressed }) => [
                                styles.zhToggleBtn,
                                zhOpen ? styles.zhToggleBtnOpen : null,
                                pressed ? styles.pressedOpacity : null,
                              ]}
                            >
                              <AppText
                                style={[
                                  styles.zhToggleText,
                                  zhOpen ? styles.zhToggleTextOpen : null,
                                ]}
                              >
                                译
                              </AppText>
                            </Pressable>
                          ) : null}
                        </View>
                      ) : null}
                    </View>

                    {/* In-place height-preserving slot: English text stays in layout flow at opacity 0 while masked */}
                    <View style={styles.lineContentSlot}>
                      <Text
                        accessible={!masked}
                        accessibilityElementsHidden={masked}
                        importantForAccessibility={masked ? 'no-hide-descendants' : 'auto'}
                        selectable={false}
                        style={[
                          styles.englishText,
                          fontMetrics.en,
                          masked ? styles.maskedHiddenText : null,
                        ]}
                      >
                        <TokenizedSentence
                          hasStartedAudio={hasStartedAudio}
                          lineIndex={index}
                          lookupWord={lookupWord}
                          masked={masked}
                          mode="listen"
                          onWordPress={onWordPress}
                          spokenWord={spokenWord}
                          text={line.en}
                        />
                      </Text>

                      {masked ? (
                        <Pressable
                          accessibilityLabel={`查看第 ${index + 1} 句原文`}
                          accessibilityRole="button"
                          onPress={() => handleToggleLineMask(index, false)}
                          style={({ pressed }) => [
                            StyleSheet.absoluteFill,
                            styles.revealOverlay,
                            isActive ? styles.revealOverlayActive : null,
                            pressed ? styles.revealOverlayPressed : null,
                          ]}
                        >
                          <Eye
                            color={isActive ? colors.primary : colors.mutedForeground}
                            size={15}
                            strokeWidth={1.85}
                          />
                          <AppText
                            style={[
                              styles.revealOverlayText,
                              isActive ? styles.revealOverlayTextActive : null,
                            ]}
                          >
                            查看本句
                          </AppText>
                        </Pressable>
                      ) : null}
                    </View>

                    {zhOpen && line.zh ? (
                      <AppText
                        style={[
                          styles.atcZh,
                          fontMetrics.zh,
                          isActive ? styles.atcZhActive : null,
                        ]}
                      >
                        {line.zh}
                      </AppText>
                    ) : null}
                  </View>

                  {!isLast && !isActive ? (
                    <View
                      pointerEvents="none"
                      style={[
                        styles.atcDivider,
                        isWide ? styles.atcDividerWide : null,
                        isUltraNarrow ? styles.atcDividerNarrow : null,
                      ]}
                    />
                  ) : null}
                </View>
              </Fragment>
            );
          })}
        </View>
        {footer}
      </View>
    );

    // --- Aviation Reading Content (RETAINS publication source / byline / date / credits!) ---
    const renderReadingContent = () => {
      const mag = readingStructure;
      const paraCount = mag?.paragraphs.length ?? 0;
      const readEyebrow = source?.trim() || '航空英语精读';
      const resumeLabel =
        savedReview?.label?.trim() ||
        (savedReview && typeof savedReview.timeSec === 'number'
          ? `继续上次 · ${formatReaderTime(savedReview.timeSec)}`
          : savedReview
            ? `继续上次 · 第 ${savedReview.lineIndex + 1} 句`
            : '');

      const metaParts: string[] = [];
      if (effectiveDuration > 0) metaParts.push(formatReaderTime(effectiveDuration));
      if (paraCount > 0) metaParts.push(`共 ${paraCount} 段`);
      if (byline?.trim()) metaParts.push(byline.trim());
      if (publishedDate?.trim()) metaParts.push(publishedDate.trim());

      return (
        <View
          style={[
            styles.articleBlock,
            styles.bodyBlock,
            { paddingBottom: scrollBottomPad, paddingHorizontal: hPad },
          ]}
        >
          <View style={[styles.readHeader, isShort ? styles.readHeaderShort : null]}>
            {cover ? (
              <ReaderHeroCover
                focal={coverFocal}
                isPhoneLandscape={isPhoneLandscape}
                isShort={isShort}
                isWide={isWide}
                source={cover}
              />
            ) : null}

            <AppText style={styles.eyebrow}>{readEyebrow}</AppText>

            <AppText
              accessibilityRole="header"
              style={[
                styles.title,
                isWide ? styles.titleWide : null,
                isUltraNarrow ? styles.titleNarrow : null,
                isShort ? styles.titleShort : null,
              ]}
            >
              {title}
            </AppText>

            {subtitle?.trim() ? <AppText style={styles.subtitle}>{subtitle.trim()}</AppText> : null}

            {metaParts.length > 0 ? (
              <View style={styles.metaRow}>
                {metaParts.map((part, idx) => (
                  <Fragment key={`${idx}-${part}`}>
                    {idx > 0 ? <View style={styles.metaDot} /> : null}
                    <AppText style={styles.metaText}>{part}</AppText>
                  </Fragment>
                ))}
              </View>
            ) : null}

            {/* Top「听全文」CTA automatically collapses once audio playback has started */}
            {!hasStartedAudio ? (
              <View style={[styles.readHeroActions, isShort ? styles.readHeroActionsShort : null]}>
                <Pressable
                  accessibilityLabel="听全文"
                  accessibilityRole="button"
                  accessibilityState={{ disabled: audioUnavailable }}
                  disabled={audioUnavailable}
                  onPress={() => onPlayAll?.()}
                  style={({ pressed }) => [
                    styles.listenAllBtn,
                    audioUnavailable ? styles.listenAllBtnDisabled : null,
                    pressed && !audioUnavailable ? styles.pressedScale : null,
                  ]}
                >
                  <Play
                    color={audioUnavailable ? '#8E8E93' : '#FFFFFF'}
                    fill={audioUnavailable ? '#8E8E93' : '#FFFFFF'}
                    size={14}
                    strokeWidth={1.8}
                    style={styles.playTriangleNudge}
                  />
                  <AppText
                    color={audioUnavailable ? '#8E8E93' : '#FFFFFF'}
                    style={styles.listenAllBtnText}
                  >
                    听全文
                  </AppText>
                </Pressable>

                {savedReview && onReviewSavedPress ? (
                  <Pressable
                    accessibilityLabel={resumeLabel}
                    accessibilityRole="button"
                    disabled={audioUnavailable}
                    onPress={onReviewSavedPress}
                    style={({ pressed }) => [
                      styles.resumePillBtn,
                      audioUnavailable ? styles.ctrlDisabled : null,
                      pressed && !audioUnavailable ? styles.pressedScale : null,
                    ]}
                  >
                    <History color={colors.primary} size={14} strokeWidth={1.9} />
                    <AppText color={colors.primary} style={styles.resumePillText}>
                      {resumeLabel}
                    </AppText>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>

          <View
            onLayout={(event) => {
              bodyTopOffsetRef.current = event.nativeEvent.layout.y;
              finishFollow();
            }}
            style={styles.magBody}
          >
            {mag?.blocks.map((block, blockIdx) => {
              if (block.type === 'heading') {
                return (
                  <AppText
                    key={block.key}
                    accessibilityRole="header"
                    style={[
                      block.major ? styles.headingMajor : styles.headingSub,
                      blockIdx === 0 ? styles.firstHeading : null,
                    ]}
                  >
                    {block.text}
                  </AppText>
                );
              }

              if (block.type === 'figure') {
                return (
                  <ReaderFigure
                    key={block.key}
                    alt={block.alt}
                    aspectRatio={block.aspectRatio}
                    caption={block.caption}
                    isShort={isShort}
                    source={block.source}
                  />
                );
              }

              const para = block;
              const zhOpen = para.hasTranslation && openGroupsSet.has(para.groupId);

              return (
                <View
                  key={`para-${para.paragraphIndex}-${para.groupId}`}
                  onLayout={(event) => {
                    const { y, height: h } = event.nativeEvent.layout;
                    for (let k = 0; k < para.lines.length; k += 1) {
                      lineLayoutsRef.current.set(para.lines[k].lineIndex, { y, height: h });
                    }
                    finishFollow();
                  }}
                  style={styles.para}
                >
                  <Text selectable={false} style={[styles.englishText, fontMetrics.en]}>
                    {para.lines.map((sentence, sIdx) => {
                      const isSentActive =
                        hasStartedAudio && activeLineIndex === sentence.lineIndex;
                      return (
                        <Fragment key={sentence.id ?? `sent-${sentence.lineIndex}`}>
                          <Text style={isSentActive ? styles.activeSentence : undefined}>
                            <TokenizedSentence
                              groupId={para.groupId}
                              hasStartedAudio={hasStartedAudio}
                              lineIndex={sentence.lineIndex}
                              lookupWord={lookupWord}
                              masked={false}
                              mode="read"
                              onWordPress={onWordPress}
                              spokenWord={spokenWord}
                              text={sentence.en}
                            />
                          </Text>
                          {sIdx < para.lines.length - 1 ? ' ' : null}
                        </Fragment>
                      );
                    })}
                  </Text>

                  {/* Flat minimal paragraph-end controls with clear gap below last line of English words */}
                  <View style={styles.paraActions}>
                    <Pressable
                      accessibilityLabel={`从第 ${para.paragraphIndex + 1} 段开始听`}
                      accessibilityRole="button"
                      disabled={audioUnavailable}
                      hitSlop={{ top: 2, right: 6, bottom: 10, left: 4 }}
                      onPress={() => onPlayParagraph?.(para.groupId, para.startLineIndex)}
                      style={({ pressed }) => [
                        styles.paraBtn,
                        audioUnavailable ? styles.ctrlDisabled : null,
                        pressed && !audioUnavailable ? styles.paraBtnPressed : null,
                      ]}
                    >
                      <Play
                        color={colors.mutedForeground}
                        fill={colors.mutedForeground}
                        size={10}
                        strokeWidth={1.8}
                      />
                      <AppText style={styles.paraBtnText}>从这里听</AppText>
                    </Pressable>

                    {para.hasTranslation ? (
                      <Pressable
                        accessibilityLabel={zhOpen ? '收起译文' : '译文'}
                        accessibilityRole="button"
                        accessibilityState={{ expanded: zhOpen }}
                        hitSlop={{ top: 2, right: 6, bottom: 10, left: 4 }}
                        onPress={() => handleToggleParagraphTranslation(para.groupId)}
                        style={({ pressed }) => [
                          styles.paraBtn,
                          pressed ? styles.paraBtnPressed : null,
                        ]}
                      >
                        <Languages
                          color={zhOpen ? colors.primary : colors.mutedForeground}
                          size={12.5}
                          strokeWidth={1.9}
                        />
                        <AppText
                          style={[
                            styles.paraBtnText,
                            zhOpen ? styles.paraBtnTextActive : null,
                          ]}
                        >
                          {zhOpen ? '收起译文' : '译文'}
                        </AppText>
                      </Pressable>
                    ) : null}
                  </View>

                  {zhOpen ? (
                    <View style={styles.paraZhBox}>
                      <Text style={[styles.paraZhText, fontMetrics.zh]}>
                        {para.lines.map((sentence) => {
                          if (!sentence.zh) return null;
                          const isSentActive =
                            hasStartedAudio && activeLineIndex === sentence.lineIndex;
                          return (
                            <Text
                              key={`zh-${sentence.lineIndex}`}
                              style={isSentActive ? styles.activeZhSentence : undefined}
                            >
                              {sentence.zh}
                            </Text>
                          );
                        })}
                      </Text>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>

          {credits?.trim() ? (
            <View style={styles.creditsWrap}>
              <AppText style={styles.creditsText}>{credits.trim()}</AppText>
            </View>
          ) : null}

          {footer}
        </View>
      );
    };

    const resolvedPlayerShowLocate =
      player?.showLocateCurrent !== undefined
        ? player.showLocateCurrent
        : Boolean(hasStartedAudio && userScrolledAway && activeLineIndex >= 0);

    const handleLocateCurrent = useCallback(() => {
      if (activeLineIndex >= 0) {
        scrollToLine(activeLineIndex, true);
      }
      player?.onLocateCurrentPress?.();
    }, [activeLineIndex, player, scrollToLine]);

    return (
      <View style={[styles.viewport, style]} testID={testID}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={(_w, h) => {
            contentHeightRef.current = h;
            finishFollow();
          }}
          onLayout={(event) => {
            viewportHeightRef.current = event.nativeEvent.layout.height;
            finishFollow();
          }}
          onScroll={handleScroll}
          onScrollBeginDrag={handleManualDragBegin}
          scrollEventThrottle={32}
          showsVerticalScrollIndicator={false}
          stickyHeaderIndices={isListen ? [1] : undefined}
          style={styles.scroll}
        >
          {isListen ? renderListenHeader() : renderReadingContent()}
          {isListen ? renderStickyTranscriptBar() : null}
          {isListen ? renderAtcRows() : null}
        </ScrollView>

        {player ? (
          <DiscoveryCompactPlayer
            {...player}
            hasStartedAudio={player.hasStartedAudio ?? hasStartedAudio}
            mode={mode}
            onLocateCurrentPress={handleLocateCurrent}
            showLocateCurrent={resolvedPlayerShowLocate}
          />
        ) : null}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  viewport: {
    backgroundColor: colors.background,
    flex: 1,
    minHeight: 0,
    width: '100%',
  },
  scroll: {
    flex: 1,
    minHeight: 0,
    width: '100%',
  },
  scrollContent: {
    flexGrow: 1,
  },
  articleBlock: {
    alignSelf: 'center',
    maxWidth: 680,
    width: '100%',
  },
  bodyBlock: {
    paddingTop: 4,
  },

  // --- Shared Header Typography ---
  eyebrow: {
    color: colors.mutedForeground,
    fontSize: 13,
    fontWeight: '500',
    letterSpacing: 0.06,
    lineHeight: 18,
    marginBottom: 6,
  },
  title: {
    color: colors.foreground,
    fontSize: 23,
    fontWeight: '700',
    letterSpacing: -0.55,
    lineHeight: 29,
  },
  titleWide: {
    fontSize: 27,
    lineHeight: 34,
  },
  titleNarrow: {
    fontSize: 20.5,
    lineHeight: 26,
  },
  titleShort: {
    fontSize: 21,
    lineHeight: 26,
  },
  titleTiny: {
    fontSize: 19,
    lineHeight: 24,
  },
  subtitle: {
    color: colors.mutedForeground,
    fontSize: 14.5,
    lineHeight: 21.5,
    marginTop: 7,
  },

  // --- ATC Listening Direct-Entry Header (Pure White Canvas, NO Gray Box, NO Source) ---
  listenIntro: {
    borderBottomColor: colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingBottom: 14,
    paddingTop: 6,
  },
  listenIntroWide: {
    paddingBottom: 16,
    paddingTop: 14,
  },
  listenIntroShort: {
    paddingBottom: 8,
    paddingTop: 4,
  },
  contextBrief: {
    color: colors.mutedForeground,
    fontSize: 14.5,
    lineHeight: 23,
    marginTop: 10,
  },
  contextBriefCompact: {
    fontSize: 13.5,
    lineHeight: 20.5,
    marginTop: 6,
  },
  reviewEntry: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: 8,
    flexDirection: 'row',
    gap: 5,
    marginTop: 6,
    minHeight: 36,
    paddingHorizontal: 2,
    paddingVertical: 6,
  },
  reviewEntryText: {
    color: colors.primary,
    fontSize: 13.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    lineHeight: 18,
  },

  // --- Sticky Transcript Bar ---
  stickyOuter: {
    backgroundColor: Platform.OS === 'web' ? 'rgba(255, 255, 255, 0.94)' : 'rgba(255, 255, 255, 0.97)',
    width: '100%',
    zIndex: 10,
    ...Platform.select({
      web: { backdropFilter: 'blur(16px)' } as ViewStyle,
    }),
  },
  stickyInner: {
    alignSelf: 'center',
    maxWidth: 680,
    width: '100%',
  },
  transcriptBar: {
    alignItems: 'center',
    borderBottomColor: colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  transcriptBarShort: {
    paddingVertical: 5,
  },
  transcriptBarTitle: {
    color: colors.mutedForeground,
    flex: 1,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    lineHeight: 20,
  },
  transcriptToggleBtn: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row',
    gap: 5,
    height: 36,
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  transcriptToggleBtnMasked: {
    backgroundColor: colors.primary10,
  },
  transcriptToggleText: {
    color: colors.mutedForeground,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
  },
  transcriptToggleTextMasked: {
    color: colors.primary,
    fontWeight: '600',
  },

  // --- ATC Listening Dialogue Rows ---
  atcList: {
    gap: 2,
    paddingTop: 2,
  },
  atcRow: {
    alignItems: 'flex-start',
    borderRadius: 16,
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 10,
    paddingVertical: 15,
    position: 'relative',
  },
  atcRowWide: {
    gap: 14,
    paddingHorizontal: 13,
    paddingVertical: 16,
  },
  atcRowNarrow: {
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 14,
  },
  atcRowShort: {
    paddingVertical: 12,
  },
  atcRowActive: {
    backgroundColor: 'rgba(0, 122, 255, 0.055)',
  },
  atcActiveBar: {
    backgroundColor: colors.primary,
    borderRadius: radii.full,
    bottom: 14,
    left: 2,
    position: 'absolute',
    top: 14,
    width: 3,
  },
  atcDivider: {
    backgroundColor: colors.border,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
    left: 64,
    position: 'absolute',
    right: 10,
  },
  atcDividerWide: {
    left: 68,
    right: 14,
  },
  atcDividerNarrow: {
    left: 58,
    right: 8,
  },
  linePlayBtn: {
    alignItems: 'center',
    backgroundColor: colors.secondary,
    borderRadius: radii.full,
    height: 40,
    justifyContent: 'center',
    marginTop: 2,
    width: 40,
  },
  linePlayBtnActive: {
    backgroundColor: colors.primary,
    ...Platform.select({
      ios: {
        shadowColor: colors.primary,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.26,
        shadowRadius: 6,
      },
      web: {
        boxShadow: '0 2px 8px rgba(0, 122, 255, 0.26)',
      } as ViewStyle,
      android: {
        elevation: 2,
      },
    }),
  },
  playTriangleNudge: {
    marginLeft: 1.5,
  },
  eqWrap: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: 2,
    height: 12,
    justifyContent: 'center',
  },
  eqBar: {
    borderRadius: radii.full,
    width: 2.2,
  },
  atcBody: {
    flex: 1,
    minWidth: 0,
  },
  atcMeta: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    marginBottom: 6,
    minHeight: 28,
  },
  roleBadge: {
    alignItems: 'center',
    borderRadius: 6,
    flexDirection: 'row',
    gap: 4,
    height: 22,
    paddingHorizontal: 8,
  },
  roleBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: -0.06,
    lineHeight: 16,
  },
  lineTime: {
    color: colors.tertiary,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    lineHeight: 16,
  },
  metaSpacer: {
    flex: 1,
  },
  atcOps: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  remaskBtn: {
    alignItems: 'center',
    backgroundColor: 'rgba(60, 60, 67, 0.055)',
    borderRadius: radii.full,
    height: 28,
    justifyContent: 'center',
    minWidth: 42,
    paddingHorizontal: 9,
  },
  remaskBtnText: {
    color: colors.mutedForeground,
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 15,
  },
  zhToggleBtn: {
    alignItems: 'center',
    backgroundColor: colors.secondary,
    borderRadius: radii.full,
    height: 28,
    justifyContent: 'center',
    minWidth: 34,
    paddingHorizontal: 9,
  },
  zhToggleBtnOpen: {
    backgroundColor: 'rgba(0, 122, 255, 0.11)',
  },
  zhToggleText: {
    color: colors.mutedForeground,
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 15,
  },
  zhToggleTextOpen: {
    color: colors.primary,
    fontWeight: '600',
  },
  lineContentSlot: {
    minHeight: 36,
    position: 'relative',
  },
  englishText: {
    color: colors.foreground,
    fontFamily: fonts.sansRegular,
    fontWeight: '400',
    letterSpacing: -0.08,
  },
  maskedHiddenText: {
    opacity: 0,
  },
  revealOverlay: {
    alignItems: 'center',
    backgroundColor: 'rgba(118, 118, 128, 0.065)',
    borderRadius: 10,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  revealOverlayActive: {
    backgroundColor: 'rgba(0, 122, 255, 0.11)',
  },
  revealOverlayPressed: {
    backgroundColor: '#EFEFF4',
    transform: [{ scale: 0.985 }],
  },
  revealOverlayText: {
    color: colors.mutedForeground,
    fontSize: 14,
    fontWeight: '500',
    lineHeight: 19,
  },
  revealOverlayTextActive: {
    color: colors.primary,
  },
  atcZh: {
    color: colors.mutedForeground,
    marginTop: 5,
  },
  atcZhActive: {
    color: '#3A3A3C',
  },

  // --- Shared Word-Level Highlights (Zero Width Shift!) ---
  wordSpoken: {
    backgroundColor: 'rgba(0, 122, 255, 0.16)',
    color: colors.foreground,
  },
  wordLookup: {
    backgroundColor: 'rgba(0, 122, 255, 0.22)',
    color: colors.primary,
  },

  // --- Aviation Reading Header & Hero ---
  readHeader: {
    borderBottomColor: colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: 18,
    paddingBottom: 20,
    paddingTop: 6,
  },
  readHeaderShort: {
    marginBottom: 14,
    paddingBottom: 14,
  },
  heroMedia: {
    aspectRatio: 16 / 9,
    backgroundColor: colors.secondary,
    borderRadius: 20,
    marginBottom: 16,
    overflow: 'hidden',
    position: 'relative',
    width: '100%',
  },
  heroMediaWide: {
    aspectRatio: 16 / 8.2,
    borderRadius: 22,
    maxHeight: 300,
  },
  heroMediaShort: {
    borderRadius: 16,
    marginBottom: 12,
    maxHeight: 190,
  },
  heroMediaTiny: {
    marginBottom: 10,
    maxHeight: 148,
  },
  heroImg: {
    height: '100%',
    width: '100%',
  },
  heroHairline: {
    borderColor: 'rgba(60, 60, 67, 0.14)',
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
  },
  metaRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 11,
  },
  metaDot: {
    backgroundColor: 'rgba(60, 60, 67, 0.28)',
    borderRadius: radii.full,
    height: 3,
    width: 3,
  },
  metaText: {
    color: colors.tertiary,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    lineHeight: 18,
  },
  readHeroActions: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 16,
  },
  readHeroActionsShort: {
    marginTop: 12,
  },
  listenAllBtn: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radii.full,
    flexDirection: 'row',
    gap: 7,
    height: 40,
    justifyContent: 'center',
    paddingHorizontal: 18,
    ...Platform.select({
      ios: {
        shadowColor: colors.primary,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.24,
        shadowRadius: 10,
      },
      web: {
        boxShadow: '0 4px 14px rgba(0, 122, 255, 0.24)',
      } as ViewStyle,
      android: {
        elevation: 3,
      },
    }),
  },
  listenAllBtnDisabled: {
    backgroundColor: '#E5E5EA',
    ...Platform.select({
      ios: { shadowOpacity: 0 },
      web: { boxShadow: 'none' } as ViewStyle,
      android: { elevation: 0 },
    }),
  },
  listenAllBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    letterSpacing: -0.15,
    lineHeight: 19,
  },
  resumePillBtn: {
    alignItems: 'center',
    backgroundColor: 'rgba(0, 122, 255, 0.11)',
    borderRadius: radii.full,
    flexDirection: 'row',
    gap: 6,
    height: 40,
    justifyContent: 'center',
    paddingHorizontal: 15,
  },
  resumePillText: {
    fontSize: 13.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    lineHeight: 18,
  },

  // --- Magazine Body ---
  magBody: {
    paddingTop: 2,
  },
  headingMajor: {
    color: colors.foreground,
    fontSize: 21,
    fontWeight: '700',
    letterSpacing: -0.46,
    lineHeight: 28,
    marginBottom: 12,
    marginTop: 28,
  },
  headingSub: {
    color: colors.foreground,
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.25,
    lineHeight: 23.5,
    marginBottom: 8,
    marginTop: 22,
  },
  firstHeading: {
    marginTop: 6,
  },
  figure: {
    marginBottom: 22,
    marginTop: 20,
  },
  figureFrame: {
    backgroundColor: colors.secondary,
    borderColor: 'rgba(60, 60, 67, 0.08)',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  figureFrameBanner: {
    backgroundColor: 'transparent',
    borderRadius: 0,
    borderWidth: 0,
  },
  figureImg: {
    width: '100%',
  },
  figureImgBanner: {
    height: 34,
    width: '100%',
  },
  figureCaption: {
    color: colors.mutedForeground,
    fontSize: 12.5,
    lineHeight: 18.5,
    marginTop: 8,
    paddingHorizontal: 4,
    textAlign: 'center',
  },
  para: {
    marginBottom: 24,
  },
  activeSentence: {
    backgroundColor: 'rgba(0, 122, 255, 0.095)',
  },
  paraActions: {
    alignItems: 'center',
    columnGap: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginLeft: -6,
    marginTop: 12,
    rowGap: 6,
  },
  paraBtn: {
    alignItems: 'center',
    borderRadius: 8,
    flexDirection: 'row',
    gap: 5,
    minHeight: 32,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  paraBtnPressed: {
    backgroundColor: colors.secondary,
    opacity: 0.72,
  },
  paraBtnText: {
    color: colors.mutedForeground,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 17,
  },
  paraBtnTextActive: {
    color: colors.primary,
    fontWeight: '600',
  },
  paraZhBox: {
    borderLeftColor: colors.border,
    borderLeftWidth: 2,
    marginTop: 12,
    paddingLeft: 12,
    paddingVertical: 2,
  },
  paraZhText: {
    color: colors.mutedForeground,
    fontFamily: fonts.sansRegular,
  },
  activeZhSentence: {
    backgroundColor: 'rgba(0, 122, 255, 0.09)',
    color: colors.foreground,
  },
  creditsWrap: {
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 24,
    paddingBottom: 6,
    paddingTop: 16,
  },
  creditsText: {
    color: colors.tertiary,
    fontSize: 12.5,
    lineHeight: 19,
  },
  ctrlDisabled: {
    opacity: 0.36,
  },
  pressedOpacity: {
    opacity: 0.65,
  },
  pressedScale: {
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
});
