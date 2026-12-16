import { hasConfirmedMembershipStatus } from './membership-status';
import type { Href } from 'expo-router';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { useLoginEntry } from './use-login-entry';
import { useAuth } from './AuthProvider';
import { useCommerceRuntime } from '@/features/native-commercial-testflight/CommerceRuntimeProvider';

/** Deliberate member actions share the protected destination's entitlement gate. */
export function useMemberAction() {
  const auth = useAuth();
  const login = useLoginEntry();
  const commerce = useCommerceRuntime();
  const router = useAppRouter();
  return (destination: string) => {
    const membership = commerce.entitlement?.membership;
    const active = auth.canAccessApp && membership?.active === true
      && (!membership.expiresAt || Date.parse(membership.expiresAt) > Date.now());
    const confirmed = hasConfirmedMembershipStatus(commerce);
    if (!auth.canAccessApp) { login(destination); return; }
    if (confirmed && !active) {
      router.push(`/account/membership?next=${encodeURIComponent(destination)}` as Href);
    } else {
      // Unknown status is handled by MemberFeatureGate with retry, never guessed.
      router.push(destination as Href);
    }
  };
}
