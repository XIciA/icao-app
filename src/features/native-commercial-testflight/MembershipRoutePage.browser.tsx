import { useRouter, useLocalSearchParams, type Href } from 'expo-router';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useRef } from 'react';
import { safeAppDestination } from '@/features/auth/guest-access';
import { MembershipPresentation } from './MembershipPresentation';
import { AppText, Button } from '@/components/ui';
import { isEdgeOneProductionWeb } from '@/config/web-runtime';
import { useCommerceRuntime } from './CommerceRuntimeProvider';
import { MembershipPage } from './MembershipPage';
import { WebWechatCheckout } from './WebWechatCheckout.browser';

function WebMembership() {
  const commerce = useCommerceRuntime();
  const router = useRouter();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const focused = useIsFocused();
  const resumed = useRef(false);
  const refresh = commerce.refresh;
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  const membership = commerce.entitlement?.membership;
  const loading = commerce.phase === 'loading' || commerce.phase === 'reconciling';
  const expiry = membership?.expiresAt ? new Date(membership.expiresAt) : undefined;
  const active = membership?.active === true && (!expiry || expiry.getTime() > Date.now());
  useEffect(() => {
    if (!focused) { resumed.current = false; return; }
    const target = safeAppDestination(next);
    if (active && !resumed.current && target && !target.startsWith('/account/membership')) {
      resumed.current = true;
      router.replace(target as Href);
    }
  }, [active, focused, next, router]);
  return <MembershipPresentation active={active}>
      {active && expiry && Number.isFinite(expiry.getTime()) ? <AppText variant="caption">有效期至 {expiry.toLocaleString('zh-CN')}</AppText> : null}
      <WebWechatCheckout />
      {commerce.message ? <AppText accessibilityRole="alert" variant="caption">{commerce.message}</AppText> : null}
      <Button disabled={loading} variant="secondary" onPress={() => { void commerce.refresh(); }}>{loading ? '同步中…' : '重新同步权益'}</Button>
  </MembershipPresentation>;
}

export function MembershipRoutePage() {
  return isEdgeOneProductionWeb() ? <WebMembership /> : <MembershipPage />;
}
