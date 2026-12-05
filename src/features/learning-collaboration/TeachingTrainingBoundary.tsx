import type { PropsWithChildren } from 'react';
import { ActivityIndicator } from 'react-native';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { TopBar } from '@/components/navigation/TopBar';
import { Screen } from '@/components/ui';
import { Route, RefreshCw } from '@/components/ui/icons';
import { useAuth } from '@/features/auth/AuthProvider';
import { colors } from '@/theme';
import { useTeachingDashboard } from './client';
import { TeachingEmptyState } from './TeachingEmptyState';

/** Both training routes share the existing account-scoped teaching authorization. */
export function TeachingTrainingBoundary({ children }: PropsWithChildren) {
  const router = useAppRouter();
  const { account, restoring } = useAuth();
  const { dashboard, loading, error, refresh } = useTeachingDashboard();
  const profile = dashboard?.profile;
  if (account && profile?.status === 'approved' && (profile.role === 'student' || profile.role === 'teacher')) return children;
  return <Screen header={<TopBar title="专项训练" onBack={() => router.dismissTo('/teaching')} />}>
    {restoring || (account && !dashboard && (loading || !error)) ? <ActivityIndicator color={colors.primary} accessibilityLabel="正在确认飞猪身份" />
      : account && !dashboard ? <TeachingEmptyState title="暂时无法确认身份" icon={RefreshCw} actionLabel="重试" onAction={() => void refresh().catch(() => undefined)} />
      : <TeachingEmptyState title="仅向飞猪教师和学员开放" icon={Route} actionLabel="进入飞猪 ICAO" onAction={() => router.replace('/teaching')} />}
  </Screen>;
}
