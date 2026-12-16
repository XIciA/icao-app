import { COMMERCE_ENVIRONMENT_HEADER } from '@icao/contracts';
import type { AiAllowanceResponse, AiAllowanceSummary } from '@icao/contracts/commerce-rules';
import { useFocusEffect } from 'expo-router';
import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, AppState, Platform, StyleSheet, View } from 'react-native';

import { AppText, BottomSheet, Button, Card } from '@/components/ui';
import { DetailRow } from '@/components/ui/DetailGroup';
import { useAuth } from '@/features/auth/AuthProvider';
import { subscribeCommerceEntitlementChanges } from '@/features/native-commercial-testflight/commerce-entitlement-events';
import { getNativeCommerceEnvironmentState, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment.native';
import { CommerceRuntimeContext } from '@/features/native-commercial-testflight/commerce-runtime-context.native';
import { apiRequest } from '@/platform/api-client';
import { colors, radii, spacing } from '@/theme';

function localTime(value: string) {
  const date = new Date(value);
  return `${date.getMonth() + 1}月${date.getDate()}日 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function allowanceCopy(allowance: AiAllowanceSummary) {
  const percent = allowance.remainingPercent;
  const amount = percent > 0 && percent < 1 ? '不足1%' : `${Math.floor(percent)}%`;
  if ((allowance.mode === 'unavailable' || allowance.mode === 'expired')
    && allowance.bonus && Number.isFinite(allowance.bonus.available) && allowance.bonus.available > 0) {
    return { title: 'AI学习额度', value: '赠送额度可用',
      detail: allowance.bonus.expiresAt ? `最早到期：${localTime(allowance.bonus.expiresAt)}` : '' };
  }
  if (allowance.mode === 'expired') return { title: 'AI 每周使用限额', value: '会员已到期', detail: '' };
  if (allowance.mode === 'unavailable' && allowance.reason === 'trial_already_claimed') {
    return { title: 'AI体验额度', value: '体验额度已领取', detail: '注销后重新注册不再赠送' };
  }
  if (allowance.mode === 'unavailable') return { title: 'AI 每周使用限额', value: '暂时无法读取', detail: '' };
  if (allowance.mode === 'trial') return { title: 'AI 体验剩余', value: amount, detail: '一次性体验，用完不再补充' };
  const expires = allowance.membershipExpiresAt;
  const reset = allowance.resetAt;
  const detail = expires && (!reset || Date.parse(expires) <= Date.parse(reset))
    ? `会员到期：${localTime(expires)}`
    : reset ? `重置时间：${localTime(reset)}` : '';
  return { title: 'AI 每周使用限额', value: `剩余 ${amount}`, detail };
}

/** A read-only view of the existing account/environment allowance owner. */
export function AiAllowanceCard({ compact = false, serviceRow }: { compact?: boolean; serviceRow?: (detail: string) => React.ReactElement }) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const mountedRef = useRef(true);
  const refreshRef = useRef<(() => Promise<void>) | undefined>(undefined);
  const { account, accountReady } = useAuth();
  const commerce = useContext(CommerceRuntimeContext);
  const environment = useSyncExternalStore(subscribeNativeCommerceEnvironment, getNativeCommerceEnvironmentState);
  const accountId = accountReady ? account?.accountId : undefined;
  const ownerKey = `${accountId ?? ''}:${environment.environment}:${environment.generation}`;
  const ready = !!accountId && environment.accountId === accountId && environment.status === 'active';
  const envFailed = !!accountId && environment.accountId === accountId && environment.status === 'inactive';
  const retryEnvironment = envFailed && Platform.OS === 'web' && commerce?.entitlementChange?.accountId === accountId
    ? commerce.refresh : undefined;
  const [result, setResult] = useState<{ key: string; allowance?: AiAllowanceSummary; failed?: boolean }>();

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useFocusEffect(useCallback(() => {
    if (!ready) {
      refreshRef.current = undefined;
      return;
    }
    let active = true;
    let requestId = 0;
    let controller: AbortController | undefined;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      const request = ++requestId;
      controller?.abort();
      clearTimeout(refreshTimer);
      const nextController = new AbortController();
      controller = nextController;
      try {
        const response = await apiRequest<AiAllowanceResponse>('/v1/commerce/allowance/current', {
          headers: { [COMMERCE_ENVIRONMENT_HEADER]: environment.environment }, signal: nextController.signal,
        });
        const value = response.allowance;
        if (response.environment !== environment.environment || !value || !Number.isFinite(value.remainingPercent)
          || value.remainingPercent < 0 || value.remainingPercent > 100) throw new Error('invalid_allowance');
        if (!active || request !== requestId) return;
        setResult({ key: ownerKey, allowance: value });
        // Use the service clock for refresh boundaries, never infer a grant from the device clock.
        const next = [value.resetAt, value.membershipExpiresAt, value.bonus?.expiresAt].filter((time): time is string => !!time)
          .map((time) => Date.parse(time) - Date.parse(response.serverTime)).filter((delay) => delay > 0);
        refreshTimer = setTimeout(() => { void refresh(); }, Math.min(...next, 30_000) + 500);
      } catch {
        if (active && request === requestId) setResult({ key: ownerKey, failed: true });
      }
    }
    refreshRef.current = refresh;
    void refresh();
    const appState = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    const unsubscribe = subscribeCommerceEntitlementChanges((change) => {
      if (change.accountId === accountId && change.environment === environment.environment) void refresh();
    });
    return () => {
      active = false;
      if (refreshRef.current === refresh) refreshRef.current = undefined;
      controller?.abort();
      clearTimeout(refreshTimer);
      appState.remove();
      unsubscribe();
    };
  }, [accountId, environment.environment, ownerKey, ready]));

  const handleRetry = useCallback(() => {
    const fn = envFailed ? retryEnvironment : refreshRef.current;
    if (!fn || retrying) return;
    setRetrying(true);
    void fn().finally(() => {
      if (mountedRef.current) setRetrying(false);
    });
  }, [envFailed, retryEnvironment, retrying]);

  const visible = ready && result?.key === ownerKey ? result : undefined;
  const allowance = visible?.allowance;
  const hasPositiveBonus = Boolean(allowance?.bonus && Number.isFinite(allowance.bonus.available) && allowance.bonus.available > 0);
  const isLoadError = Boolean(
    envFailed
      || visible?.failed
      || (allowance?.mode === 'unavailable' && allowance.reason !== 'trial_already_claimed' && !hasPositiveBonus),
  );
  const canRetry = Boolean(retryEnvironment || (ready && isLoadError));
  const recoveryHint = Platform.OS === 'web'
    ? (retryEnvironment ? '暂时无法读取本地数据，请重试。' : '请刷新页面重试。')
    : '暂时无法读取本机数据，请完全关闭 App 后重新打开。';
  const isLoading = !visible && !envFailed;
  const copy = allowance ? allowanceCopy(allowance) : {
    title: 'AI 每周使用限额', value: isLoadError ? '暂时无法读取' : '正在读取…', detail: '',
  };
  const showProgress = Boolean(allowance && (allowance.mode === 'weekly' || allowance.mode === 'trial'));
  const remainingPercent = allowance?.remainingPercent ?? 0;
  const isExhausted = showProgress && remainingPercent <= 0;
  const isLow = showProgress && remainingPercent > 0 && remainingPercent <= 15;
  const isExpiredNoBonus = allowance?.mode === 'expired' && !hasPositiveBonus;

  if (serviceRow) return serviceRow(copy.value);

  if (compact) {
    return (
      <>
        <DetailRow label={allowance?.mode === 'trial' ? 'AI 体验额度' : '本周 AI 额度'} onPress={() => setDetailsOpen(true)}>
          <AppText
            color={isLoadError ? colors.destructive : isExhausted || isLow ? '#C96000' : colors.primary}
            style={styles.tabular}
            variant="caption"
          >
            {copy.value}
          </AppText>
        </DetailRow>
        <BottomSheet accessibilityLabel="AI 额度详情" onClose={() => setDetailsOpen(false)} visible={detailsOpen}>
          <View style={styles.sheet}>
            <AppText variant="sectionTitle">{copy.title}</AppText>
            <AppText
              color={isLoadError ? colors.destructive : isExhausted || isLow ? '#C96000' : colors.primary}
              style={styles.tabular}
              variant="cardTitle"
            >
              {copy.value}
            </AppText>
            {copy.detail ? <AppText style={styles.tabular} variant="caption">{copy.detail}</AppText> : null}
            {envFailed ? <AppText color={colors.mutedForeground} variant="caption">{recoveryHint}</AppText> : null}
            {showProgress && hasPositiveBonus ? (
              <AppText style={styles.tabular} variant="caption">
                额外赠送额度可用{allowance?.bonus?.expiresAt ? ` · 最早到期：${localTime(allowance.bonus.expiresAt)}` : ''}
              </AppText>
            ) : null}
            {canRetry ? (
              <Button loading={retrying} onPress={handleRetry} variant="tinted">重试</Button>
            ) : null}
            <Button onPress={() => setDetailsOpen(false)} variant="secondary">关闭</Button>
          </View>
        </BottomSheet>
      </>
    );
  }

  const badge = isLoadError
    ? { label: '读取失败', tone: 'red' as const }
    : isExpiredNoBonus
      ? { label: '已到期', tone: 'amber' as const }
      : isExhausted && !hasPositiveBonus
        ? { label: allowance?.mode === 'weekly' ? '本周已用完' : '已用完', tone: 'amber' as const }
        : isLow
          ? { label: '即将用完', tone: 'amber' as const }
          : null;

  return (
    <Card style={styles.card}>
      <View style={styles.headerRow}>
        <AppText style={styles.title}>{copy.title}</AppText>
        {badge ? (
          <View style={[styles.pill, badge.tone === 'red' ? styles.pillRed : styles.pillAmber]}>
            <AppText
              color={badge.tone === 'red' ? colors.destructive : '#C96000'}
              style={styles.pillText}
              variant="micro"
            >
              {badge.label}
            </AppText>
          </View>
        ) : null}
      </View>

      {isLoading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator color={colors.primary} size="small" />
          <AppText style={styles.statusValue}>{copy.value}</AppText>
        </View>
      ) : isLoadError ? (
        <View style={styles.errorRow}>
          <View style={styles.errorCopy}>
            <AppText style={styles.statusValue}>{copy.value}</AppText>
            <AppText color={colors.mutedForeground} variant="caption">
              {envFailed ? recoveryHint : '请检查网络连接后重试'}
            </AppText>
          </View>
          {canRetry ? (
            <Button loading={retrying} onPress={handleRetry} size="sm" variant="tinted">
              重试
            </Button>
          ) : null}
        </View>
      ) : showProgress ? (
        <AppText
          style={[
            styles.value,
            isLow && styles.valueLow,
            isExhausted && !hasPositiveBonus && styles.valueExhausted,
          ]}
          variant="caption"
        >
          {copy.value}
        </AppText>
      ) : (
        <AppText style={styles.statusValue} variant="caption">{copy.value}</AppText>
      )}

      {showProgress && allowance ? (
        <View
          accessible
          accessibilityLabel={copy.title}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: allowance.remainingPercent, text: copy.value }}
          style={[
            styles.track,
            isLow && styles.trackLow,
            isExhausted && styles.trackExhausted,
          ]}
        >
          <View
            style={[
              styles.fill,
              isLow && styles.fillLow,
              {
                width: allowance.remainingPercent <= 0
                  ? '0%'
                  : `${Math.min(100, Math.max(allowance.remainingPercent, 3))}%`,
              },
            ]}
          />
        </View>
      ) : null}

      {showProgress && hasPositiveBonus ? (
        <AppText color={colors.mutedForeground} style={styles.detail} variant="caption">
          额外赠送额度可用{allowance?.bonus?.expiresAt ? ` · 最早到期：${localTime(allowance.bonus.expiresAt)}` : ''}
        </AppText>
      ) : null}

      {isExpiredNoBonus ? (
        <AppText color={colors.mutedForeground} style={styles.detail} variant="caption">
          续费会员后即可恢复每周 AI 学习额度
        </AppText>
      ) : null}

      {copy.detail ? (
        <AppText color={colors.mutedForeground} style={styles.detail} variant="caption">
          {copy.detail}
        </AppText>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 20, gap: 6, padding: 18 },
  headerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
  },
  title: {
    color: '#6e6e73',
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: -0.1,
    lineHeight: 18,
  },
  pill: {
    borderRadius: radii.full,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  pillAmber: { backgroundColor: '#FFF3E5' },
  pillRed: { backgroundColor: '#FFECEE' },
  pillText: { fontSize: 11.5, fontWeight: '600', lineHeight: 15 },
  value: {
    color: colors.foreground,
    fontSize: 30,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
    letterSpacing: -0.6,
    lineHeight: 36,
    marginTop: 2,
  },
  valueLow: { color: '#C96000' },
  valueExhausted: { color: '#6E6E73' },
  statusValue: {
    color: colors.foreground,
    fontSize: 20,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    letterSpacing: -0.3,
    lineHeight: 26,
    marginTop: 2,
  },
  loadingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  errorRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'space-between',
    marginTop: 2,
  },
  errorCopy: { flex: 1, gap: 3, minWidth: 160 },
  track: {
    backgroundColor: colors.primary10,
    borderRadius: radii.full,
    height: 8,
    marginTop: spacing[2],
    overflow: 'hidden',
  },
  trackLow: { backgroundColor: 'rgba(201, 96, 0, 0.14)' },
  trackExhausted: { backgroundColor: 'rgba(118, 118, 128, 0.14)' },
  fill: {
    backgroundColor: colors.primary,
    borderRadius: radii.full,
    height: '100%',
  },
  fillLow: { backgroundColor: '#C96000' },
  detail: { fontVariant: ['tabular-nums'], marginTop: spacing[1] },
  tabular: { fontVariant: ['tabular-nums'] },
  sheet: { gap: spacing[3] },
});
