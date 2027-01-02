import { isWideLayout } from '@/components/platform/adaptive-layout';
import type { MaterialTopTabBarProps } from '@react-navigation/material-top-tabs';
import { Compass, LayoutGrid, Library, Search, UserRound, type LucideIcon } from '@/components/ui/icons';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassSurface, glassShell } from '@/components/visual/GlassSurface';
import { colors, radii } from '@/theme';
import { AppText } from '../ui';
import { useAppRouter } from './useAppRouter';
import { FLOATING_TAB_BAR_HEIGHT } from './tab-bar-metrics';

const metadata: Record<string, { label: string; icon: LucideIcon }> = {
  index: { label: '题库', icon: Library },
  tools: { label: '工具', icon: LayoutGrid },
  discover: { label: '发现', icon: Compass },
  profile: { label: '我的', icon: UserRound },
};

export function FloatingTabBar({ state, descriptors, navigation, position }: MaterialTopTabBarProps) {
  const { bottom } = useSafeAreaInsets();
  const { width } = useLayoutDimensions();
  const router = useAppRouter();
  const inputRange = state.routes.map((_, i) => i);
  return (
    <View pointerEvents="box-none" style={[styles.outer, { bottom: Math.max(bottom, 12) }]}>
      <View style={[styles.row, { width: Math.min(width - 32, isWideLayout(width) ? 392 : 356) }]}>
        <View style={styles.pill}>
          <GlassSurface />
          {state.routes.map((route, index) => {
            const entry = metadata[route.name];
            if (!entry) return null;
            const focused = state.index === index;
            const Icon = entry.icon;
            const color = focused ? colors.primary : colors.mutedForeground;
            const opacity = position.interpolate({ inputRange, outputRange: inputRange.map(i => i === index ? 1 : 0), extrapolate: 'clamp' });
            return <Pressable
              accessibilityRole="tab" accessibilityState={{ selected: focused }}
              accessibilityLabel={descriptors[route.key].options.tabBarAccessibilityLabel ?? entry.label}
              key={route.key}
              onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
              onPress={() => {
                const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
              }}
              style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
              <Animated.View pointerEvents="none" style={[styles.selected, { opacity }]} />
              <Icon color={color} size={21} strokeWidth={1.8} />
              <AppText numberOfLines={1} style={styles.label} color={color}>{entry.label}</AppText>
            </Pressable>;
          })}
        </View>
        <Pressable accessibilityLabel="全局搜索" accessibilityRole="button" style={({ pressed }) => [styles.search, pressed && styles.pressed]}
          onPress={() => router.push({ pathname: '/search', params: { from: state.routes[state.index].name } })}>
          <GlassSurface />
          <Search color={colors.foreground} size={21} strokeWidth={1.8} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { alignItems: 'center', position: 'absolute', left: 0, right: 0, zIndex: 50 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pill: { ...glassShell, flex: 1, height: FLOATING_TAB_BAR_HEIGHT, flexDirection: 'row', padding: 4, gap: 2 },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  selected: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.primary10, borderRadius: radii.full },
  label: { fontSize: 10.5, lineHeight: 13, fontWeight: '600' },
  search: { ...glassShell, width: 58, height: 58, alignItems: 'center', justifyContent: 'center' },
  pressed: { transform: [{ scale: 0.972 }], opacity: 0.82 },
});
