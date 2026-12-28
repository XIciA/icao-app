import { Image } from 'expo-image';
import { useState } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText } from '@/components/ui';
import {
  BookOpen,
  FileText,
  Headphones,
  ImageIcon,
  Play,
  Radar,
  type LucideIcon,
} from '@/components/ui/icons';
import { colors } from '@/theme';

import { isHudsonCover, resolveImageSource } from './helpers';
import type {
  DiscoveryCoverFocal,
  DiscoveryFallbackIconName,
  DiscoveryImageSource,
} from './types';

export const FALLBACK_ICON_MAP: Record<DiscoveryFallbackIconName, LucideIcon> = {
  play: Play,
  headphones: Headphones,
  'book-open': BookOpen,
  'file-text': FileText,
  radar: Radar,
  image: ImageIcon,
};

type DiscoveryCoverImageProps = {
  source?: DiscoveryImageSource;
  fallbackSource?: DiscoveryImageSource;
  focal?: DiscoveryCoverFocal;
  durationPill?: string;
  compactDurationPill?: boolean;
  fallbackLabel?: string;
  fallbackIcon?: DiscoveryFallbackIconName;
  compactFallback?: boolean;
  showHairlineBorder?: boolean;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
};

function identity(source: DiscoveryImageSource) {
  return source && typeof source === 'object' ? source.uri ?? source.cacheKey : source;
}

export function DiscoveryCoverImage(props: DiscoveryCoverImageProps) {
  // Reset synchronously when a recycled row receives another resource. An old
  // error callback can no longer put the new image into a failed state.
  const key = JSON.stringify([identity(props.source), identity(props.fallbackSource)]);
  return <CoverContent key={key} {...props} />;
}

function CoverContent({
  source,
  fallbackSource,
  focal,
  durationPill,
  compactDurationPill = false,
  fallbackLabel,
  fallbackIcon = 'file-text',
  compactFallback = false,
  showHairlineBorder = true,
  borderRadius = 14,
  style,
}: DiscoveryCoverImageProps) {
  const [stage, setStage] = useState<'primary' | 'fallback' | 'failed'>('primary');

  const [displayed, setDisplayed] = useState(false);
  const primaryResolved = resolveImageSource(source);
  const fallbackResolved = resolveImageSource(fallbackSource);

  const activeSource =
    stage === 'primary'
      ? primaryResolved ?? fallbackResolved
      : stage === 'fallback'
        ? fallbackResolved
        : undefined;

  const activeRaw = stage === 'primary' && primaryResolved ? source : fallbackSource;
  const hudson = isHudsonCover(activeRaw, focal);
  const FallbackIcon = FALLBACK_ICON_MAP[fallbackIcon] ?? FileText;

  const handleError = () => {
    setDisplayed(false);
    if (stage === 'primary' && primaryResolved && fallbackResolved) {
      setStage('fallback');
    } else {
      setStage('failed');
    }
  };

  return (
    <View style={[styles.frame, { borderRadius }, style]}>
      {/* Full-bleed layer inside unpadded StyleSheet.absoluteFill container (DESIGN_SYSTEM §9.7) */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {!displayed && (
          <View
            style={[
              styles.fallbackSurface,
              compactFallback ? styles.fallbackCompact : styles.fallbackFull,
            ]}
          >
            {compactFallback ? (
              <FallbackIcon color={colors.mutedForeground} size={18} strokeWidth={1.8} />
            ) : (
              <>
                <View style={styles.fallbackBadge}>
                  <FallbackIcon color="#3A3A3C" size={14} strokeWidth={1.85} />
                  {fallbackLabel ? (
                    <AppText numberOfLines={1} style={styles.fallbackLabel}>
                      {fallbackLabel}
                    </AppText>
                  ) : null}
                </View>
                <View style={styles.fallbackLines}>
                  <View style={[styles.fallbackLine, styles.fallbackLineLong]} />
                  <View style={[styles.fallbackLine, styles.fallbackLineShort]} />
                </View>
              </>
            )}
          </View>
        )}
        {activeSource ? (
          <Image
            key={stage}
            accessible={false}
            cachePolicy={typeof activeSource === 'object' && activeSource.uri?.startsWith('file:') ? 'none' : 'memory-disk'}
            contentFit="cover"
            contentPosition={hudson ? { left: '50%', top: '12%' } : 'center'}
            onLoad={() => setDisplayed(true)}
            onError={handleError}
            source={activeSource}
            style={styles.image}
          />
        ) : null}
      </View>

      {durationPill ? (
        <View
          pointerEvents="none"
          style={[styles.durationPill, compactDurationPill ? styles.durationPillCompact : null]}
        >
          <AppText
            numberOfLines={1}
            style={[
              styles.durationPillText,
              compactDurationPill ? styles.durationPillTextCompact : null,
            ]}
          >
            {durationPill}
          </AppText>
        </View>
      ) : null}

      {showHairlineBorder ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.hairline, { borderRadius }]} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    backgroundColor: colors.secondary,
    overflow: 'hidden',
    position: 'relative',
  },
  image: {
    ...StyleSheet.absoluteFillObject,
    height: '100%',
    width: '100%',
  },
  hairline: {
    borderColor: 'rgba(15, 23, 42, 0.08)',
    borderWidth: StyleSheet.hairlineWidth,
  },
  fallbackSurface: {
    backgroundColor: '#ECEEF3',
    flex: 1,
    height: '100%',
    width: '100%',
  },
  fallbackCompact: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackFull: {
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  fallbackBadge: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 5,
  },
  fallbackLabel: {
    color: '#3A3A3C',
    fontSize: 11.5,
    fontWeight: '600',
    lineHeight: 15,
  },
  fallbackLines: {
    gap: 6,
    opacity: 0.42,
  },
  fallbackLine: {
    backgroundColor: '#8E94A0',
    borderRadius: 999,
    height: 5,
  },
  fallbackLineLong: {
    width: '66%',
  },
  fallbackLineShort: {
    width: '42%',
  },
  durationPill: {
    backgroundColor: 'rgba(12, 14, 20, 0.72)',
    borderRadius: 6,
    bottom: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    position: 'absolute',
    right: 8,
    ...Platform.select({
      web: { backdropFilter: 'blur(10px)' } as ViewStyle,
    }),
  },
  durationPillCompact: {
    borderRadius: 5,
    bottom: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
    right: 4,
  },
  durationPillText: {
    color: 'rgba(255, 255, 255, 0.96)',
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    letterSpacing: 0.1,
    lineHeight: 16,
  },
  durationPillTextCompact: {
    fontSize: 10,
    lineHeight: 13,
  },
});
