import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { AppText, Button } from '@/components/ui';
import type { LucideIcon } from '@/components/ui/icons';
import { colors, spacing } from '@/theme';

export type StateTone = 'neutral' | 'blue' | 'cyan' | 'amber' | 'red';

export const stateTonePalette: Record<StateTone, { bg: string; icon: string }> = {
  neutral: { bg: 'rgba(118, 118, 128, 0.11)', icon: colors.mutedForeground },
  blue: { bg: colors.primary10, icon: colors.primary },
  cyan: { bg: 'rgba(48, 176, 199, 0.12)', icon: '#2597AB' },
  amber: { bg: 'rgba(201, 96, 0, 0.11)', icon: colors.accent },
  red: { bg: 'rgba(215, 0, 21, 0.10)', icon: colors.destructive },
};

type EmptyStateProps = {
  icon: LucideIcon;
  tone?: StateTone;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionVariant?: 'primary' | 'tinted' | 'outline' | 'secondary';
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function EmptyState({
  icon: Icon,
  tone = 'neutral',
  title,
  description,
  actionLabel,
  onAction,
  actionVariant = 'tinted',
  compact = false,
  style,
}: EmptyStateProps) {
  const palette = stateTonePalette[tone];
  return (
    <View style={[styles.root, compact ? styles.compact : styles.full, style]}>
      <View style={[styles.medallion, compact ? styles.medallionCompact : null, { backgroundColor: palette.bg }]}>
        <Icon color={palette.icon} size={compact ? 22 : 26} strokeWidth={1.9} />
      </View>
      <AppText style={[styles.title, compact ? styles.titleCompact : null]} variant="cardTitle">
        {title}
      </AppText>
      {description ? (
        <AppText color={colors.mutedForeground} style={styles.description} variant="caption">
          {description}
        </AppText>
      ) : null}
      {actionLabel && onAction ? (
        <Button onPress={onAction} size="sm" style={styles.action} variant={actionVariant}>
          {actionLabel}
        </Button>
      ) : null}
    </View>
  );
}

export function InlineLoadingState({ label = '正在加载…', compact = false }: { label?: string; compact?: boolean }) {
  return (
    <View
      accessibilityLabel={label}
      accessibilityRole="progressbar"
      style={[styles.loading, compact ? styles.loadingCompact : null]}
    >
      <ActivityIndicator color={colors.primary} size="small" />
      <AppText color={colors.mutedForeground} variant="caption">{label}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing[6],
  },
  full: {
    flex: 1,
    minHeight: 280,
    paddingBottom: 48,
    paddingTop: spacing[6],
  },
  compact: {
    paddingVertical: spacing[6],
  },
  medallion: {
    alignItems: 'center',
    borderRadius: 16,
    height: 56,
    justifyContent: 'center',
    marginBottom: spacing[3.5],
    width: 56,
  },
  medallionCompact: {
    borderRadius: 14,
    height: 46,
    marginBottom: spacing[2.5],
    width: 46,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.25,
    lineHeight: 23,
    textAlign: 'center',
  },
  titleCompact: {
    fontSize: 15,
    lineHeight: 21,
  },
  description: {
    fontSize: 13.5,
    lineHeight: 20,
    marginTop: 6,
    maxWidth: 276,
    textAlign: 'center',
  },
  action: {
    marginTop: spacing[4],
    minWidth: 112,
  },
  loading: {
    alignItems: 'center',
    flex: 1,
    gap: spacing[3],
    justifyContent: 'center',
    minHeight: 220,
    paddingBottom: 40,
    paddingHorizontal: spacing[6],
  },
  loadingCompact: {
    flex: 0,
    minHeight: 120,
    paddingBottom: spacing[4],
    paddingTop: spacing[4],
  },
});
