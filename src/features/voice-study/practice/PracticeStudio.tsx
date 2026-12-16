import { useEffect, useId, useMemo, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { AppText } from '@/components/ui';
import { Clock, Play, X } from '@/components/ui/icons';
import { AiAllowanceCard } from '@/features/profile/AiAllowanceCard.native';
import { practiceCategories } from './catalog';

export const stageBackground = '#0C0D12';
export const stageMuted = 'rgba(235,235,245,0.64)';

export function PracticeOrb({ speaking = false, studio = false, selected = false }: {
  speaking?: boolean; studio?: boolean; selected?: boolean;
}) {
  const key = 'orb' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const size = studio ? 100 : 128;
  const motionOff = useReducedMotion();
  const breathe = useSharedValue(1);
  const ripple = useSharedValue(0);
  useEffect(() => {
    breathe.value = 1;
    ripple.value = 0;
    if (!motionOff) {
      breathe.value = withRepeat(withTiming(speaking ? 1.06 : 1.035, { duration: speaking ? 1000 : 1900 }), -1, true);
      if (speaking) ripple.value = withRepeat(withTiming(1, { duration: 2000 }), -1, false);
    }
    return () => { cancelAnimation(breathe); cancelAnimation(ripple); };
  }, [motionOff, speaking, breathe, ripple]);
  const pulse = useAnimatedStyle(() => ({ transform: [{ scale: breathe.value }] }));
  const ring = useAnimatedStyle(() => ({ opacity: 0.7 * (1 - ripple.value), transform: [{ scale: 0.92 + ripple.value * 0.3 }] }));
  return <Animated.View pointerEvents="none" style={[styles.orb, { width: size, height: size }, selected && styles.glow, pulse]}>
    {speaking && <Animated.View style={[styles.ring, ring]} />}
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <RadialGradient id={key} cx="32%" cy="28%" rx="99%" ry="99%">
          <Stop offset="0" stopColor="#A6E3FF" />
          <Stop offset="0.42" stopColor="#3B82F6" />
          <Stop offset="0.78" stopColor="#5856D6" />
          <Stop offset="1" stopColor="#1A1F36" />
        </RadialGradient>
        <RadialGradient id={key + 'edge'} cx="50%" cy="52%" rx="51%" ry="51%">
          <Stop offset="0.65" stopColor="#FFFFFF" stopOpacity={0} />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity={selected ? 0.38 : 0.27} />
        </RadialGradient>
      </Defs>
      <Circle cx={50} cy={50} r={50} fill={'url(#' + key + ')'} />
      <Circle cx={50} cy={50} r={50} fill={'url(#' + key + 'edge)'} />
    </Svg>
  </Animated.View>;
}

const slots: ViewStyle[] = [
  { right: '50%', marginRight: 52, top: 29 }, { left: '50%', marginLeft: 52, top: 29 },
  { right: '50%', marginRight: 60, top: 87 }, { left: '50%', marginLeft: 60, top: 87 },
  { right: '50%', marginRight: 52, bottom: 29 }, { left: '50%', marginLeft: 52, bottom: 29 },
  { top: 0 }, { bottom: 0 },
];

function OrbitTopic({ index, name, busy, onPress }: { index: number; name: string; busy: boolean; onPress(): void }) {
  const motionOff = useReducedMotion();
  const compact = name.length > 5;
  const bob = useSharedValue(0);
  const scale = useSharedValue(1);
  useEffect(() => {
    if (!motionOff) {
      bob.value = withDelay(300 + index * 120, withRepeat(withTiming(-4, { duration: 1800 }), -1, true));
    }
    return () => cancelAnimation(bob);
  }, [motionOff, index, bob]);
  useEffect(() => {
    if (motionOff) return;
    scale.value = withTiming(busy ? 0 : 1, { duration: 240 });
    return () => cancelAnimation(scale);
  }, [busy, motionOff, scale]);
  const style = useAnimatedStyle(() => ({
    opacity: scale.value,
    transform: [
      { translateY: bob.value + (1 - scale.value) * [58, 58, 0, 0, -58, -58, 86, -86][index] },
      { translateX: (1 - scale.value) * [78, -78, 88, -88, 78, -78, 0, 0][index] },
      { scale: 0.18 + 0.82 * scale.value },
    ],
  }));
  return <Animated.View style={[styles.slot, slots[index], style]}>
    <Pressable disabled={busy} onPress={onPress} accessibilityRole="button" accessibilityLabel={'移除话题 ' + name} style={[styles.orbit, compact && styles.compactOrbit]} hitSlop={6}>
      <AppText adjustsFontSizeToFit numberOfLines={1} style={[styles.orbitText, compact && styles.compactName]}>{name}</AppText>
      <X size={11} color="rgba(255,255,255,0.72)" />
    </Pressable>
  </Animated.View>;
}

export function PracticeStudio({ selected, onSelect, onStart, onExam, busy, children }: {
  selected: string[];
  onSelect(ids: string[]): void;
  onStart(): void;
  onExam(): void;
  busy: boolean;
  children?: ReactNode;
}) {
  const categories = useMemo(practiceCategories, []);
  const picked = selected.flatMap(id => categories.find(category => category.id === id) ?? []);
  const free = !picked.length;
  function toggle(id: string) {
    onSelect(selected.includes(id) ? selected.filter(value => value !== id) : [...selected, id]);
  }
  return <ScrollView contentContainerStyle={styles.studio} showsVerticalScrollIndicator={false}>
    <AiAllowanceCard serviceRow={value => <View style={styles.quota}>
      <AppText style={styles.quotaText}>{value.startsWith('剩余 ') ? '剩余额度 · ' + value.slice(3) : 'AI 额度 · ' + value}</AppText>
    </View>} />
    <View style={styles.center}>
      <View style={styles.arena} accessibilityLabel={free ? undefined : '已选话题'}>
        <PracticeOrb studio selected={!free} />
        {picked.slice(0, slots.length).map((category, index) =>
          <OrbitTopic key={category.id} name={category.name} index={index} busy={busy} onPress={() => toggle(category.id)} />)}
      </View>
      <View style={styles.copy}>
        <AppText style={styles.headline}>ICAO 口语对练</AppText>
        <AppText style={styles.hint}>{free ? '准备好就可以开口，考官会自然展开对话'
          : '已选 ' + picked.length + ' 项 · 围绕「' + picked.map(item => item.name).join(' / ') + '」抽题'}</AppText>
      </View>
      <View style={styles.cloud}>
        <Pressable accessibilityRole="button" accessibilityState={{ selected: free }} hitSlop={4} disabled={busy}
          style={[styles.bubble, free && styles.free]} onPress={() => onSelect([])}>
          <AppText style={[styles.bubbleText, free && styles.freeText]}>自由聊</AppText>
        </Pressable>
        {categories.map(({ id, name }) => {
          const checked = selected.includes(id);
          return <Pressable key={id} accessibilityRole="checkbox" hitSlop={4} accessibilityLabel={name} accessibilityState={{ checked }}
            disabled={busy} style={[styles.bubble, checked && styles.picked]} onPress={() => toggle(id)}>
            <AppText style={[styles.bubbleText, checked && styles.pickedText]}>{name}</AppText>
          </Pressable>;
        })}
      </View>
      {children}
    </View>
    <View style={styles.dock}>
      <Pressable disabled={busy} accessibilityRole="button" accessibilityLabel="开始练习" accessibilityState={{ disabled: busy }}
        onPress={onStart} style={({ pressed }) => [styles.action, styles.light, (pressed || busy) && styles.dimmed]}>
        <Play color="#11131A" size={14} fill="#11131A" /><AppText style={styles.actionText} adjustsFontSizeToFit numberOfLines={1}>开始自由练习</AppText>
      </Pressable>
      <Pressable disabled={busy} accessibilityRole="button" accessibilityLabel="开始模考" onPress={onExam}
        style={({ pressed }) => [styles.action, styles.dim, (pressed || busy) && styles.dimmed]}>
        <Clock color="white" size={15} /><AppText style={[styles.actionText, styles.white]}>开始模考</AppText>
      </Pressable>
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  studio: { flexGrow: 1, width: '100%', maxWidth: 460, alignSelf: 'center', justifyContent: 'space-between', gap: 18, paddingTop: 6, paddingBottom: 26 },
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 18, paddingVertical: 8 },
  quota: { alignSelf: 'center', minHeight: 28, justifyContent: 'center', paddingHorizontal: 11, backgroundColor: 'rgba(255,255,255,0.11)', borderColor: 'rgba(255,255,255,0.16)', borderWidth: 0.5, borderRadius: 999 },
  quotaText: { color: 'rgba(255,255,255,0.90)', fontSize: 12.5, lineHeight: 17, fontWeight: '500', fontVariant: ['tabular-nums'] },
  arena: { width: '100%', maxWidth: 360, height: 200, alignItems: 'center', justifyContent: 'center' },
  orb: { borderRadius: 999, boxShadow: '0px 12px 36px rgba(59,130,246,0.32)' },
  glow: { boxShadow: '0px 14px 44px rgba(59,130,246,0.42)' },
  ring: { position: 'absolute', top: -10, left: -10, right: -10, bottom: -10, borderWidth: 1.5, borderColor: 'rgba(130,195,255,0.32)', borderRadius: 999 },
  slot: { position: 'absolute', maxWidth: '29%' },
  orbit: { flexDirection: 'row', alignItems: 'center', minHeight: 26, gap: 3, paddingLeft: 9, paddingRight: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 0.5, borderColor: 'rgba(255,255,255,0.32)', boxShadow: '0px 6px 18px rgba(0,0,0,0.26)' },
  compactOrbit: { paddingHorizontal: 4, gap: 1 },
  compactName: { fontSize: 10 },
  orbitText: { color: 'white', fontSize: 11.5, fontWeight: '600', lineHeight: 16, flexShrink: 1 },
  copy: { gap: 6, alignItems: 'center' },
  headline: { color: 'white', fontSize: 25, lineHeight: 32, fontWeight: '700', letterSpacing: -0.625 },
  hint: { color: 'rgba(235,238,248,0.66)', fontSize: 13.5, lineHeight: 20, textAlign: 'center', maxWidth: 332 },
  cloud: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center', paddingTop: 4 },
  bubble: { borderRadius: 999, minHeight: 34, justifyContent: 'center', paddingHorizontal: 14, backgroundColor: 'rgba(255,255,255,0.09)', borderColor: 'rgba(255,255,255,0.14)', borderWidth: 0.5 },
  bubbleText: { color: 'rgba(255,255,255,0.78)', fontWeight: '500', fontSize: 13, lineHeight: 18 },
  free: { backgroundColor: 'rgba(255,255,255,0.94)', borderColor: 'transparent', boxShadow: '0px 4px 16px rgba(90,160,255,0.24)' },
  freeText: { color: '#11131A', fontWeight: '600' },
  picked: { backgroundColor: 'rgba(96,165,250,0.20)', borderColor: 'rgba(125,195,255,0.44)' },
  pickedText: { color: '#BFDBFE', fontWeight: '600' },
  dock: { flexDirection: 'row', gap: 10, paddingTop: 6 },
  action: { flexDirection: 'row', flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 999, minHeight: 50, paddingHorizontal: 8 },
  light: { backgroundColor: '#FFFFFF' },
  dim: { backgroundColor: 'rgba(255,255,255,0.13)', borderWidth: 0.5, borderColor: 'rgba(255,255,255,0.2)' },
  actionText: { color: '#11131A', fontSize: 15, fontWeight: '600', lineHeight: 20 },
  white: { color: 'white' },
  dimmed: { opacity: 0.65 },
});
