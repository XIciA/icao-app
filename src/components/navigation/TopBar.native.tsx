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
  tone?: 'light' | 'dark';
  style?: StyleProp<ViewStyle>;
};

export function TopBar({ title, onBack, close = false, right, actionWidth, tone = 'light', style }: Props) {
  const router = useRouter();
  const Icon = close ? X : ChevronLeft;
  const dark = tone === 'dark';
  const handleBack = onBack ?? (() => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  });

  return (
    <View pointerEvents={!title && !right ? "box-none" : "auto"} style={[styles.bar, style]}>
      <View style={[styles.leftSlot, actionWidth ? { width: actionWidth } : null]}>
        <Pressable
          accessibilityLabel={close ? '关闭' : '返回'}
          accessibilityRole="button"
          hitSlop={8}
          onPress={handleBack}
          style={({ pressed }) => [styles.iconButton, dark ? styles.darkIconButton : null, pressed ? styles.pressed : null]}
        >
          {dark ? null : <GlassSurface />}
          <Icon color={dark ? '#FFFFFF' : colors.foreground} size={20} strokeWidth={1.8} />
        </Pressable>
      </View>
      <AppText color={dark ? '#FFFFFF' : colors.foreground} numberOfLines={1} style={styles.title} variant="cardTitle">
        {title}
      </AppText>
      <View pointerEvents={right ? "auto" : "none"} style={[styles.action, actionWidth ? { width: actionWidth } : null]}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    alignItems: 'center',
    backgroundColor: 'transparent',
    flexDirection: 'row',
    minHeight: 56,
    gap: 8,
    paddingHorizontal: 14,
    zIndex: 4,
  },
  leftSlot: { alignItems: 'flex-start', justifyContent: 'center', minWidth: 40 },
  iconButton: {
    ...glassShell,
    alignItems: 'center',
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  darkIconButton: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderColor: 'rgba(255,255,255,0.18)',
    boxShadow: 'none',
  },
  pressed: { opacity: 0.82, transform: [{ scale: 0.972 }] },
  title: { flex: 1, textAlign: 'center', fontWeight: '600', fontSize: 17, letterSpacing: -0.255 },
  action: { alignItems: 'flex-end', justifyContent: 'center', minHeight: 44, minWidth: 40 },
});
