import type { CommerceRuntimeValue } from '@/features/native-commercial-testflight/commerce-runtime-types';

/** Only a server snapshot can establish non-membership, even if prices are unavailable. */
export function hasConfirmedMembershipStatus(commerce: CommerceRuntimeValue) {
  return !!commerce.entitlement && commerce.phase !== 'loading' && commerce.phase !== 'reconciling'
    && (commerce.phase !== 'error' || commerce.error?.operation === 'catalog');
}
