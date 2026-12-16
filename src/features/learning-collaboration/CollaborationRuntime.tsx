import { subscribeTrainingUpdates } from '@/features/content/training/progress';
import { flushPendingTraining } from './training-sync';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { getNativeCommerceEnvironmentState, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment.native';
import { useTeachingDashboard } from './client';
import { flushStudentRecordings } from './recording-archive';
export function CollaborationRuntime() {
  const { refresh } = useTeachingDashboard();
  const owner = useSyncExternalStore(subscribeNativeCommerceEnvironment, getNativeCommerceEnvironmentState, getNativeCommerceEnvironmentState);
  useEffect(() => {
    if (!owner.accountId || owner.status !== 'active') return;
    const accountId=owner.accountId;
    const onChange=(id:string)=>{ if(id===accountId) void flushPendingTraining(id).catch(()=>undefined); };
    const unsubscribe=subscribeTrainingUpdates(onChange);
    const flush = () => { void flushStudentRecordings().catch(() => undefined); onChange(accountId); };
    flush();
    const timer = setInterval(() => { if (AppState.currentState === 'active') flush(); }, 60000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') { flush(); void refresh().catch(() => undefined); } });
    return () => { clearInterval(timer); subscription.remove(); unsubscribe(); };
  }, [owner.accountId, owner.generation, owner.status, refresh]);
  return null;
}
