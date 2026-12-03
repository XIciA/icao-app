import {isTeachingWorkbench} from '@/config/teaching-workbench';
import { useEffect, useSyncExternalStore } from 'react';
import type { TeachingDashboard } from '@icao/contracts/learning-collaboration';
import { apiRequest } from '@/platform/api-client';
import Storage from '@/platform/storage';
import { getNativeCommerceEnvironmentState, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment.native';
import { runLearningSync } from '@/features/sync/learning-sync.native';

export async function collaborationRequest<T>(path: string, init: Omit<RequestInit, 'body'> & { body?: unknown } = {}): Promise<T> {
  const owner = getNativeCommerceEnvironmentState();
  const controller = new AbortController();
  const assertOwner = () => { const now = getNativeCommerceEnvironmentState(); if (!owner.accountId || now.accountId !== owner.accountId || now.generation !== owner.generation || now.status !== 'active') throw new Error('request_aborted'); };
  const abort = () => controller.abort();
  init.signal?.addEventListener('abort', abort, { once: true });
  if (init.signal?.aborted) abort();
  const unsubscribe = subscribeNativeCommerceEnvironment(() => { try { assertOwner(); } catch { abort(); } });
  try {
    assertOwner();
    const multipart = init.body instanceof FormData;
    const result = await apiRequest<T>(`/v1/learning-collaboration${path}`, { ...init, body: init.body === undefined ? undefined : multipart ? init.body as FormData : JSON.stringify(init.body), headers: { ...(multipart || init.body === undefined ? {} : { 'content-type': 'application/json' }), ...init.headers }, signal: controller.signal });
    assertOwner();
    if (controller.signal.aborted) throw new Error('request_aborted');
    return result;
  } finally { unsubscribe(); init.signal?.removeEventListener('abort', abort); }
}

type DashboardState = { owner?: string; generation?: number; dashboard: TeachingDashboard | null; loading: boolean; error?: string };
let snapshot: DashboardState = { dashboard: null, loading: false };
const listeners = new Set<() => void>();
const publish = (next: DashboardState) => { snapshot = next; listeners.forEach(listener => listener()); };
let refreshedAt = 0;
let pending: { key: string; promise: Promise<void> } | undefined;
export const teachingProfileKey = (accountId: string) => `icao.teaching.profile.v1.${accountId}`;
export function currentTeachingProfile() { const owner = getNativeCommerceEnvironmentState(); return owner.status === 'active' && snapshot.owner === owner.accountId && snapshot.generation === owner.generation ? snapshot.dashboard?.profile : undefined; }
export async function refreshTeachingDashboard(): Promise<void> {
  const owner = getNativeCommerceEnvironmentState();
  if (!owner.accountId || owner.status !== 'active') { publish({ dashboard: null, loading: false }); return; }
  const key = `${owner.accountId}:${owner.generation}`;
  if (pending?.key === key) return pending.promise;
  publish({ owner: owner.accountId, generation: owner.generation, dashboard: snapshot.owner === owner.accountId && snapshot.generation === owner.generation ? snapshot.dashboard : null, loading: true });
  const operation = (async () => {
    try {
      const dashboard = await collaborationRequest<TeachingDashboard>('');
      if (getNativeCommerceEnvironmentState().generation !== owner.generation) return;
      await Storage.setItem(teachingProfileKey(owner.accountId!), JSON.stringify(dashboard.profile));
      if (getNativeCommerceEnvironmentState().generation !== owner.generation) return;
      refreshedAt = Date.now();
      publish({ owner: owner.accountId, generation: owner.generation, dashboard, loading: false });
    } catch {
      if (getNativeCommerceEnvironmentState().generation === owner.generation) publish({ ...snapshot, loading: false, error: '暂时无法加载教学信息，请稍后重试。' });
    }
  })();
  pending = { key, promise: operation };
  await operation;
  if (pending?.promise === operation) pending = undefined;
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function useTeachingDashboard() {
  const state = useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
  const owner = useSyncExternalStore(subscribeNativeCommerceEnvironment, getNativeCommerceEnvironmentState, getNativeCommerceEnvironmentState);
  useEffect(() => { if (owner.status === 'active' && (snapshot.owner !== owner.accountId || snapshot.generation !== owner.generation || Date.now() - refreshedAt > 30000)) void refreshTeachingDashboard(); }, [owner.accountId, owner.generation, owner.status]);
  useEffect(()=>{if(!isTeachingWorkbench()||owner.status!=='active')return;const timer=setInterval(()=>void refreshTeachingDashboard(),5000);return()=>clearInterval(timer);},[owner.status]);
  return { dashboard: state.owner === owner.accountId && state.generation === owner.generation && owner.status === 'active' ? state.dashboard : null, loading: state.loading, error: state.error, refresh: refreshTeachingDashboardStrict };
}
export async function syncStudentLearning(teacherId: string) {
  const owner = getNativeCommerceEnvironmentState();
  if (!owner.accountId) throw new Error('请先登录');
  const { flushStudentRecordings } = await import('./recording-archive');
  await flushStudentRecordings(true);
  for (let page = 0; page < 100; page += 1) {
    const result = await runLearningSync(owner.accountId);
    if (getNativeCommerceEnvironmentState().generation !== owner.generation) throw new Error('账号已切换，请重新操作');
    if (result.lastError) throw new Error('学习记录尚未同步完成，请联网后重试');
    if (result.pendingCount === 0) { await collaborationRequest('/sync', { method: 'POST', body: { teacherId } }); await refreshTeachingDashboard(); return; }
  }
  throw new Error('学习记录正在上传，请稍后再次同步');
}

export async function refreshTeachingDashboardStrict() { await refreshTeachingDashboard(); if (snapshot.error || !snapshot.dashboard) throw new Error('教学信息刷新未完成，请重试'); }

export function captureCollaborationOwner() { const owner = getNativeCommerceEnvironmentState(); return () => { const current = getNativeCommerceEnvironmentState(); if (!owner.accountId || owner.accountId !== current.accountId || owner.generation !== current.generation || current.status !== 'active') throw new Error('request_aborted'); }; }
