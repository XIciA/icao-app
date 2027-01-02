import { isWideLayout } from '@/components/platform/adaptive-layout';
import { Image } from 'expo-image';
import { useEffect, useId, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type ImageStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText } from '@/components/ui';
import { colors } from '@/theme';

import { formatOpiCentersSummary, formatOpiDate, resolveImageSource } from './helpers';
import type { DiscoveryOpiCardProps } from './types';

const OPI_SURFACE = '#F6F7F9';

export function DiscoveryOpiCard({
  date,
  centers,
  primaryTopic,
  secondaryTopics,
  cover,
  fallbackCover,
  layout = 'rail',
  activeCenter,
  topicsCount,
  questionsCount,
  cardWidth,
  onPress,
  accessibilityLabel,
  style,
  testID,
}: DiscoveryOpiCardProps) {
  const { width } = useAppViewportDimensions();
  const isWide = isWideLayout(width);
  const isNarrow = width <= 380;
  const isList = layout === 'list';

  const gradId = 'opiFade' + useId().replace(/[^a-z0-9]/gi, '');
  const [stage, setStage] = useState<'primary' | 'fallback' | 'failed'>('primary');

  const primaryResolved = resolveImageSource(cover);
  const fallbackResolved = resolveImageSource(fallbackCover);

  useEffect(() => {
    setStage('primary');
  }, [cover, fallbackCover]);

  const activeSource =
    stage === 'primary'
      ? primaryResolved ?? fallbackResolved
      : stage === 'fallback'
        ? fallbackResolved
        : undefined;

  const handleError = () => {
    if (stage === 'primary' && primaryResolved && fallbackResolved) {
      setStage('fallback');
    } else {
      setStage('failed');
    }
  };

  const formattedDate = formatOpiDate(date);
  const cleanCenters = centers.map((c) => c.trim()).filter(Boolean);
  const summaryCenters = formatOpiCentersSummary(cleanCenters);

  const statParts: string[] = [];
  if (typeof topicsCount === 'number' && topicsCount > 0) statParts.push(`${topicsCount} 主题`);
  if (typeof questionsCount === 'number' && questionsCount > 0) statParts.push(`${questionsCount} 题`);

  const defaultRailWidth = isWide
    ? width < 996
      ? Math.max(296, Math.floor((Math.min(width - 36, 1140) - 14) / 2))
      : Math.min(380, Math.max(296, Math.floor((Math.min(width - 36, 1140) - 28) / 3)))
    : Math.min(isNarrow ? 274 : 308, Math.round(width * 0.84));

  const resolvedWidth = isList ? undefined : (cardWidth ?? defaultRailWidth);

  const a11yLabel =
    accessibilityLabel ?? `${formattedDate} ${summaryCenters} ${primaryTopic}`.trim();

  const innerContent = (
    <>
      {/* Right 49% softly faded low-saturation aviation photo (Yoga §9.7 + SVG §9.5 compliant) */}
      <View pointerEvents="none" style={styles.photoWrap}>
        {activeSource ? (
          <>
            <Image
              accessible={false}
              contentFit="cover"
              contentPosition={{ left: '54%', top: '46%' }}
              onError={handleError}
              source={activeSource}
              style={styles.photo}
            />
            {/* Subtle low-saturation veil to keep right photography editorial & calm */}
            <View style={[StyleSheet.absoluteFill, styles.photoSoftWash]} />
          </>
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.photoFallback]} />
        )}

        {/* Smooth horizontal fade from #F6F7F9 solid left edge to transparent right */}
        <View style={StyleSheet.absoluteFill}>
          <Svg height="100%" width="100%">
            <Defs>
              <LinearGradient id={gradId} x1="0%" x2="100%" y1="0%" y2="0%">
                <Stop offset="0" stopColor={OPI_SURFACE} stopOpacity={1} />
                <Stop offset="0.22" stopColor={OPI_SURFACE} stopOpacity={0.87} />
                <Stop offset="0.65" stopColor={OPI_SURFACE} stopOpacity={0.15} />
                <Stop offset="0.91" stopColor={OPI_SURFACE} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect fill={`url(#${gradId})`} height="100%" width="100%" />
          </Svg>
        </View>
      </View>

      {/* Left pure light-surface typography area (text NEVER sits on full-opacity photo) */}
      <View
        style={[
          styles.content,
          isList ? styles.contentList : isWide ? styles.contentWide : null,
        ]}
      >
        <View style={styles.protagonist}>
          <AppText numberOfLines={1} style={styles.date}>
            {formattedDate}
          </AppText>

          {isList ? (
            <View style={styles.listCentersWrap}>
              {cleanCenters.length > 0 ? (
                cleanCenters.map((center, idx) => {
                  const isMatch =
                    Boolean(activeCenter) && activeCenter !== '全部' && center === activeCenter;
                  return (
                    <AppText
                      key={`${center}-${idx}`}
                      style={[
                        styles.centers,
                        cleanCenters.length > 1 ? styles.centersListMulti : null,
                        isMatch ? styles.centerMatch : null,
                      ]}
                    >
                      {center}
                    </AppText>
                  );
                })
              ) : (
                <AppText style={styles.centers}>多考点汇总</AppText>
              )}
            </View>
          ) : (
            <AppText
              numberOfLines={1}
              style={[styles.centers, isNarrow ? styles.centersNarrow : null]}
            >
              {summaryCenters}
            </AppText>
          )}
        </View>

        <View style={styles.topicsPreview}>
          <AppText
            numberOfLines={1}
            style={[styles.topicMain, isList ? styles.topicMainList : null]}
          >
            {primaryTopic}
          </AppText>
          {secondaryTopics?.trim() ? (
            <AppText numberOfLines={1} style={styles.topicSub}>
              {secondaryTopics.trim()}
            </AppText>
          ) : null}
        </View>

        {isList && statParts.length > 0 ? (
          <AppText numberOfLines={1} style={styles.metaLine}>
            {statParts.join(' · ')}
          </AppText>
        ) : null}
      </View>

      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.hairline]} />
    </>
  );

  const cardStyle = [
    styles.card,
    isList ? styles.cardList : isWide ? styles.cardWide : null,
    resolvedWidth !== undefined ? { width: resolvedWidth } : null,
    style,
  ];

  if (!onPress) {
    return (
      <View accessibilityLabel={a11yLabel} style={cardStyle} testID={testID}>
        {innerContent}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityLabel={a11yLabel}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [...cardStyle, pressed ? styles.pressed : null]}
      testID={testID}
    >
      {innerContent}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: OPI_SURFACE,
    borderRadius: 20,
    minHeight: 134,
    overflow: 'hidden',
    position: 'relative',
  },
  cardWide: {
    minHeight: 136,
  },
  cardList: {
    minHeight: 152,
    width: '100%',
  },
  pressed: {
    opacity: 0.88,
    transform: [{ scale: 0.985 }],
  },
  hairline: {
    borderColor: 'rgba(15, 23, 42, 0.06)',
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
  },
  photoWrap: {
    bottom: 0,
    overflow: 'hidden',
    position: 'absolute',
    right: 0,
    top: 0,
    width: '49%',
  },
  photo: {
    height: '100%',
    opacity: 0.88,
    width: '100%',
    ...Platform.select({
      web: { filter: 'saturate(0.88)' } as ImageStyle,
    }),
  },
  photoSoftWash: {
    backgroundColor: 'rgba(246, 247, 249, 0.14)',
  },
  photoFallback: {
    backgroundColor: 'rgba(0, 122, 255, 0.05)',
  },
  content: {
    flex: 1,
    gap: 9,
    justifyContent: 'space-between',
    minWidth: 0,
    paddingBottom: 14,
    paddingLeft: 16,
    paddingRight: '39%',
    paddingTop: 15,
    zIndex: 2,
  },
  contentWide: {
    paddingBottom: 15,
    paddingLeft: 18,
    paddingRight: '39%',
    paddingTop: 16,
  },
  contentList: {
    paddingBottom: 16,
    paddingLeft: 18,
    paddingRight: '38%',
    paddingTop: 16,
  },
  protagonist: {
    gap: 3,
    minWidth: 0,
  },
  date: {
    color: '#1263A6',
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    letterSpacing: 0.06,
    lineHeight: 18,
  },
  centers: {
    color: colors.foreground,
    fontSize: 21,
    fontWeight: '700',
    letterSpacing: -0.46,
    lineHeight: 27,
  },
  centersNarrow: {
    fontSize: 17,
    lineHeight: 22,
  },
  listCentersWrap: {
    columnGap: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 3,
  },
  centersListMulti: {
    fontSize: 17,
    lineHeight: 23,
  },
  centerMatch: {
    color: colors.primary,
  },
  topicsPreview: {
    gap: 2,
    minWidth: 0,
  },
  topicMain: {
    color: colors.foreground,
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: -0.14,
    lineHeight: 19,
  },
  topicMainList: {
    fontSize: 14.5,
    lineHeight: 20,
  },
  topicSub: {
    color: colors.mutedForeground,
    fontSize: 12.5,
    fontWeight: '400',
    lineHeight: 17,
  },
  metaLine: {
    color: colors.tertiary,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    lineHeight: 15,
  },
});
