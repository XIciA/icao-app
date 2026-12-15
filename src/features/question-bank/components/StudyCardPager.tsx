import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { ChevronLeft, ChevronRight } from '@/components/ui/icons';
import { colors } from '@/theme';

type StudyCardPagerProps = {
  kind: 'community' | 'workbench';
  items: readonly { id: string; label: string }[];
  activeIndex: number;
  onChange(index: number): void;
  children?: ReactNode;
};

/** The nested pagers wrap around. The outer question pager always stops at the ends. */
export function StudyCardPager({ items, activeIndex, onChange, kind, children }: StudyCardPagerProps) {
  const count = items.length;
  if (count < 2 && !children) return null;
  const name = kind === 'community' ? '共学卡片' : '工作台';
  const prefix = `study-${kind}`;
  return (
    <View style={styles.footer} testID={`${prefix}-footer`}>
      {count > 1 && <View accessibilityLabel={`${name}栏目`} accessibilityRole="tablist" style={styles.dots}>
        {items.map(({ id, label }, index) => (
          <Pressable key={id} accessibilityLabel={`切换到${label}`} accessibilityRole="tab" accessibilityState={{ selected: index === activeIndex }}
            hitSlop={{ top: 8, bottom: 8 }} onPress={() => onChange(index)} style={styles.dotTarget} testID={`${prefix}-tab-${id}`}>
            <View style={[styles.dot, index === activeIndex && styles.activeDot]} testID={`${prefix}-tab-indicator-${id}`} />
          </Pressable>
        ))}
      </View>}
      {children}
      {count > 1 && <View style={styles.controls}>
        <Pressable accessibilityRole="button" accessibilityLabel={`左翻${name}`} onPress={() => onChange((activeIndex + count - 1) % count)} style={styles.step} hitSlop={8}>
          <ChevronLeft color={colors.foreground} size={14} />
        </Pressable>
        <AppText color="#8E8E93" style={styles.counter}>{activeIndex + 1} / {count}</AppText>
        <Pressable accessibilityRole="button" accessibilityLabel={`右翻${name}`} onPress={() => onChange((activeIndex + 1) % count)} style={styles.step} hitSlop={8}>
          <ChevronRight color={colors.foreground} size={14} />
        </Pressable>
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, paddingHorizontal: 18, paddingTop: 6, paddingBottom: 14 },
  dots: { flexDirection: 'row', alignItems: 'center', marginLeft: -3 },
  dotTarget: { justifyContent: 'center', paddingHorizontal: 3, height: 24 },
  dot: { backgroundColor: 'rgba(60,60,67,0.2)', borderRadius: 999, height: 6, width: 6 },
  activeDot: { backgroundColor: colors.primary, width: 16 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  step: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  counter: { fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
});
