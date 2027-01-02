import { isWideLayout } from '@/components/platform/adaptive-layout';
import { Children } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText } from '@/components/ui';
import { ChevronRight } from '@/components/ui/icons';
import { colors } from '@/theme';

import { DiscoveryCoverImage } from './DiscoveryCoverImage';
import { DiscoveryInlineEmpty } from './DiscoveryMediaRail';
import type {
  DiscoveryCompactListProps,
  DiscoveryCompactListRowItem,
  DiscoveryCompactListRowProps,
} from './types';

export function DiscoveryCompactListRow({
  title,
  meta,
  cover,
  fallbackCover,
  coverFocal,
  durationPill,
  fallbackIcon = 'file-text',
  showTopDivider = false,
  showChevron = true,
  onPress,
  accessibilityLabel,
  style,
  testID,
}: DiscoveryCompactListRowProps) {
  const { width } = useAppViewportDimensions();
  const isWide = isWideLayout(width);
  const trimmedMeta = meta?.trim();
  const a11yLabel = accessibilityLabel ?? (trimmedMeta ? `${title}，${trimmedMeta}` : title);

  const rowInner = (
    <>
      {showTopDivider ? (
        <View
          pointerEvents="none"
          style={[styles.divider, isWide ? styles.dividerWide : null]}
        />
      ) : null}

      <DiscoveryCoverImage
        borderRadius={10}
        compactDurationPill
        compactFallback
        durationPill={durationPill}
        fallbackIcon={fallbackIcon}
        fallbackSource={fallbackCover}
        focal={coverFocal}
        showHairlineBorder
        source={cover}
        style={styles.thumb}
      />

      <View style={styles.body}>
        <AppText
          numberOfLines={2}
          style={[styles.title, isWide ? styles.titleWide : null]}
        >
          {title}
        </AppText>
        {trimmedMeta ? (
          <AppText numberOfLines={1} style={styles.meta}>
            {trimmedMeta}
          </AppText>
        ) : null}
      </View>

      {showChevron ? (
        <ChevronRight color="#C7C7CC" size={16} strokeWidth={1.75} />
      ) : null}
    </>
  );

  const rowStyle = [styles.row, isWide ? styles.rowWide : null, style];

  if (!onPress) {
    return (
      <View accessibilityLabel={a11yLabel} style={rowStyle} testID={testID}>
        {rowInner}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityLabel={a11yLabel}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [...rowStyle, pressed ? styles.pressed : null]}
      testID={testID}
    >
      {rowInner}
    </Pressable>
  );
}

export function DiscoveryCompactList<
  T extends DiscoveryCompactListRowItem = DiscoveryCompactListRowItem,
>({
  items,
  onItemPress,
  children,
  emptyState,
  maxWidth = 740,
  style,
  testID,
}: DiscoveryCompactListProps<T>) {
  const hasItems = Boolean(items && items.length > 0);
  const hasChildren = Children.count(children) > 0;
  const isEmpty = !hasItems && !hasChildren;

  return (
    <View
      style={[
        styles.list,
        maxWidth !== null ? { alignSelf: 'center', maxWidth } : null,
        style,
      ]}
      testID={testID}
    >
      {isEmpty ? (
        emptyState ? <DiscoveryInlineEmpty empty={emptyState} /> : null
      ) : hasItems && items ? (
        items.map((item, index) => (
          <DiscoveryCompactListRow
            key={item.id}
            accessibilityLabel={item.accessibilityLabel}
            cover={item.cover}
            coverFocal={item.coverFocal}
            durationPill={item.durationPill}
            fallbackCover={item.fallbackCover}
            fallbackIcon={item.fallbackIcon}
            meta={item.meta}
            onPress={onItemPress ? () => onItemPress(item, index) : undefined}
            showTopDivider={index > 0}
            title={item.title}
          />
        ))
      ) : (
        children
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    backgroundColor: colors.background,
    width: '100%',
  },
  row: {
    alignItems: 'center',
    backgroundColor: 'transparent',
    flexDirection: 'row',
    gap: 14,
    minWidth: 0,
    paddingVertical: 12,
    position: 'relative',
  },
  rowWide: {
    gap: 16,
    paddingVertical: 13,
  },
  pressed: {
    opacity: 0.62,
  },
  divider: {
    backgroundColor: colors.border,
    height: StyleSheet.hairlineWidth,
    left: 110,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  dividerWide: {
    left: 112,
  },
  thumb: {
    flexShrink: 0,
    height: 54,
    width: 96,
  },
  body: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  title: {
    color: colors.foreground,
    fontSize: 15.5,
    fontWeight: '600',
    letterSpacing: -0.22,
    lineHeight: 21,
  },
  titleWide: {
    fontSize: 16,
    lineHeight: 22,
  },
  meta: {
    color: colors.mutedForeground,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    fontWeight: '400',
    lineHeight: 17.5,
  },
});
