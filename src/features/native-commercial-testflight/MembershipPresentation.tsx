import { useState, type PropsWithChildren, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, View, type ViewStyle } from 'react-native';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Screen } from '@/components/ui';
import { RecordIcon } from '@/components/visual/ServiceIcon';
import { colors } from '@/theme';
import { membershipBenefits } from './membership-benefits';

const accents = ['#007aff', '#5856d6', '#30b0c7', '#34c759', '#ff9500', '#007aff'];

type Props = PropsWithChildren<{
  active: boolean;
  statusLoading?: boolean;
  expiresLabel?: string;
  actions?: ReactNode;
}>;

export function MembershipPresentation({ active, statusLoading, expiresLabel, children, actions }: Props) {
  const { width, height, fontScale } = useLayoutDimensions();
  const { bottom } = useSafeAreaInsets();
  const [dockHeight, setDockHeight] = useState(0);
  const wide = width >= 700;
  // When space is tight, keep all actions in the same scroll flow as the plans.
  const dock = !!actions && !wide && height >= 550 && fontScale <= 1.3;
  const status = statusLoading ? '状态核对中' : active ? (expiresLabel ? '当前有效期至 ' + expiresLabel : '会员续费') : '';
  return <Screen canvas="#F2F2F7" contentStyle={styles.screen} header={<TopBar title="会员权益" />}>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[
      styles.scroll, { paddingBottom: dock ? dockHeight + 22 : bottom + 32 },
    ]}>
      <View style={styles.layout}>
        <View style={styles.section}>
          <AppText accessibilityRole="header" style={styles.eyebrow}>会员专享权益</AppText>
          <View style={styles.list}>
            {membershipBenefits.map(({ icon, title, detail }, index) => <View
              style={[styles.benefit, wide && styles.column]} key={title}>
              <RecordIcon icon={icon} color={accents[index] ?? colors.primary} />
              <View style={[styles.copy, index >= (wide ? 2 : 1) && styles.separator]}>
                <AppText style={styles.title}>{title}</AppText>
                <AppText style={styles.detail}>{detail}</AppText>
              </View>
            </View>)}
          </View>
        </View>
        <View style={styles.section}>
          <View style={styles.heading}>
            <AppText accessibilityRole="header" style={styles.eyebrow}>选择会员方案</AppText>
            {!!status && <AppText style={[styles.detail, styles.status]}>{status}</AppText>}
          </View>
          {children}
        </View>
        {!dock && actions ? <View style={styles.actions}>{actions}</View> : null}
      </View>
    </ScrollView>
    {dock && <View onLayout={event => setDockHeight(event.nativeEvent.layout.height)}
      style={[styles.dock, { maxHeight: height * .46, paddingBottom: Math.max(8, bottom) }]}>
      {Platform.OS === 'ios' && <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <BlurView style={StyleSheet.absoluteFill} tint="systemChromeMaterialLight" intensity={85} />
      </View>}
      <ScrollView bounces={false} contentContainerStyle={styles.actions}>{actions}</ScrollView>
    </View>}
  </Screen>;
}

export function PlanDuration({ days, selected }: { days: number; selected: boolean }) {
  return <AppText style={[styles.days, selected && styles.selected]}>{days} 天</AppText>;
}

export function PurchaseNote({ renewal, waiting }: { renewal?: string; waiting?: boolean }) {
  return <AppText variant="caption" style={styles.note} color={waiting ? '#985600' : colors.mutedForeground}>
    {waiting ? '正在等待购买确认，请勿重复付款' : (renewal ? '续费后预计至 ' + renewal + ' · ' : '一次购买，') + '到期不自动续费'}
  </AppText>;
}

export const planStyles = StyleSheet.create({
  plans: { flexDirection: 'row', gap: 10 },
  plan: {
    flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', gap: 4,
    backgroundColor: '#FFFFFF', borderRadius: 18, borderColor: 'transparent', borderWidth: 1.5,
    paddingHorizontal: 4, paddingVertical: 14, minHeight: 103,
    boxShadow: '0px 4px 14px rgba(15,23,42,0.04)',
  },
  selectedPlan: { backgroundColor: '#F4F9FF', borderColor: colors.primary, boxShadow: '0px 6px 18px rgba(0,122,255,0.10)' },
  priceGroup: { width: '100%', alignItems: 'center', gap: 3 },
  price: { width: '100%', textAlign: 'center', fontSize: 24, letterSpacing: -.6, lineHeight: 30, fontWeight: '700', fontVariant: ['tabular-nums'] },
  originalPrice: { fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'], textDecorationLine: 'line-through' },
});

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 0 },
  scroll: { paddingHorizontal: 16, paddingTop: 10 },
  layout: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: 20 },
  section: { gap: 8 },
  eyebrow: { paddingLeft: 14, fontSize: 13, lineHeight: 18, fontWeight: '500', color: '#6E6E73' },
  list: { borderRadius: 20, backgroundColor: '#FFF', flexDirection: 'row', flexWrap: 'wrap' },
  benefit: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 11, paddingLeft: 14 },
  column: { width: '50%' },
  copy: { flex: 1, paddingRight: 14, paddingVertical: 10, gap: 2 },
  separator: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(60,60,67,0.12)' },
  title: { fontSize: 14.5, fontWeight: '600', lineHeight: 19, letterSpacing: -.16 },
  detail: { fontSize: 12, lineHeight: 16, color: '#6E6E73' },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4, paddingRight: 14 },
  status: { marginLeft: 'auto', fontVariant: ['tabular-nums'] },
  days: { fontSize: 14, fontWeight: '600', lineHeight: 18 },
  selected: { color: colors.primary },
  note: { textAlign: 'center', fontVariant: ['tabular-nums'] },
  actions: { gap: 9 },
  dock: {
    position: 'absolute', bottom: 0, left: 0, right: 0, paddingTop: 12, paddingHorizontal: 16,
    backgroundColor: Platform.OS === 'ios' ? 'transparent' : 'rgba(249,249,252,0.96)',
    borderTopWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(60,60,67,.1)',
    ...Platform.select({ web: { backdropFilter: 'blur(24px) saturate(180%)' } as ViewStyle }),
  },
});
