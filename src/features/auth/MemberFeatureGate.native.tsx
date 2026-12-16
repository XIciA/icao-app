import { useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { useLocalSearchParams, usePathname, type Href } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { Screen } from '@/components/ui';
import { colors } from '@/theme';
import { GlobalLoadingScreen } from '@/components/states/GlobalLoadingScreen';
import { CenteredState } from '@/components/states/CenteredState';
import { classifyRequestError, requestErrorActionLabel } from '@/platform/request-error';
import { hasConfirmedMembershipStatus } from './membership-status';
import { useLoginEntry } from './use-login-entry';
import { useAuth } from './AuthProvider';
import { destinationWithQuery } from './guest-access';
import { useCommerceRuntime } from '@/features/native-commercial-testflight/CommerceRuntimeProvider';

/** Protect the destination too: deep links and alternate entries use the same gate. */
export function MemberFeatureGate({ children }: PropsWithChildren) {
  const auth = useAuth();
  const login = useLoginEntry();
  const commerce = useCommerceRuntime();
  const router = useAppRouter();
  const pathname = usePathname();
  const focused = useIsFocused();
  const redirected = useRef(false);
  const params = useLocalSearchParams();
  const [clock, setClock] = useState(Date.now());
  const confirmed = hasConfirmedMembershipStatus(commerce);
  const membership = commerce.entitlement?.membership;
  const active = membership?.active === true && (!membership.expiresAt || Date.parse(membership.expiresAt) > Math.max(clock, Date.now()));
  const destination = destinationWithQuery(pathname, params);
  useEffect(() => {
    if (!membership?.expiresAt) return;
    const remaining = Date.parse(membership.expiresAt) - Date.now();
    if (!Number.isFinite(remaining) || remaining <= 0) return;
    const timer = setTimeout(() => setClock(Date.now()), Math.min(2147483647, remaining + 25));
    return () => clearTimeout(timer);
  }, [membership?.expiresAt, clock]);
  useEffect(() => {
    if (!focused) { redirected.current = false; return; }
    if (redirected.current) return;
    if (!auth.canAccessApp) { redirected.current = true; login(destination, undefined, { replace: true, returnTo: '/(tabs)/discover' }); return; }
    // Missing or failed entitlement reads are not evidence of a non-member.
    if (confirmed && !active) {
      redirected.current = true;
      router.replace(`/account/membership?next=${encodeURIComponent(destination)}` as Href);
    }
  }, [auth.canAccessApp, active, confirmed, destination, focused]); // eslint-disable-line react-hooks/exhaustive-deps
  if (auth.canAccessApp && active) return children;
  if (confirmed || commerce.phase !== 'error') return <GlobalLoadingScreen />;
  const classified = classifyRequestError(commerce.errorCause);
  const actionLabel = requestErrorActionLabel(classified.action);
  return (
    <Screen canvas={colors.grouped}>
      <CenteredState
        surface="grouped"
        kind={classified.kind}
        actionLabel={actionLabel}
        onAction={
          classified.action === 'login'
            ? () => login(destination, undefined, { replace: true, returnTo: '/(tabs)/discover' })
            : classified.action === 'membership'
              ? () => router.replace(`/account/membership?next=${encodeURIComponent(destination)}` as Href)
              : classified.action === 'none'
                ? undefined
                : () => { void commerce.refresh(); }
        }
      />
    </Screen>
  );
}
