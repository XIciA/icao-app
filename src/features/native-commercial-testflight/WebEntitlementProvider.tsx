import type { CommerceEntitlementsResponse } from '@icao/contracts';
import { useCallback, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/features/auth/AuthProvider';
import { activateQuestionBankContentAccount } from '@/features/question-bank/data/member-content-cache';
import { apiRequest } from '@/platform/api-client';
import { CommerceRuntimeContext } from './commerce-runtime-context.native';
import { activateNativeCommerceEnvironment, deactivateNativeCommerceEnvironment } from './commerce-environment.native';
import { beginCommerceEntitlementGeneration, clearCommerceEntitlementGeneration, publishCommerceEntitlementChange } from './commerce-entitlement-events';
import { scheduleMembershipExpiry } from './membership-expiry.native';
import type { CommerceEntitlementChange, CommerceRuntimePhase, CommerceRuntimeValue } from './commerce-runtime-types';

type Owner = { id: string; generation: number; ready: boolean };

/** The browser only reads the shared ledger. It never starts a payment. */
export function WebEntitlementProvider({ children }: PropsWithChildren) {
  const auth = useAuth();
  const accountId = auth.accountReady ? auth.account?.accountId : undefined;
  const currentAccount = useRef(accountId); currentAccount.current = accountId;
  const token = useRef(auth.session?.accessToken); token.current = auth.session?.accessToken;
  const ownerRef = useRef<Owner | undefined>(undefined);
  const busy = useRef<Owner | undefined>(undefined);
  const [change, setChange] = useState<CommerceEntitlementChange>();
  const [phase, setPhase] = useState<CommerceRuntimePhase>('unavailable');
  const [errorCause, setErrorCause] = useState<unknown>(undefined);
  const [message, setMessage] = useState<string>();
  const valid = useCallback((owner: Owner) => ownerRef.current === owner && currentAccount.current === owner.id, []);
  const sync = useCallback(async (prepare: boolean) => {
    const owner = ownerRef.current;
    if (!owner || busy.current === owner || !valid(owner)) return;
    if (owner.ready ? !token.current : !prepare) return;
    busy.current = owner;
    setErrorCause(undefined);
    try {
      if (!owner.ready) {
        setPhase('loading');
        setMessage(undefined);
        await Promise.all([activateQuestionBankContentAccount(owner.id), activateNativeCommerceEnvironment(owner.id, 'production')]);
        if (!valid(owner)) return;
        owner.ready = true;
        if (!token.current) return;
      }
      setPhase('reconciling');
      // The shared client refreshes expired sessions; owner validation below
      // rejects any response that outlives the account which requested it.
      const response = await apiRequest<CommerceEntitlementsResponse>('/v1/commerce/entitlements/current');
      if (!valid(owner)) return;
      setChange(publishCommerceEntitlementChange({ accountId: owner.id, generation: owner.generation,
        environment: 'production', snapshot: response.production, reason: 'manual-refresh' }));
      setErrorCause(undefined); setMessage(undefined); setPhase('ready');
    } catch (error) {
      if (valid(owner)) {
        setErrorCause(error); setPhase('error');
        setMessage(owner.ready ? '暂时无法同步会员权益，请检查网络后重新同步。' : '会员状态准备失败，请重新同步权益。');
      }
    } finally { if (busy.current === owner) busy.current = undefined; }
  }, [valid]);
  // Only initial setup and explicit refreshes may retry local preparation.
  const refresh = useCallback(() => sync(true), [sync]);

  useEffect(() => {
    setChange(undefined); setErrorCause(undefined); setMessage(undefined); setPhase(accountId ? 'loading' : 'unavailable');
    if (!accountId) { ownerRef.current = undefined; deactivateNativeCommerceEnvironment(); clearCommerceEntitlementGeneration();
      void activateQuestionBankContentAccount(undefined).catch(() => undefined); return; }
    const initial = beginCommerceEntitlementGeneration(accountId, 'production');
    const owner: Owner = { id: accountId, generation: initial.generation, ready: false };
    ownerRef.current = owner; setChange(initial);
    void refresh();
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') void sync(false); });
    const interval = setInterval(() => { if (typeof document === 'undefined' || document.visibilityState === 'visible') void sync(false); }, 60_000);
    const online = () => { void sync(false); };
    if (typeof window !== 'undefined') window.addEventListener('online', online);
    return () => {
      foreground.remove(); clearInterval(interval);
      if (typeof window !== 'undefined') window.removeEventListener('online', online);
      if (ownerRef.current === owner) { ownerRef.current = undefined; deactivateNativeCommerceEnvironment(owner.id); clearCommerceEntitlementGeneration(); }
    };
  }, [accountId, refresh, sync]);

  useEffect(() => {
    const owner = ownerRef.current;
    if (!owner || change?.accountId !== owner.id || !change.snapshot) return;
    const snapshot = change.snapshot;
    return scheduleMembershipExpiry(snapshot, () => {
      if (!valid(owner)) return;
      setChange(publishCommerceEntitlementChange({ accountId: owner.id, generation: owner.generation,
        environment: 'production', snapshot: { ...snapshot, membership: { ...snapshot.membership, active: false } }, reason: 'membership-expired' }));
      void refresh();
    });
  }, [change, refresh, valid]);
  const current = change?.accountId === accountId ? change : undefined;
  const value = useMemo<CommerceRuntimeValue>(() => ({ supported: false, offerings: [], phase, errorCause, message,
    entitlement: current?.snapshot, entitlementEnvironment: 'production', entitlementChange: current, refresh,
    async purchase() { return { ok: false, message: '请在 APP 中购买，当前账号的权益会同步到网页。' }; },
    async restorePurchases() { return { ok: false, message: '请在购买时使用的 APP 中恢复购买，再返回网页同步。' }; },
  }), [current, errorCause, message, phase, refresh]);
  return <CommerceRuntimeContext.Provider value={value}>{children}</CommerceRuntimeContext.Provider>;
}
