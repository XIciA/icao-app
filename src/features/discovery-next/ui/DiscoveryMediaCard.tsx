import { isWideLayout } from '@/components/platform/adaptive-layout';
import { Pressable, StyleSheet, View } from 'react-native';

import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText } from '@/components/ui';
import { colors } from '@/theme';

import { DiscoveryCoverImage } from './DiscoveryCoverImage';
import { resolveCardSummary } from './helpers';
import type { DiscoveryMediaCardProps } from './types';

export function computeDiscoveryCardWidth(
  variant: 'media' | 'editorial',
  viewportWidth: number,
): number {
  const isWide = isWideLayout(viewportWidth);
  const isNarrow = viewportWidth <= 380;
  if (isWide) {
    const inner = Math.min(viewportWidth - 36, 1140);
    const quarter = Math.floor((inner - 48) / 4);
    if (variant === 'editorial') {
      return Math.max(270, Math.min(278, quarter));
    }
    return Math.max(248, Math.min(278, quarter));
  }
  if (variant === 'editorial') {
    return isNarrow ? 268 : 274;
  }
  return 260;
}

export function DiscoveryMediaCard({
  variant = 'media',
  title,
  meta,
  cardSummary,
  summary,
  cover,
  fallbackCover,
  coverFocal,
  durationPill,
  fallbackLabel,
  fallbackIcon = 'file-text',
  cardWidth,
  onPress,
  accessibilityLabel,
  style,
  testID,
}: DiscoveryMediaCardProps) {
  const { width } = useAppViewportDimensions();
  const isNarrow = width <= 380;
  const isEditorial = variant === 'editorial';

  const resolvedWidth = cardWidth ?? computeDiscoveryCardWidth(variant, width);
  const resolvedSummary = isEditorial ? resolveCardSummary(cardSummary, summary) : undefined;
  const a11yLabel = accessibilityLabel ?? (meta ? `${title}，${meta}` : title);

  const coverNode = (
    <DiscoveryCoverImage
      borderRadius={isEditorial ? 0 : 14}
      durationPill={durationPill}
      fallbackIcon={fallbackIcon}
      fallbackLabel={fallbackLabel}
      fallbackSource={fallbackCover}
      focal={coverFocal}
      showHairlineBorder={!isEditorial}
      source={cover}
      style={styles.cover}
    />
  );

  const textNodes = (
    <>
      <AppText
        numberOfLines={2}
        style={isEditorial ? styles.editorialTitle : styles.mediaTitle}
      >
        {title}
      </AppText>

      {isEditorial && resolvedSummary ? (
        <AppText numberOfLines={2} style={styles.editorialSummary}>
          {resolvedSummary}
        </AppText>
      ) : null}

      {meta?.trim() ? (
        <AppText
          numberOfLines={2}
          style={isEditorial ? styles.editorialMeta : styles.mediaMeta}
        >
          {meta.trim()}
        </AppText>
      ) : null}
    </>
  );

  const cardBody = (
    <>
      {coverNode}
      {isEditorial ? (
        <View style={[styles.editorialBody, isNarrow ? styles.editorialBodyNarrow : null]}>
          {textNodes}
        </View>
      ) : (
        textNodes
      )}
    </>
  );

  const containerStyle = [
    styles.card,
    isEditorial ? styles.editorialCard : null,
    { width: resolvedWidth },
    style,
  ];

  if (!onPress) {
    return (
      <View accessibilityLabel={a11yLabel} style={containerStyle} testID={testID}>
        {cardBody}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityLabel={a11yLabel}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        ...containerStyle,
        pressed ? (isEditorial ? styles.editorialPressed : styles.mediaPressed) : null,
      ]}
      testID={testID}
    >
      {cardBody}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    backgroundColor: 'transparent',
    minWidth: 0,
  },
  cover: {
    aspectRatio: 16 / 9,
    width: '100%',
  },

  // --- Variant A: Pure-White 16:9 Media Card (Videos & ATC Listening — NO Source on ATC!) ---
  mediaTitle: {
    color: colors.foreground,
    fontSize: 15.5,
    fontWeight: '600',
    letterSpacing: -0.22,
    lineHeight: 21,
    marginTop: 9,
  },
  mediaMeta: {
    color: colors.mutedForeground,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    fontWeight: '400',
    lineHeight: 18,
    marginTop: 'auto',
    paddingTop: 3,
  },
  mediaPressed: {
    opacity: 0.84,
    transform: [{ scale: 0.985 }],
  },

  // --- Variant B: V3/V4 Magazine Integrated Image+Text Card (Reading & Exam Articles) ---
  editorialCard: {
    backgroundColor: colors.secondary,
    borderRadius: 16,
    borderWidth: 0,
    overflow: 'hidden',
  },
  editorialBody: {
    flex: 1,
    minWidth: 0,
    paddingBottom: 13,
    paddingHorizontal: 14,
    paddingTop: 12,
  },
  editorialBodyNarrow: {
    paddingHorizontal: 12,
  },
  editorialTitle: {
    color: colors.foreground,
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.21,
    lineHeight: 21,
  },
  editorialSummary: {
    color: colors.mutedForeground,
    fontSize: 13.5,
    fontWeight: '400',
    lineHeight: 19,
    marginTop: 5,
  },
  editorialMeta: {
    color: colors.mutedForeground,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    lineHeight: 16,
    marginTop: 'auto',
    paddingTop: 10,
  },
  editorialPressed: {
    backgroundColor: '#EFEFF2',
    transform: [{ scale: 0.985 }],
  },
});
