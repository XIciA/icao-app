import { useAuth } from '@/features/auth/AuthProvider';
import { secureSessionStorage } from '@/features/auth/secure-session-storage';
import { getNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { AppText, BottomSheet, Button } from '@/components/ui';
import { Crown } from '@/components/ui/icons';
import { useCommerceRuntime } from '@/features/native-commercial-testflight/CommerceRuntimeProvider';
import type { CommerceEntitlementSummary } from '@icao/contracts';
import { colors, radii, spacing } from '@/theme';

function resolveServerTimeMs(serverTime?: string) {
  const parsed = serverTime ? Date.parse(serverTime) : NaN;
  return Number.isFinite(parsed) ? parsed : Date.now();
}

export function membershipPresentation(entitlement?: CommerceEntitlementSummary) {
  if (!entitlement) return { active: false, label: '待验证', expires: '—' };
  const { expiresAt } = entitlement.membership;
  const referenceMs = resolveServerTimeMs(entitlement.serverTime);
  const expiryMs = expiresAt ? Date.parse(expiresAt) : NaN;
  const hasValidExpiry = Boolean(expiresAt && Number.isFinite(expiryMs));
  const active = entitlement.membership.active && (!expiresAt || (hasValidExpiry && expiryMs > referenceMs));
  const expires = hasValidExpiry
    ? new Date(expiryMs).toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '—';
  // Access stays owned by commerce; this only formats the service snapshot.
  const days = hasValidExpiry ? Math.max(0, Math.ceil((expiryMs - referenceMs) / 86_400_000)) : 0;
  return { active, expires, label: active ? `剩余 ${days} 天` : expiresAt ? '会员已过期' : '未开通会员' };
}

const VIP_GOLD = '#9F6308';

export function VipBadge({ active }: { active: boolean }) {
  const color = active ? VIP_GOLD : colors.mutedForeground;
  return (
    <View style={[styles.badge, active ? styles.badgeActive : styles.badgeInactive]}>
      <Crown size={13} color={color} />
      <AppText color={color} style={styles.badgeLabel} variant="micro">VIP</AppText>
    </View>
  );
}

export function MembershipStatus({
  pill = false,
  inline = false,
  align = 'start',
}: {
  pill?: boolean;
  inline?: boolean;
  align?: 'start' | 'end';
}) {
  const commerce = useCommerceRuntime();
  const router = useAppRouter();
  const [open, setOpen] = useState(false);
  const auth = useAuth();
  const owner = auth.accountReady ? auth.account?.accountId : undefined;
  const environment = getNativeCommerceEnvironment();
  const entitlementKey = JSON.stringify(commerce.entitlement);
  const cacheKey = `icao.membership.presentation.v1.${owner}.${environment}`;
  const [cached, setCached] = useState<{ key: string; snapshot: CommerceEntitlementSummary; receivedAt: number }>();
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    if (!owner) return;
    if (entitlementKey) {
      const snapshot = JSON.parse(entitlementKey) as CommerceEntitlementSummary;
      const receivedAt = Date.now();
      void secureSessionStorage.setItem(cacheKey, JSON.stringify({ snapshot, receivedAt })).catch(() => undefined);
      setCached({ key: cacheKey, snapshot, receivedAt });
    } else {
      void secureSessionStorage.getItem(cacheKey).then((raw) => {
        if (!raw || !active) return;
        const value = JSON.parse(raw) as { snapshot: CommerceEntitlementSummary; receivedAt: number };
        const elapsed = Date.now() - value.receivedAt;
        if (elapsed < 0 || elapsed > 72 * 60 * 60 * 1000) return;
        const time = resolveServerTimeMs(value.snapshot.serverTime) + elapsed;
        if (value.snapshot.membership.active && Date.parse(value.snapshot.membership.expiresAt ?? '') <= time) return;
        setCached({ key: cacheKey, snapshot: value.snapshot, receivedAt: value.receivedAt });
      }).catch(() => undefined);
    }
    return () => { active = false; };
  }, [cacheKey, owner, entitlementKey]);

  // Live runtime entitlement always wins; cached presentation snapshot is only a fallback while offline/restoring.
  const elapsed = cached ? Math.max(0, now - cached.receivedAt) : 0;
  const display = commerce.entitlement
    ? commerce.entitlement
    : cached?.key === cacheKey && elapsed <= 72 * 60 * 60 * 1000
      ? {
          ...cached.snapshot,
          serverTime: new Date(resolveServerTimeMs(cached.snapshot.serverTime) + elapsed).toISOString(),
        }
      : undefined;
  const membership = membershipPresentation(display);
  const statusLabel = commerce.phase === 'error' && !display ? '会员状态暂时无法读取' : membership.label;

  useEffect(() => { setOpen(false); }, [commerce.entitlementChange?.accountId]);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`查看会员状态，${statusLabel}`}
        onPress={(event) => { event.stopPropagation(); setOpen(true); }}
        style={({ pressed }) => [
          styles.trigger,
          align === 'end' && styles.alignEnd,
          pill && styles.pill,
          pill && !membership.active && styles.inactivePill,
          inline && styles.inline,
          pressed && styles.pressed,
        ]}
      >
        {inline ? null : pill ? (
          <Crown size={15} color={membership.active ? VIP_GOLD : colors.mutedForeground} />
        ) : (
          <VipBadge active={membership.active} />
        )}
        <AppText
          color={pill && membership.active ? VIP_GOLD : colors.mutedForeground}
          numberOfLines={1}
          style={[styles.status, inline && styles.inlineLabel]}
          variant="caption"
        >
          {pill ? 'VIP · ' : ''}{statusLabel}
        </AppText>
      </Pressable>

      <BottomSheet accessibilityLabel="会员状态" onClose={() => setOpen(false)} visible={open}>
        <View style={styles.sheet}>
          <AppText variant="sectionTitle">会员状态</AppText>
          <View style={styles.sheetCard}>
            <View style={styles.sheetHeader}>
              <VipBadge active={membership.active} />
              <AppText style={styles.sheetStatus} variant="cardTitle">{statusLabel}</AppText>
            </View>
            <View style={styles.sheetDivider} />
            <View style={styles.kvRow}>
              <AppText color={colors.mutedForeground} variant="caption">到期时间</AppText>
              <AppText style={styles.kvValue} variant="caption">{membership.expires}</AppText>
            </View>
          </View>
          <AppText color={colors.mutedForeground} variant="caption">
            会员权益相同，购买天数决定有效时长。
          </AppText>
          <Button size="lg" onPress={() => { setOpen(false); router.push('/account/membership'); }}>
            查看会员与购买
          </Button>
          <Button variant="secondary" onPress={() => setOpen(false)}>关闭</Button>
        </View>
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    borderRadius: radii.full,
    borderWidth: 1,
    flexDirection: 'row',
    flexShrink: 0,
    gap: 4,
    height: 26,
    justifyContent: 'center',
    paddingHorizontal: 9,
  },
  badgeActive: {
    backgroundColor: 'rgba(183, 118, 16, 0.12)',
    borderColor: 'rgba(183, 118, 16, 0.24)',
  },
  badgeInactive: {
    backgroundColor: 'rgba(118, 118, 128, 0.10)',
    borderColor: 'rgba(60, 60, 67, 0.12)',
  },
  badgeLabel: { fontWeight: '600' },
  trigger: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: spacing[2],
    maxWidth: '100%',
    minHeight: 44,
    minWidth: 0,
  },
  alignEnd: { alignSelf: 'flex-end' },
  pill: {
    backgroundColor: 'rgba(183, 118, 16, 0.10)',
    borderColor: 'rgba(183, 118, 16, 0.22)',
    borderRadius: radii.full,
    borderWidth: 1,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
  },
  inactivePill: { backgroundColor: colors.muted, borderColor: colors.border },
  inline: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    minHeight: 22,
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
  inlineLabel: { fontSize: 13, fontVariant: ['tabular-nums'], fontWeight: '500', lineHeight: 17 },
  status: { flexShrink: 1, fontVariant: ['tabular-nums'] },
  pressed: { opacity: 0.72 },
  sheet: { gap: spacing[3] },
  sheetCard: {
    backgroundColor: '#F5F5F7',
    borderRadius: 18,
    gap: 12,
    padding: 16,
  },
  sheetHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'space-between',
  },
  sheetStatus: { fontVariant: ['tabular-nums'] },
  sheetDivider: {
    backgroundColor: 'rgba(60, 60, 67, 0.12)',
    height: StyleSheet.hairlineWidth,
  },
  kvRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
  },
  kvValue: {
    color: colors.foreground,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
  },
});
