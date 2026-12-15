import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { ChevronLeft, X } from '@/components/ui/icons';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors } from '@/theme';
import { GlassSurface, glassShell } from '../visual/GlassSurface';
import { AppText } from '../ui';

type Props = {
  title: string;
  onBack?: () => void;
  close?: boolean;
  right?: ReactNode;
  actionWidth?: number;
  style?: StyleProp<ViewStyle>;
};

export function TopBar({ title, onBack, close = false, right, actionWidth, style }: Props) {
  const router = useRouter();
  const Icon = close ? X : ChevronLeft;
  const handleBack = onBack ?? (() => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  });

  return (
    <View style={[styles.bar, style]}>
      <View style={actionWidth ? { width: actionWidth } : null}>
      <Pressable
        accessibilityLabel={close ? '关闭' : '返回'}
        accessibilityRole="button"
        hitSlop={8}
        onPress={handleBack}
        style={({ pressed }) => [styles.iconButton, pressed ? styles.pressed : null]}
      >
        <GlassSurface />
        <Icon color={colors.foreground} size={20} strokeWidth={2} />
      </Pressable>
      </View>
      <AppText numberOfLines={1} style={styles.title} variant="cardTitle">
        {title}
      </AppText>
      <View style={[styles.action, actionWidth ? { width: actionWidth } : null]}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    alignItems: 'center',
    backgroundColor: colors.background,
    flexDirection: 'row',
    minHeight: 56,
    gap: 8,
    paddingHorizontal: 14,
    zIndex: 4,
  },
  iconButton: {
    ...glassShell,
    alignItems: 'center',
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  pressed: { opacity: 0.82, transform: [{ scale: 0.972 }] },
  title: { flex: 1, textAlign: 'center', fontWeight: '600', fontSize: 17, letterSpacing: -0.255 },
  action: { alignItems: 'center', justifyContent: 'center', minHeight: 44, width: 40 },
});
