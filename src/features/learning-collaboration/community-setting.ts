import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { getNativeCommerceEnvironmentState, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment.native';
import { collaborationRequest, captureCollaborationOwner } from './client';

type State = { owner: string; enabled?: boolean; error?: string; busy?: boolean; loadedAt?: number };
let state: State = { owner: '' };
const listeners = new Set<() => void>();
const publish = (next: State) => { state = next; listeners.forEach(fn => fn()); };
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const ownerKey = () => { const owner = getNativeCommerceEnvironmentState(); return owner.status === 'active' && owner.accountId ? `${owner.accountId}:${owner.generation}` : ''; };
let pending: { owner: string; promise: Promise<void> } | undefined;
export async function refreshCommunitySetting() {
  const owner = ownerKey();
  if (!owner) { publish({ owner }); return; }
  if (pending?.owner === owner) return pending.promise;
  if (state.busy && state.owner === owner) return;
  const promise = (async () => {
    try {
      const result = await collaborationRequest<{ enabled: boolean }>('/community/setting');
      if (ownerKey() === owner) publish({ owner, enabled: result.enabled, loadedAt: Date.now() });
    } catch {
      if (ownerKey() === owner) publish({ ...(state.owner === owner ? state : { owner }), error: '共学设置暂时无法读取，请重试。' });
    }
  })();
  pending = { owner, promise };
  await promise;
  if (pending?.promise === promise) pending = undefined;
}
export async function setCommunityEnabled(enabled: boolean) {
  const owner = ownerKey(); const assertOwner = captureCollaborationOwner(); assertOwner();
  if (pending?.owner === owner) await pending.promise;
  assertOwner();
  if (state.busy) return;
  const previous = state;
  publish({ ...state, owner, busy: true, error: undefined });
  try {
    const result = await collaborationRequest<{ enabled: boolean }>('/community/setting', { method: 'POST', body: { enabled } });
    assertOwner(); publish({ owner, enabled: result.enabled, loadedAt: Date.now() });
  } catch (error) {
    if (ownerKey() === owner) publish({ ...previous, busy: false, error: '共学设置未保存，请联网后重试。' });
    throw error;
  }
}
export function useCommunitySetting() {
  const owner = useSyncExternalStore(subscribeNativeCommerceEnvironment, getNativeCommerceEnvironmentState, getNativeCommerceEnvironmentState);
  const current = useSyncExternalStore(subscribe, () => state, () => state);
  const key = owner.status === 'active' && owner.accountId ? `${owner.accountId}:${owner.generation}` : '';
  useEffect(() => { if (state.owner !== key || !state.loadedAt || Date.now() - state.loadedAt > 30000) void refreshCommunitySetting(); }, [key]);
  useEffect(() => { const subscription = AppState.addEventListener('change', status => { if (status === 'active') void refreshCommunitySetting(); }); return () => subscription.remove(); }, []);
  return { ...(current.owner === key ? current : { owner: key }), authenticated: !!key, refresh: refreshCommunitySetting };
}
