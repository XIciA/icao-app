import type { ComponentProps } from 'react';
import { StyleSheet, Text } from 'react-native';

import { colors, fonts, type as typography } from '@/theme';

type TextVariant = keyof typeof typography | 'button';

type Props = ComponentProps<typeof Text> & {
  variant?: TextVariant;
  color?: string;
};

export function AppText({ variant = 'body', color, style, ...props }: Props) {
  return <Text {...props} style={[styles.base, styles[variant], color ? { color } : null, style]} />;
}

const styles = StyleSheet.create({
  base: {
    color: colors.foreground,
    fontFamily: fonts.sansRegular,
  },
  ...typography,
  button: {
    color: colors.foreground,
    fontFamily: fonts.sansMedium,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
});
