import { GuestLearningBoundary } from '@/features/auth/GuestLearningBoundary.native';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { contentFailure } from '@/features/question-bank/lib/content-failure';
import { useLocalSearchParams } from 'expo-router';
import { CenteredState } from '@/components/states/CenteredState';
import { GlobalLoadingScreen } from '@/components/states/GlobalLoadingScreen';
import { Screen } from '@/components/ui';
import { QuestionBankCatalog } from '@/features/question-bank/components/QuestionBankCatalog.native';
import { useQuestionBank } from '@/features/question-bank/hooks/useQuestionBank.native';
import type { QuestionBankId } from '@/features/question-bank/types';

export default function QuestionBankCatalogRoute() { return <GuestLearningBoundary><QuestionBankCatalogRouteBody /></GuestLearningBoundary>; }

function QuestionBankCatalogRouteBody() {
  const { bankId } = useLocalSearchParams<{ bankId: QuestionBankId }>();
  const state = useQuestionBank(bankId);
  const login = useLoginEntry();

  if (state.status === 'loading') return <GlobalLoadingScreen />;
  if (state.status === 'error') {
    const failure = contentFailure(state.error);
    return (
      <Screen>
        <CenteredState
          actionLabel={failure?.action === 'login' ? '重新登录' : failure?.action === 'membership' ? '查看会员' : '重试'}
          onAction={failure?.action === 'login' ? () => login(`/question-bank/${bankId}`, '重新登录后继续') : failure?.action === 'membership' ? () => login('/account/membership') : failure?.action === 'none' ? undefined : state.retry}
          kind={failure?.kind ?? 'failure'}
        />
      </Screen>
    );
  }
  return <QuestionBankCatalog dataset={state.data} warning={state.warning} onRetry={state.retry} />;
}
