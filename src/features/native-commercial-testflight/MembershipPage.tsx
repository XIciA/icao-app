import { useEffect, useRef, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { useLocalSearchParams, type Href } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { useAppRouter } from '@/components/navigation/useAppRouter';
import { AppText, BottomSheet, Button } from '@/components/ui';
import { safeAppDestination } from '@/features/auth/guest-access';
import { colors, spacing } from '@/theme';

import { useCommerceRuntime } from './CommerceRuntimeProvider';
import type { CommerceRuntimeOffering, CommerceRuntimeValue } from './commerce-runtime-types';
import { listMembershipProducts } from './membership-products.native';
import { membershipReleaseCopy } from './membership-release-copy';
import { MembershipPresentation, PlanDuration, planStyles } from './MembershipPresentation';

function formatDate(value: string | number | null | undefined) {
  if (value == null) return undefined;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return undefined;
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

function isActiveEntitlement(entitlement: CommerceRuntimeValue['entitlement']) {
  if (entitlement?.membership.active !== true) return false;
  const expiresAt = entitlement.membership.expiresAt;
  if (!expiresAt) return true;
  const expiryMs = Date.parse(expiresAt);
  const referenceMs = entitlement.serverTime ? Date.parse(entitlement.serverTime) : Date.now();
  if (!Number.isFinite(expiryMs) || !Number.isFinite(referenceMs)) return true;
  return expiryMs > referenceMs;
}

export function MembershipPage() {
  const commerce = useCommerceRuntime();
  const router = useAppRouter();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const focused = useIsFocused();
  const resumed = useRef(false);
  const [selectedKey, setSelectedKey] = useState<CommerceRuntimeOffering['productKey']>('membership_31d_v1');
  const [showTerms, setShowTerms] = useState(false);

  const busy = ['loading', 'purchasing', 'restoring', 'reconciling'].includes(commerce.phase);
  const purchasePending = commerce.phase === 'pending';
  const unavailable = !commerce.supported || commerce.phase === 'unavailable';
  const active = isActiveEntitlement(commerce.entitlement);
  const statusLoading = !commerce.entitlement && (commerce.phase === 'loading' || commerce.phase === 'reconciling');

  useEffect(() => {
    if (!focused) { resumed.current = false; return; }
    const target = safeAppDestination(next);
    if (active && !resumed.current && target && !target.startsWith('/account/membership')) {
      resumed.current = true;
      router.replace(target as Href);
    }
  }, [active, focused, next, router]);

  const products = commerce.offerings.length > 0
    ? commerce.offerings.map((offering) => ({ key: offering.productKey, durationDays: offering.durationDays }))
    : listMembershipProducts();
  const selected = commerce.offerings.find((offering) => offering.productKey === selectedKey);
  const expiry = commerce.entitlement?.membership.expiresAt;
  const expiresLabel = formatDate(expiry);
  const renewalLabel = active && selected && expiry
    ? formatDate(Date.parse(expiry) + selected.durationDays * 86_400_000)
    : undefined;
  const canPurchase = commerce.supported && commerce.phase === 'ready' && Boolean(selected) && !busy;
  const statusMessage = commerce.error?.userMessage ?? commerce.message;
  const isErrorStatus = commerce.phase === 'error' && commerce.error?.code !== 'purchase-cancelled';

  const ctaLabel = busy
    ? commerce.phase === 'restoring'
      ? '正在恢复购买…'
      : commerce.phase === 'purchasing'
        ? '正在确认购买…'
        : '正在核对…'
    : purchasePending
      ? '等待购买确认'
      : unavailable
        ? '当前暂不可购买'
        : selected
          ? `${active ? '续费' : '开通'}${selected.durationDays}天会员 · ${selected.localizedPrice}`
          : '暂时无法购买';

  return (
    <MembershipPresentation active={active} statusLoading={statusLoading}>
      <View accessibilityRole="radiogroup" style={styles.plans}>
        {products.map((product) => {
          const offering = commerce.offerings.find((item) => item.productKey === product.key);
          const chosen = selectedKey === product.key;
          const definition = listMembershipProducts().find((item) => item.key === product.key);
          const originalPrice = offering?.currencyCode === 'CNY'
            ? definition?.originalPriceCny
            : offering?.currencyCode === 'USD'
              ? definition?.referencePriceUsd
              : undefined;
          const usd = offering?.currencyCode === 'USD';
          return (
            <Pressable
              key={product.key}
              accessibilityLabel={`${product.durationDays}天会员`}
              accessibilityRole="radio"
              accessibilityState={{ selected: chosen, disabled: busy || purchasePending || unavailable }}
              disabled={busy || purchasePending || unavailable}
              onPress={() => setSelectedKey(product.key)}
              style={({ pressed }) => [
                styles.plan,
                chosen && styles.selectedPlan,
                pressed && styles.pressed,
              ]}
            >
              <PlanDuration days={product.durationDays} selected={chosen} />
              <View style={styles.priceGroup}>
                <AppText color={chosen ? colors.primary : colors.foreground} style={styles.price}>
                  {offering?.localizedPrice ?? '—'}
                </AppText>
                {originalPrice != null ? (
                  <AppText
                    accessibilityLabel={usd ? `换算参考价${originalPrice}美元` : `原价${originalPrice}元`}
                    color={colors.mutedForeground}
                    style={styles.originalPrice}
                    variant="caption"
                  >
                    {usd ? 'US$' : '¥'}{originalPrice}
                  </AppText>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>

      {active && expiresLabel ? (
        <View style={styles.validity}>
          <AppText color={colors.mutedForeground} style={[styles.center, styles.tabular]} variant="caption">
            当前有效期至 {expiresLabel}
          </AppText>
          {renewalLabel ? (
            <AppText color={colors.mutedForeground} style={[styles.center, styles.tabular]} variant="caption">
              续费后预计至 {renewalLabel}
            </AppText>
          ) : null}
        </View>
      ) : null}

      <Button
        disabled={!canPurchase}
        loading={busy}
        onPress={() => { if (selected) void commerce.purchase(selected.productKey); }}
        size="lg"
        style={styles.purchase}
        testID="membership-purchase"
      >
        {ctaLabel}
      </Button>

      {!commerce.supported ? (
        <View style={styles.noticeCard}>
          <AppText style={styles.noticeTitle}>{membershipReleaseCopy.unsupportedTitle}</AppText>
          <AppText color={colors.mutedForeground} variant="caption">
            {membershipReleaseCopy.unsupportedDescription}
          </AppText>
        </View>
      ) : null}

      {statusMessage ? (
        <AppText
          accessibilityLiveRegion="polite"
          accessibilityRole={isErrorStatus ? 'alert' : undefined}
          color={isErrorStatus ? colors.destructive : colors.mutedForeground}
          style={styles.center}
          variant="caption"
        >
          {statusMessage}
        </AppText>
      ) : null}

      {commerce.supported && (purchasePending || (['error', 'unavailable'].includes(commerce.phase) && commerce.error?.retryable !== false)) ? (
        <Button
          disabled={busy}
          onPress={() => { void commerce.refresh(); }}
          surface="grouped"
          variant="secondary"
        >
          {purchasePending ? '检查购买结果' : '重新检查'}
        </Button>
      ) : null}

      <View style={styles.footer}>
        {commerce.supported ? (
          <Button
            disabled={busy}
            onPress={() => { void commerce.restorePurchases(); }}
            size="sm"
            textColor={colors.mutedForeground}
            variant="ghost"
          >
            恢复购买
          </Button>
        ) : null}
        <Button
          onPress={() => setShowTerms(true)}
          size="sm"
          textColor={colors.mutedForeground}
          variant="ghost"
        >
          购买须知
        </Button>
      </View>

      <BottomSheet accessibilityLabel="购买须知" onClose={() => setShowTerms(false)} visible={showTerms}>
        <View style={styles.terms}>
          <AppText variant="sectionTitle">购买须知</AppText>
          <AppText style={styles.termsText}>一次购买，到期不自动续费。</AppText>
          <AppText style={styles.termsText}>所有档位均为非自动续期商品。价格以支付平台当前显示为准；购买成功后，会员时间会顺延添加到现有有效期之后。</AppText>
          <AppText style={styles.termsText}>购买和恢复的权益归属原购买账号。会员到期后保留学习数据；会员题面、参考答案和音频按当前权限开放。</AppText>
          <Button onPress={() => setShowTerms(false)} variant="secondary">关闭</Button>
        </View>
      </BottomSheet>
    </MembershipPresentation>
  );
}

const styles = StyleSheet.create({
  ...planStyles,
  pressed: { opacity: 0.8 },
  validity: { gap: spacing[1] },
  tabular: { fontVariant: ['tabular-nums'] },
  purchase: { marginTop: spacing[1] },
  center: { textAlign: 'center' },
  noticeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    gap: 6,
    padding: 16,
  },
  noticeTitle: {
    color: colors.foreground,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 21,
  },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[4], justifyContent: 'center' },
  terms: { gap: spacing[3] },
  termsText: { color: '#3a3a3c', fontSize: 14.5, lineHeight: 22 },
});
