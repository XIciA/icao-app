import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { usePathname } from 'expo-router';
import { subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment.native';
import { recoverPendingAiOperations } from './ai-operation-recovery.native';

/** Mounted only inside the signed-in Native app. No extra surface or polling loop. */
export function NativeAiRecovery() {
  const pathname = usePathname();
  const hasScanned = useRef(false);
  useEffect(() => {
    void recoverPendingAiOperations(hasScanned.current && Platform.OS !== 'web').catch(() => undefined);
    hasScanned.current = true;
  }, [pathname]);
  useEffect(() => {
    const recover = () => { void recoverPendingAiOperations().catch(() => undefined); };
    const unsubscribe = subscribeNativeCommerceEnvironment(recover);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') recover(); });
    return () => { unsubscribe(); subscription.remove(); };
  }, []);
  return null;
}
