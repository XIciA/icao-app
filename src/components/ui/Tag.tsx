import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, radii, spacing } from '@/theme';

import { AppText } from './AppText';

type Tone = 'primary' | 'muted' | 'accent' | 'destructive' | 'success';

export function Tag({ children, tone = 'primary', size = 'sm', leading }: {
  children: ReactNode;
  tone?: Tone;
  size?: 'sm' | 'md';
  leading?: ReactNode;
}) {
  return (
    <View style={[styles.base, size === 'md' ? styles.readable : null, tones[tone].container]}>
      {leading}
      <AppText color={tones[tone].text} style={styles.text} variant={size === 'md' ? 'body' : 'micro'}>
        {children}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    alignSelf: 'flex-start',
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing[1],
    borderRadius: radii.full,
    paddingHorizontal: spacing[2],
    paddingVertical: 3,
  },
  readable: { borderRadius: radii.sm, paddingVertical: spacing[1] },
  text: { fontVariant: ['tabular-nums'] },
});

const tones = {
  primary: { container: { backgroundColor: colors.primary10 }, text: colors.primary },
  muted: { container: { backgroundColor: colors.muted }, text: colors.mutedForeground },
  accent: { container: { backgroundColor: 'rgba(201, 96, 0, 0.11)' }, text: colors.accent },
  destructive: { container: { backgroundColor: 'rgba(215, 0, 21, 0.10)' }, text: colors.destructive },
  success: { container: { backgroundColor: colors.answerCorrectBackground }, text: colors.successForeground },
} as const;
