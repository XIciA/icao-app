import { StyleSheet, View } from 'react-native';
import { AppText, Tag } from '@/components/ui';
import { colors, radii, spacing } from '@/theme';
import type { VocabularyWord } from '../types';
import { vocabularyFrequencyBadge, vocabularyFrequencyLabel } from '../frequency';

export function VocabularyFrequency({ word, compact = false }: { word: VocabularyWord; compact?: boolean }) {
  const label = vocabularyFrequencyLabel(word.frequency);
  if (compact) {
    const badge = vocabularyFrequencyBadge(word.frequency);
    return badge ? (
      <View accessible accessibilityLabel={label} style={styles.badge}>
        <AppText maxFontSizeMultiplier={1.4} style={styles.badgeText}>词频 {badge}</AppText>
      </View>
    ) : null;
  }
  return label ? <Tag tone="muted">{label}</Tag> : null;
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.primary10,
    borderRadius: radii.full,
    paddingHorizontal: spacing[2],
    paddingVertical: 3,
  },
  badgeText: {
    color: '#0066d6',
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    lineHeight: 16,
  },
});
