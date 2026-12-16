import { useId, type PropsWithChildren } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Screen } from '@/components/ui';
import { Check, Crown } from '@/components/ui/icons';
import { RecordIcon } from '@/components/visual/ServiceIcon';
import { colors } from '@/theme';
import { membershipBenefits } from './membership-benefits';

const accents = ['#007aff', '#5856d6', '#30b0c7', '#34c759', '#ff9500', '#007aff'];

export function MembershipPresentation({
  active,
  statusLoading = false,
  children,
}: PropsWithChildren<{ active: boolean; statusLoading?: boolean }>) {
  const { width } = useWindowDimensions();
  const gradient = 'membership' + useId().replace(/[^a-z0-9]/gi, '');
  return <Screen canvas="#f2f2f7" bottomInset scroll contentStyle={styles.screen} header={<TopBar title="会员权益" />}>
    <View style={[styles.layout, width >= 740 && styles.wide]}>
      <View style={[styles.column, width >= 740 && styles.half]}>
        <View style={styles.hero}>
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Svg width="100%" height="100%">
              <Defs><LinearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
                <Stop stopColor="#16181f" offset="0" /><Stop stopColor="#1e2330" offset="0.64" /><Stop stopColor="#252b3b" offset="1" />
              </LinearGradient></Defs>
              <Rect width="100%" height="100%" fill={'url(#' + gradient + ')'} />
            </Svg>
          </View>
          <View style={styles.row}>
            <View style={styles.badge}>
              <Crown size={13} color="#f6c453" />
              <AppText style={styles.badgeText}>听你五个 VIP</AppText>
            </View>
            <AppText
              variant="caption"
              style={styles.status}
              color={!statusLoading && active ? '#74e396' : 'rgba(255,255,255,.68)'}
            >
              {statusLoading ? '状态核对中' : active ? '会员续费' : '会员开通'}
            </AppText>
          </View>
          <AppText style={styles.heading} color="white">全题库 · AI 考官 · 全真模拟</AppText>
          <AppText style={styles.description} color="rgba(255,255,255,.76)">一站式覆盖 ICAO 四级与五级听、说、读、复诵全流程备考</AppText>
        </View>
        <AppText accessibilityRole="header" style={styles.section}>选择会员方案</AppText>
        {children}
      </View>
      <View style={[styles.column, width >= 740 && styles.half]}>
        <AppText accessibilityRole="header" style={styles.section}>核心专享权益</AppText>
        <View style={styles.list}>
          {membershipBenefits.map(({ icon, title, detail }, index) => <View style={styles.benefit} key={title}>
            <RecordIcon icon={icon} color={accents[index] ?? colors.primary} />
            <View style={[styles.copy, index > 0 && styles.separator]}>
              <AppText style={styles.title}>{title}</AppText>
              <AppText variant="caption" color={colors.mutedForeground}>{detail}</AppText>
            </View>
          </View>)}
        </View>
      </View>
    </View>
  </Screen>;
}

export function PlanDuration({ days, selected }: { days: number; selected: boolean }) {
  return <View style={styles.durationRow}>
    <View style={[styles.radio, selected && styles.radioSelected]}>
      {selected ? <Check size={12} color="white" strokeWidth={3} /> : null}
    </View>
    <AppText style={[styles.durationText, selected && styles.durationTextSelected]}>{days}天</AppText>
  </View>;
}

export const planStyles = StyleSheet.create({
  plans: { gap: 10 },
  plan: {
    alignItems: 'center',
    backgroundColor: 'white',
    borderColor: 'rgba(60, 60, 67, 0.08)',
    borderRadius: 18,
    borderWidth: 1.5,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'space-between',
    minHeight: 72,
    paddingHorizontal: 18,
    paddingVertical: 15,
  },
  selectedPlan: { backgroundColor: '#F5FAFF', borderColor: colors.primary },
  priceGroup: { alignItems: 'flex-end', flexShrink: 1, gap: 2, marginLeft: 'auto' },
  price: { fontSize: 22, letterSpacing: -0.5, lineHeight: 26, fontWeight: '700', fontVariant: ['tabular-nums'] },
  originalPrice: { fontSize: 12.5, lineHeight: 16, fontVariant: ['tabular-nums'], textDecorationLine: 'line-through' },
});

const styles = StyleSheet.create({
  screen: { paddingTop: 12, paddingBottom: 164 },
  layout: { width: '100%', maxWidth: 940, alignSelf: 'center', gap: 22 },
  wide: { flexDirection: 'row', alignItems: 'flex-start' },
  column: { gap: 13, minWidth: 0 }, half: { flex: 1 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  hero: { gap: 10, paddingHorizontal: 20, paddingVertical: 22, backgroundColor: '#16181f', borderRadius: 24, overflow: 'hidden' },
  badge: { alignItems: 'center', flexDirection: 'row', gap: 5, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: 'rgba(246,173,45,.18)' },
  badgeText: { color: '#f6c453', fontSize: 11.5, lineHeight: 15, fontWeight: '700' },
  status: { fontWeight: '600' },
  heading: { fontSize: 22, fontWeight: '700', letterSpacing: -.44, lineHeight: 28 },
  description: { fontSize: 13, lineHeight: 19 },
  section: { fontSize: 13, fontWeight: '500', lineHeight: 18, color: '#6e6e73', marginTop: 9, marginLeft: 14 },
  durationRow: { alignItems: 'center', flexDirection: 'row', flexShrink: 0, gap: 12 },
  durationText: { color: colors.foreground, fontSize: 17, fontWeight: '600', lineHeight: 22, fontVariant: ['tabular-nums'] },
  durationTextSelected: { color: colors.primary },
  radio: {
    alignItems: 'center',
    borderColor: 'rgba(60, 60, 67, 0.24)',
    borderRadius: 11,
    borderWidth: 1.5,
    height: 22,
    justifyContent: 'center',
    width: 22,
  },
  radioSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  list: { borderRadius: 20, backgroundColor: 'white', paddingLeft: 16, overflow: 'hidden' },
  benefit: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  copy: { flex: 1, paddingVertical: 13, paddingRight: 16, gap: 3 },
  separator: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(60, 60, 67, 0.12)' },
  title: { fontSize: 15, fontWeight: '600', lineHeight: 21 },
});
