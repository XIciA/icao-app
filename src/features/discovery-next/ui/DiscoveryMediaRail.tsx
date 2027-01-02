import { isWideLayout } from '@/components/platform/adaptive-layout';
import { Children, useCallback, useEffect, useRef, useState } from 'react';
import {
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';

import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText } from '@/components/ui';
import { ChevronLeft, ChevronRight } from '@/components/ui/icons';
import { GlassSurface, glassShell } from '@/components/visual/GlassSurface';
import { colors } from '@/theme';

import { FALLBACK_ICON_MAP } from './DiscoveryCoverImage';
import { computeDiscoveryCardWidth } from './DiscoveryMediaCard';
import type { DiscoveryMediaRailEmptyState, DiscoveryMediaRailProps } from './types';

export function DiscoveryInlineEmpty({ empty }: { empty: DiscoveryMediaRailEmptyState }) {
  const Icon = FALLBACK_ICON_MAP[empty.icon ?? 'file-text'];
  return (
    <View style={styles.emptyCard}>
      <View style={styles.emptyIconBox}>
        <Icon color={colors.tertiary} size={19} strokeWidth={1.85} />
      </View>
      <View style={styles.emptyCopy}>
        <AppText style={styles.emptyTitle}>{empty.title}</AppText>
        {empty.subtitle ? <AppText style={styles.emptySub}>{empty.subtitle}</AppText> : null}
      </View>
    </View>
  );
}

export function DiscoveryMediaRail({
  title,
  countLabel,
  headerExtra,
  onHeaderPress,
  railKind = 'media',
  children,
  isEmpty,
  emptyState,
  initialScrollX,
  onScrollOffsetChange,
  showDesktopArrows = true,
  mobileBleedHorizontal = 18,
  style,
  testID,
}: DiscoveryMediaRailProps) {
  const { width } = useAppViewportDimensions();
  const isWide = isWideLayout(width);
  const isOpi = railKind === 'opi';

  const scrollRef = useRef<ScrollView>(null);
  const scrollXRef = useRef(0);
  const containerWidthRef = useRef(0);
  const contentWidthRef = useRef(0);
  const restoredInitialRef = useRef(false);

  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);

  const childCount = Children.count(children);
  const showEmpty = Boolean(isEmpty || childCount === 0);

  const syncArrowVisibility = useCallback(() => {
    const cw = contentWidthRef.current;
    const vw = containerWidthRef.current;
    const x = scrollXRef.current;
    if (vw <= 0 || cw <= vw + 4) {
      setCanScrollPrev(false);
      setCanScrollNext(false);
      return;
    }
    setCanScrollPrev(x > 6);
    setCanScrollNext(x < cw - vw - 6);
  }, []);

  const tryRestoreInitialScroll = useCallback(() => {
    if (restoredInitialRef.current) return;
    if (
      typeof initialScrollX === 'number' &&
      Number.isFinite(initialScrollX) &&
      initialScrollX > 0 &&
      containerWidthRef.current > 0 &&
      contentWidthRef.current > containerWidthRef.current
    ) {
      restoredInitialRef.current = true;
      const target = Math.min(initialScrollX, contentWidthRef.current - containerWidthRef.current);
      scrollXRef.current = target;
      scrollRef.current?.scrollTo({ x: target, animated: false });
      syncArrowVisibility();
    }
  }, [initialScrollX, syncArrowVisibility]);

  useEffect(() => {
    syncArrowVisibility();
  }, [childCount, width, syncArrowVisibility]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      containerWidthRef.current = event.nativeEvent.layout.width;
      tryRestoreInitialScroll();
      syncArrowVisibility();
    },
    [syncArrowVisibility, tryRestoreInitialScroll],
  );

  const handleContentSizeChange = useCallback(
    (contentW: number) => {
      contentWidthRef.current = contentW;
      tryRestoreInitialScroll();
      syncArrowVisibility();
    },
    [syncArrowVisibility, tryRestoreInitialScroll],
  );

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const nextX = event.nativeEvent.contentOffset.x;
      scrollXRef.current = nextX;
      onScrollOffsetChange?.(nextX);
      syncArrowVisibility();
    },
    [onScrollOffsetChange, syncArrowVisibility],
  );

  const scrollByPage = useCallback((direction: -1 | 1) => {
    const vw = containerWidthRef.current;
    const cw = contentWidthRef.current;
    if (vw <= 0 || cw <= vw) return;
    const step = Math.max(260, Math.round(vw * 0.78));
    const maxScroll = Math.max(0, cw - vw);
    const nextX = Math.max(0, Math.min(maxScroll, scrollXRef.current + direction * step));
    scrollRef.current?.scrollTo({ x: nextX, animated: true });
  }, []);

  // Anchor wide-screen Liquid Glass arrows over the 16:9 image band vertical center — NEVER over text!
  const arrowTopOffset = isOpi
    ? 50
    : Math.max(
        52,
        Math.round(
          (computeDiscoveryCardWidth(railKind === 'editorial' ? 'editorial' : 'media', width) * 9) /
            32,
        ) - 18,
      );

  const bleed = isWide ? 0 : mobileBleedHorizontal;
  const cardGap = isWide ? (isOpi ? 14 : 16) : isOpi ? 12 : 14;
  const displayArrows = Boolean(showDesktopArrows && isWide && !showEmpty);

  return (
    <View style={[styles.section, style]} testID={testID}>
      {/* Tier 1 Section Header (21px Bold / 28px + Apple › + optional tabular count) */}
      <View style={[styles.headerRow, isWide ? styles.headerRowWide : null]}>
        {onHeaderPress ? (
          <Pressable
            accessibilityLabel={`查看全部${title}`}
            accessibilityRole="button"
            hitSlop={6}
            onPress={onHeaderPress}
            style={({ pressed }) => [styles.titleBtn, pressed ? styles.pressedOpacity : null]}
          >
            <AppText numberOfLines={1} style={styles.title} variant="sectionTitle">
              {title}
            </AppText>
            <ChevronRight color="#C7C7CC" size={18} strokeWidth={2} />
          </Pressable>
        ) : (
          <AppText numberOfLines={1} style={styles.title} variant="sectionTitle">
            {title}
          </AppText>
        )}

        {headerExtra ??
          (countLabel ? (
            onHeaderPress ? (
              <Pressable
                accessibilityLabel={`${title}，${countLabel}`}
                accessibilityRole="button"
                hitSlop={8}
                onPress={onHeaderPress}
                style={({ pressed }) => [styles.countBtn, pressed ? styles.pressedOpacity : null]}
              >
                <AppText style={styles.countText}>{countLabel}</AppText>
              </Pressable>
            ) : (
              <AppText style={styles.countText}>{countLabel}</AppText>
            )
          ) : null)}
      </View>

      {showEmpty ? (
        emptyState ? <DiscoveryInlineEmpty empty={emptyState} /> : null
      ) : (
        <View onLayout={handleLayout} style={styles.railShell}>
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={[
              styles.railContent,
              {
                gap: cardGap,
                paddingHorizontal: bleed,
              },
            ]}
            decelerationRate="fast"
            horizontal
            onContentSizeChange={handleContentSizeChange}
            onScroll={handleScroll}
            scrollEventThrottle={32}
            showsHorizontalScrollIndicator={false}
            style={[
              styles.railScroll,
              bleed > 0 ? { marginHorizontal: -bleed } : null,
            ]}
          >
            {children}
          </ScrollView>

          {displayArrows && canScrollPrev ? (
            <Pressable
              accessibilityLabel={`向左浏览${title}`}
              accessibilityRole="button"
              hitSlop={6}
              onPress={() => scrollByPage(-1)}
              style={({ pressed }) => [
                styles.arrowBtn,
                isOpi ? styles.arrowPrevOpi : styles.arrowPrev,
                { top: arrowTopOffset },
                pressed ? styles.arrowPressed : null,
              ]}
            >
              <GlassSurface />
              <ChevronLeft color={colors.foreground} size={17} strokeWidth={2.1} />
            </Pressable>
          ) : null}

          {displayArrows && canScrollNext ? (
            <Pressable
              accessibilityLabel={`向右浏览${title}`}
              accessibilityRole="button"
              hitSlop={6}
              onPress={() => scrollByPage(1)}
              style={({ pressed }) => [
                styles.arrowBtn,
                isOpi ? styles.arrowNextOpi : styles.arrowNext,
                { top: arrowTopOffset },
                pressed ? styles.arrowPressed : null,
              ]}
            >
              <GlassSurface />
              <ChevronRight color={colors.foreground} size={17} strokeWidth={2.1} />
            </Pressable>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    width: '100%',
  },
  headerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  headerRowWide: {
    marginBottom: 11,
  },
  titleBtn: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
    gap: 3,
    minWidth: 0,
  },
  title: {
    flexShrink: 1,
  },
  countBtn: {
    flexShrink: 0,
    paddingHorizontal: 2,
    paddingVertical: 4,
  },
  countText: {
    color: colors.tertiary,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    lineHeight: 16,
  },
  pressedOpacity: {
    opacity: 0.62,
  },
  railShell: {
    position: 'relative',
    width: '100%',
  },
  railScroll: {
    flexGrow: 0,
  },
  railContent: {
    alignItems: 'stretch',
    paddingBottom: 2,
  },
  arrowBtn: {
    ...glassShell,
    alignItems: 'center',
    height: 36,
    justifyContent: 'center',
    position: 'absolute',
    width: 36,
    zIndex: 4,
    ...Platform.select({
      web: { cursor: 'pointer' } as ViewStyle,
    }),
  },
  arrowPrev: {
    left: 10,
  },
  arrowNext: {
    right: 10,
  },
  arrowPrevOpi: {
    left: -16,
  },
  arrowNextOpi: {
    right: -16,
  },
  arrowPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.94 }],
  },
  emptyCard: {
    alignItems: 'center',
    backgroundColor: colors.secondary,
    borderRadius: 18,
    flexDirection: 'row',
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: 20,
  },
  emptyIconBox: {
    alignItems: 'center',
    backgroundColor: colors.background,
    borderColor: 'rgba(15, 23, 42, 0.06)',
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  emptyCopy: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  emptyTitle: {
    color: colors.foreground,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  emptySub: {
    color: colors.mutedForeground,
    fontSize: 13,
    lineHeight: 19,
  },
});
