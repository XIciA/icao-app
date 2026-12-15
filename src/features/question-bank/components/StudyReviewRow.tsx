import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { ChevronRight, type LucideIcon } from '@/components/ui/icons';
import { RecordIcon } from '@/components/visual/ServiceIcon';
import { colors } from '@/theme';

type ReviewRowProps = {
  title: string;
  subtitle?: string;
  icon: LucideIcon;
  color: string;
  tail?: ReactNode;
  first?: boolean;
  strong?: boolean;
  onPress(): void;
};

export function StudyReviewRow({ title, subtitle, icon, color, tail, first, strong, onPress }: ReviewRowProps) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [reviewStyles.row, pressed && reviewStyles.pressed]}>
    {!first && <View style={reviewStyles.separator} />}
    <RecordIcon icon={icon} color={color} />
    <View style={reviewStyles.copy}>
      <AppText style={[reviewStyles.title, strong && reviewStyles.strong]}>{title}</AppText>
      {subtitle ? <AppText numberOfLines={2} style={reviewStyles.subtitle}>{subtitle}</AppText> : null}
    </View>
    <View style={reviewStyles.tail}>
      {typeof tail === 'string' ? <AppText style={reviewStyles.count}>{tail}</AppText> : tail}
      <ChevronRight size={14} strokeWidth={2.4} color="#C7C7CC" />
    </View>
  </Pressable>;
}

export const reviewCanvas = '#F2F2F7';
export const reviewStyles = StyleSheet.create({
  bar: { backgroundColor: reviewCanvas, borderBottomWidth: 0 },
  screen: { width: '100%', maxWidth: 660, alignSelf: 'center', paddingTop: 12, paddingBottom: 40, gap: 16 },
  card: { borderRadius: 22, padding: 18, backgroundColor: colors.card, boxShadow: '0px 1px 2px rgba(15,23,42,0.03), 0px 6px 20px rgba(15,23,42,0.024)', gap: 14 },
  group: { gap: 8, paddingTop: 4 },
  heading: { color: colors.mutedForeground, fontWeight: '500', fontSize: 13, lineHeight: 18, letterSpacing: 0.065, paddingHorizontal: 14 },
  surface: { borderRadius: 20, overflow: 'hidden', backgroundColor: colors.card, borderWidth: 0, boxShadow: '0px 1px 2px rgba(15,23,42,0.03), 0px 6px 20px rgba(15,23,42,0.022)' },
  row: { minHeight: 52, paddingVertical: 12, paddingLeft: 15, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  separator: { position: 'absolute', top: 0, left: 57, right: 0, height: 0.5, backgroundColor: 'rgba(60,60,67,0.12)' },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 15.5, lineHeight: 20.5, letterSpacing: -0.18 },
  strong: { fontWeight: '600' },
  subtitle: { fontSize: 12.5, lineHeight: 17, color: '#8E8E93' },
  tail: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  count: { fontSize: 14, lineHeight: 19, color: '#8E8E93', fontVariant: ['tabular-nums'] },
  pill: { fontSize: 12, lineHeight: 16, fontWeight: '500', fontVariant: ['tabular-nums'], paddingHorizontal: 9, paddingVertical: 4, overflow: 'hidden', borderRadius: 999, color: '#0066D6', backgroundColor: 'rgba(0,122,255,0.10)' },
  green: { backgroundColor: 'rgba(36,138,61,0.11)', color: '#1D7A36' },
  red: { backgroundColor: 'rgba(215,0,21,0.10)', color: '#C8101C' },
  pressed: { backgroundColor: 'rgba(60,60,67,0.06)' },
});
