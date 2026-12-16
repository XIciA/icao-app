import { useIsFocused } from '@react-navigation/native';
import { safeAppDestination } from '@/features/auth/guest-access';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { trackProductClick } from '@/platform/product-clicks.native';
import { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, type Href } from 'expo-router';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { NativeScreenBoundary } from '@/components/states/NativeScreenBoundary.native';
import { MembershipPresentation, PlanDuration, planStyles } from './MembershipPresentation';
import { AppText, BottomSheet, Button } from '@/components/ui';
import { colors, spacing } from '@/theme';
import { useCommerceRuntime } from './CommerceRuntimeProvider';
import { listMembershipProducts } from './membership-products.native';
import type { CommerceRuntimeOffering, CommerceRuntimeValue } from './commerce-runtime-types';

function displayDate(value: string | number | undefined | null) {
  if (value == null) return undefined;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return undefined;
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(date);
}

function isActiveEntitlement(entitlement: CommerceRuntimeValue['entitlement']) {
  if (entitlement?.membership.active !== true) return false;
  const expiresAt = entitlement.membership.expiresAt;
  if (!expiresAt || !entitlement.serverTime) return true;
  const expiryMs = Date.parse(expiresAt);
  const serverMs = Date.parse(entitlement.serverTime);
  if (!Number.isFinite(expiryMs) || !Number.isFinite(serverMs)) return true;
  return expiryMs > serverMs;
}

export function MembershipPage() {
  return <NativeScreenBoundary title="会员与购买" fallbackHref="/(tabs)/profile"><MembershipContent /></NativeScreenBoundary>;
}

function MembershipContent() {
  const commerce = useCommerceRuntime();
  const router = useRouter();
  const { from, next } = useLocalSearchParams<{ from?: string; next?: string }>();
  const focused = useIsFocused();
  const [selectedKey, setSelectedKey] = useState<CommerceRuntimeOffering['productKey']>('membership_31d_v1');
  const [showTerms, setShowTerms] = useState(false);
  const [actionError, setActionError] = useState('');
  const [localBusy, setLocalBusy] = useState(false);
  const actionRef = useRef(false);
  const activeRef = useRef(true);
  const returnedRef = useRef(false);
  useEffect(() => { activeRef.current = true; return () => { activeRef.current = false; }; }, []);
  const selected = commerce.offerings.find((offering) => offering.productKey === selectedKey);
  const products = Platform.OS === 'android' && commerce.offerings.length > 0
    ? commerce.offerings.map((offering) => ({ key: offering.productKey, durationDays: offering.durationDays }))
    : listMembershipProducts();
  useEffect(() => {
    if (Platform.OS === 'android' && commerce.offerings.length && !selected) setSelectedKey('membership_31d_v1');
  }, [commerce.offerings, selected]);
  const active = isActiveEntitlement(commerce.entitlement);
  const statusLoading = !commerce.entitlement && (commerce.phase === 'loading' || commerce.phase === 'reconciling');
  const busy = localBusy || ['loading', 'purchasing', 'restoring', 'reconciling'].includes(commerce.phase);
  const pending = commerce.phase === 'pending';
  const unavailable = !commerce.supported || commerce.phase === 'unavailable';
  const expiry = commerce.entitlement?.membership.expiresAt;
  const expiresLabel = displayDate(expiry);
  const renewalLabel = active && selected && expiry ? displayDate(Date.parse(expiry) + selected.durationDays * 86_400_000) : undefined;
  const canPurchase = commerce.supported && commerce.phase === 'ready' && Boolean(selected) && !busy;
  const status = actionError || commerce.error?.userMessage || commerce.message;
  const isErrorStatus = Boolean(actionError) || (commerce.phase === 'error' && commerce.error?.code !== 'purchase-cancelled');

  useEffect(() => {
    if (!focused) { returnedRef.current = false; return; }
    if (!active || returnedRef.current) return;
    if (commerce.phase !== 'ready' && commerce.error?.operation !== 'catalog') return;
    const target = safeAppDestination(next);
    if (target && !target.startsWith('/account/membership')) { returnedRef.current = true; router.replace(target as Href); return; }
    if (from !== 'learning') return;
    returnedRef.current = true;
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  }, [active, commerce.phase, commerce.error?.operation, focused, from, next, router]);

  async function run(action: () => Promise<unknown>) {
    if (actionRef.current) return;
    actionRef.current = true; setLocalBusy(true); setActionError('');
    try { await action(); }
    catch { if (activeRef.current) setActionError('操作未完成，请稍后重试。'); }
    finally { actionRef.current = false; if (activeRef.current) setLocalBusy(false); }
  }
  const label = busy
    ? commerce.phase === 'restoring' ? '正在恢复购买…' : commerce.phase === 'purchasing' ? '正在确认购买…' : '正在核对…'
    : pending ? '等待购买确认'
    : unavailable ? '当前暂不可购买'
    : selected ? `${active ? '续费' : '开通'}${selected.durationDays}天会员 · ${selected.localizedPrice}`
    : '暂时无法购买';

  return <MembershipPresentation active={active} statusLoading={statusLoading}>
    <View accessibilityRole="radiogroup" style={styles.plans}>
      {products.map((product) => {
        const offering = commerce.offerings.find((item) => item.productKey === product.key);
        const selected = selectedKey === product.key;
        const definition = listMembershipProducts().find((item) => item.key === product.key);
        const originalPrice = offering?.currencyCode === 'CNY' ? definition?.originalPriceCny
          : offering?.currencyCode === 'USD' ? definition?.referencePriceUsd : undefined;
        const usd = offering?.currencyCode === 'USD';
        return <Pressable key={product.key} accessibilityRole="radio" accessibilityLabel={`${product.durationDays}天会员`}
          accessibilityState={{ selected, disabled: busy || pending }} disabled={busy || pending}
          onPress={() => setSelectedKey(product.key)} style={({ pressed }) => [styles.plan, selected && styles.selectedPlan, pressed && styles.pressed]}>
          <PlanDuration days={product.durationDays} selected={selected} />
          <View style={styles.priceGroup}>
            <AppText color={selected ? colors.primary : colors.foreground} style={styles.price}>{offering?.localizedPrice ?? '—'}</AppText>
            {originalPrice != null ? <AppText color={colors.mutedForeground} variant="caption" style={styles.originalPrice}
              accessibilityLabel={usd ? `换算参考价${originalPrice}美元` : `原价${originalPrice}元`}>{usd ? 'US$' : '¥'}{originalPrice}</AppText> : null}
          </View>
        </Pressable>;
      })}
    </View>
    {active && expiresLabel ? <View style={styles.validity}><AppText color={colors.mutedForeground} variant="caption" style={[styles.center, styles.tabular]}>当前有效期至 {expiresLabel}</AppText>{renewalLabel ? <AppText color={colors.mutedForeground} variant="caption" style={[styles.center, styles.tabular]}>续费后预计至 {renewalLabel}</AppText> : null}</View> : null}
    <Button disabled={!canPurchase} loading={busy} onPress={() => { if (selected) { trackProductClick('purchase', selected.productKey); void run(() => commerce.purchase(selected.productKey)); } }} size="lg" style={styles.purchase} testID="membership-purchase">{label}</Button>
    {status ? <AppText accessibilityLiveRegion="polite" accessibilityRole={isErrorStatus ? 'alert' : undefined} color={isErrorStatus ? colors.destructive : colors.mutedForeground} style={styles.center} variant="caption">{status}</AppText> : null}
    {!commerce.supported ? <AppText color={colors.mutedForeground} style={styles.center} variant="caption">当前设备暂不支持购买。已购买的权益以账号实际状态为准。</AppText> : null}
    {commerce.supported && (pending || (['error', 'unavailable'].includes(commerce.phase) && commerce.error?.retryable !== false)) ?
      <Button disabled={busy} onPress={() => void run(commerce.refresh)} surface="grouped" variant="secondary">{pending ? '检查购买结果' : '重新检查'}</Button> : null}
    {Platform.OS === 'android' && commerce.canCancelPendingPurchase && commerce.cancelPendingPurchase ?
      <Button disabled={busy} onPress={() => void run(commerce.cancelPendingPurchase!)} size="sm" textColor={colors.mutedForeground} variant="ghost">取消未支付订单</Button> : null}
    <View style={styles.footer}>
      {Platform.OS === 'ios' ? <Button disabled={busy || !commerce.supported} onPress={() => void run(commerce.restorePurchases)} size="sm" textColor={colors.mutedForeground} variant="ghost">恢复购买</Button> : null}
      <Button onPress={() => setShowTerms(true)} size="sm" textColor={colors.mutedForeground} variant="ghost">购买须知</Button>
    </View>
    <BottomSheet visible={showTerms} onClose={() => setShowTerms(false)} accessibilityLabel="购买须知">
      <View style={styles.terms}>
        <AppText variant="sectionTitle">购买须知</AppText>
        <AppText style={styles.termsText}>一次购买，到期不自动续费。</AppText>
        <AppText style={styles.termsText}>价格以支付平台显示为准。美元划线价按人民币参考价折算。有效期内续费将顺延会员时间，不会立即补充 AI 额度；每周额度按原周期恢复。</AppText>
        <AppText style={styles.termsText}>购买和恢复的权益归属原购买账号。若购买结果尚未确认，请等待自动核对，避免重复付款。</AppText>
        <AppText style={styles.termsText}>会员到期后保留学习数据；会员题面、参考答案和音频按当前权限开放。</AppText>
        <Button onPress={() => setShowTerms(false)} variant="secondary">关闭</Button>
      </View>
    </BottomSheet>
  </MembershipPresentation>;
}

const styles = StyleSheet.create({
  ...planStyles, pressed: { opacity: 0.8 },
  validity: { gap: spacing[1] },
  tabular: { fontVariant: ['tabular-nums'] },
  purchase: { marginTop: spacing[1] }, center: { textAlign: 'center' },
  footer: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: spacing[4] },
  terms: { gap: spacing[3] },
  termsText: { color: '#3a3a3c', fontSize: 14.5, lineHeight: 22 },
});
