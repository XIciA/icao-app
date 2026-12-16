import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ChevronRight } from './icons';
import { AppText } from './AppText';
import { colors, radii, spacing } from '@/theme';

export function DetailGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.group}>
      <AppText style={styles.title} variant="groupTitle">{title}</AppText>
      <View style={styles.surface}>{children}</View>
    </View>
  );
}

export function DetailRow({
  label,
  leading,
  children,
  onPress,
  disabled,
  last = false,
}: {
  label: string;
  leading?: ReactNode;
  children?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  last?: boolean;
}) {
  const content = (
    <>
      {leading}
      <AppText style={styles.label}>{label}</AppText>
      <View style={styles.value}>
        {typeof children === 'string' ? (
          <AppText color={colors.mutedForeground} style={styles.valueText}>
            {children}
          </AppText>
        ) : (
          children
        )}
      </View>
      {onPress ? <ChevronRight color="#C7C7CC" size={16} strokeWidth={1.75} /> : null}
      {!last ? <View style={[styles.divider, leading ? styles.dividerWithLeading : null]} testID="detail-row-divider" /> : null}
    </>
  );

  if (onPress) {
    return (
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{ disabled: Boolean(disabled) }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.row,
          pressed && !disabled ? styles.rowPressed : null,
          disabled ? styles.rowDisabled : null,
        ]}
      >
        {content}
      </Pressable>
    );
  }

  return <View style={[styles.row, disabled ? styles.rowDisabled : null]}>{content}</View>;
}

const styles = StyleSheet.create({
  group: { gap: spacing[2] },
  title: { letterSpacing: 0.065, paddingLeft: 14 },
  surface: {
    backgroundColor: colors.card,
    borderRadius: radii.xl,
    overflow: 'hidden',
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing[3],
    minHeight: 52,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    position: 'relative',
  },
  rowPressed: { backgroundColor: 'rgba(60, 60, 67, 0.06)' },
  rowDisabled: { opacity: 0.5 },
  label: { color: colors.foreground, flexShrink: 1, fontSize: 15.5, lineHeight: 21 },
  value: { alignItems: 'flex-end', flex: 1, minWidth: 0 },
  valueText: { fontSize: 14, fontVariant: ['tabular-nums'], lineHeight: 19, textAlign: 'right' },
  divider: {
    backgroundColor: colors.border,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
    left: spacing[4],
    position: 'absolute',
    right: 0,
  },
  dividerWithLeading: { left: 58 },
});
