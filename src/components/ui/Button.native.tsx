import { GuideAnchor } from '@/features/usage-guide/GuideBindings';
import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { colors, motion, radii, spacing } from '@/theme';

import { AppText } from './AppText';

type Variant = 'primary' | 'tinted' | 'outline' | 'secondary' | 'ghost' | 'destructive' | 'softDestructive';
type Size = 'sm' | 'md' | 'lg' | 'icon';
type Surface = 'plain' | 'grouped';

type Props = Omit<ComponentProps<typeof Pressable>, 'children'> & {
  children: ReactNode;
  guideId?: string;
  variant?: Variant;
  size?: Size;
  surface?: Surface;
  loading?: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
  textColor?: string;
};

export function Button({
  children,
  guideId,
  variant = 'primary',
  size = 'md',
  surface = 'plain',
  loading = false,
  leading,
  trailing,
  textColor,
  disabled,
  style,
  ...props
}: Props) {
  const isDisabled = Boolean(disabled || loading);
  const neutralDisabled = isDisabled && (variant === 'primary' || variant === 'destructive');
  const foreground = neutralDisabled ? '#AEAEB2' : (textColor ?? foregrounds[variant]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      {...props}
      style={(state) => [
        styles.base,
        styles[size],
        variants[variant],
        surface === 'grouped' && variant === 'secondary' ? styles.groupedSecondary : null,
        state.pressed && !isDisabled ? styles.pressed : null,
        neutralDisabled ? styles.solidDisabled : isDisabled ? styles.disabled : null,
        typeof style === 'function' ? style(state) : style,
      ]}
    >
      {guideId ? <GuideAnchor id={guideId} /> : null}
      {loading ? (
        <ActivityIndicator color={foreground} size="small" />
      ) : (
        <View style={styles.content}>
          {leading}
          <AppText color={foreground} style={[styles.label, size === 'sm' ? styles.smLabel : null]} variant="button">
            {children}
          </AppText>
          {trailing}
        </View>
      )}
    </Pressable>
  );
}

const foregrounds: Record<Variant, string> = {
  primary: colors.primaryForeground,
  tinted: colors.primary,
  outline: colors.foreground,
  secondary: colors.secondaryForeground,
  ghost: colors.foreground,
  destructive: colors.destructiveForeground,
  softDestructive: colors.destructive,
};

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    borderCurve: 'continuous',
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  sm: { borderRadius: radii.full, minHeight: 34, paddingHorizontal: spacing[3.5], paddingVertical: 6 },
  md: { borderRadius: 14, minHeight: 46, paddingHorizontal: spacing[4], paddingVertical: spacing[2] },
  lg: { borderRadius: 14, minHeight: 50, paddingHorizontal: spacing[5], paddingVertical: spacing[2.5] },
  icon: { borderRadius: radii.full, height: 40, paddingHorizontal: 0, width: 40 },
  content: { alignItems: 'center', flexDirection: 'row', gap: spacing[1.5], maxWidth: '100%' },
  label: { flexShrink: 1, textAlign: 'center' },
  smLabel: { fontSize: 13.5, lineHeight: 18 },
  primary: { backgroundColor: colors.primary, borderColor: colors.primary },
  tinted: { backgroundColor: 'rgba(0, 122, 255, 0.11)', borderColor: 'transparent' },
  outline: { backgroundColor: colors.background, borderColor: colors.border },
  secondary: { backgroundColor: colors.secondary, borderColor: 'transparent' },
  groupedSecondary: { backgroundColor: colors.card, borderColor: 'transparent' },
  ghost: { backgroundColor: 'transparent', borderColor: 'transparent' },
  destructive: { backgroundColor: colors.destructive, borderColor: colors.destructive },
  softDestructive: { backgroundColor: 'rgba(215, 0, 21, 0.10)', borderColor: 'transparent' },
  pressed: { opacity: 0.82, transform: [{ scale: motion.pressScale }] },
  solidDisabled: { backgroundColor: '#E5E5EA', borderColor: '#E5E5EA' },
  disabled: { opacity: 0.45 },
});

const variants = StyleSheet.create({
  primary: styles.primary,
  tinted: styles.tinted,
  outline: styles.outline,
  secondary: styles.secondary,
  ghost: styles.ghost,
  destructive: styles.destructive,
  softDestructive: styles.softDestructive,
});
