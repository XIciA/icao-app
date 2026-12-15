import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { GuestLearningBoundary } from '@/features/auth/GuestLearningBoundary.native';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { contentFailure } from '@/features/question-bank/lib/content-failure';
import { requestErrorActionLabel } from '@/platform/request-error';
import { useLocalSearchParams } from 'expo-router';
import { CenteredState } from '@/components/states/CenteredState';
import { GlobalLoadingScreen } from '@/components/states/GlobalLoadingScreen';
import { Screen } from '@/components/ui';
import { QuestionBankCatalog } from '@/features/question-bank/components/QuestionBankCatalog.native';
import { useQuestionBank } from '@/features/question-bank/hooks/useQuestionBank.native';
import type { QuestionBankId } from '@/features/question-bank/types';

export default function QuestionBankCatalogRoute() { return <GuestLearningBoundary><QuestionBankCatalogRouteBody /></GuestLearningBoundary>; }

function QuestionBankCatalogRouteBody() {
  const { bankId, categoryId, scene } = useLocalSearchParams<{ bankId: QuestionBankId; categoryId?: string; scene?: string }>();
  const state = useQuestionBank(bankId);
  const router = useRouter();
  const login = useLoginEntry();

  if (state.status === 'loading') return <GlobalLoadingScreen />;
  if (state.status === 'error') {
    const failure = contentFailure(state.error);
    const action = failure?.action ?? 'retry';
    return (
      <Screen>
        <CenteredState
          actionLabel={requestErrorActionLabel(action)}
          onAction={
            action === 'login'
              ? () => login(`/question-bank/${bankId}`, '重新登录后继续')
              : action === 'membership'
                ? () => login('/account/membership')
                : action === 'download'
                  ? () => router.push({ pathname: '/account/[slug]', params: { slug: 'downloads', bank: bankId } })
                  : action === 'none'
                    ? undefined
                    : state.retry
          }
          kind={failure?.kind ?? 'failure'}
        />
      </Screen>
    );
  }
  return <QuestionBankCatalog key={JSON.stringify([bankId, categoryId, scene])} initialCategoryId={categoryId} initialScene={scene} dataset={state.data} warning={state.warning} onRetry={state.retry} />;
}
