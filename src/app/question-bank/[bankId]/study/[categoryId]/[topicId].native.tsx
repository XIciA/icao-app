import { VoiceStudyHomeScreen } from '@/features/voice-study/VoiceStudyHomeScreen';
import { directoryTopicWasReorganized } from '@/features/question-bank/data/directory-storage-identity';
import type { ReactNode } from 'react';
import { contentFailure } from '@/features/question-bank/lib/content-failure';
import { requestErrorActionLabel } from '@/platform/request-error';
import { useCallback, useEffect, useRef } from 'react';
import { peekStudyLogin, peekStudyLoginPackage } from '@/features/question-bank/recording/login-continuation.native';
import { useAuth } from '@/features/auth/AuthProvider';
import { GuestLearningBoundary } from '@/features/auth/GuestLearningBoundary.native';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { STUDY_GUIDE_CARD } from '@/features/usage-guide/tutorial-model';
import { useGuideAvailability } from '@/features/usage-guide/GuideBindings';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { createCardDirectory, directoryHasCompleteBank } from '@/features/question-bank/data/card-directory';
import { contentReleaseOf } from '@/features/question-bank/data/content-version.native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { normalizeStudyScope } from '@icao/contracts';
import { useProfile } from '@/features/account/profile-store.native';
import { CenteredState } from '@/components/states/CenteredState';
import { GlobalLoadingScreen } from '@/components/states/GlobalLoadingScreen';
import { Screen } from '@/components/ui';
import { QuestionBankStudyScreen } from '@/features/question-bank/components/QuestionBankStudyScreen.native';
import { useQuestionBank } from '@/features/question-bank/hooks/useQuestionBank.native';
import { useQuestionBankTopic } from '@/features/question-bank/hooks/useQuestionBankTopic.native';
import type { QuestionBankId } from '@/features/question-bank/types';

export default function NativeQuestionBankStudyRoute() { return <GuestLearningBoundary><NativeQuestionBankStudyRouteBody /></GuestLearningBoundary>; }

function NativeQuestionBankStudyRouteBody() {
  const auth = useAuth();
  const router = useRouter();
  const login = useLoginEntry();
  const openMembership = () => {
    const next = `/question-bank/${bankId}/study/${categoryId}/${topicId}${cardId ? `?cardId=${encodeURIComponent(cardId)}` : ''}${bankId === 'opi' && voice === 'opi' ? `${cardId ? '&' : '?'}voice=opi` : ''}`;
    login(`/account/membership?next=${encodeURIComponent(next)}`, '登录后查看会员题库');
  };
  const scope = normalizeStudyScope(useProfile().studyScope);
  const { bankId, categoryId, topicId, cardId, returnTo, guide, loginResume, voice } = useLocalSearchParams<{
    bankId: QuestionBankId;
    categoryId: string;
    topicId: string;
    cardId?: string;
    loginResume?: string;
    guide?: string;
    returnTo?: 'annotations' | 'radio' | 'training';
    voice?: string;
  }>();
  const packageContinuation = useRef(peekStudyLoginPackage(loginResume, auth.account?.accountId)).current;
  const resuming = useRef(Boolean(packageContinuation || peekStudyLogin(loginResume, `${bankId}/${topicId}`, auth.account?.accountId))).current;
  const manualTeaching = guide === 'study' && bankId === 'sentences900' && cardId === STUDY_GUIDE_CARD;
  const bankState = useQuestionBank(bankId, true);
  const rawCatalog = bankState.status === 'ready' ? (bankState.catalog ?? bankState.data) : undefined;
  const location = rawCatalog && cardId ? createCardDirectory([rawCatalog]).get({ bankId, cardId }) : undefined;
  const effectiveCategoryId = location?.categoryId ?? categoryId;
  const effectiveTopicId = location?.topicId ?? topicId;
  const reorganizedTopicOnly = Boolean(!cardId && rawCatalog && directoryTopicWasReorganized(bankId, topicId)
    && !rawCatalog.categories.some(category => category.topics.some(topic => topic.id === topicId)));
  const redirectedTopic = useRef('');
  useEffect(() => {
    const key = `${bankId}/${topicId}`;
    if (!reorganizedTopicOnly || redirectedTopic.current === key) return;
    redirectedTopic.current = key;
    router.replace({ pathname: '/question-bank/[bankId]', params: { bankId } });
  }, [bankId, topicId, reorganizedTopicOnly, router]);
  const topicState = useQuestionBankTopic(bankId, effectiveCategoryId, effectiveTopicId, contentReleaseOf(rawCatalog), bankState.status !== 'loading' && !reorganizedTopicOnly, resuming ? 'all' : undefined);
  const topic = topicState.status === 'ready' ? topicState.topic : undefined;
  const targetCardMissing = Boolean(cardId && topic && !topic.cards.some((card) => card.id === cardId));
  const refreshOnReturn = useRef(() => {});
  refreshOnReturn.current = () => {
    if (bankState.status === 'error') bankState.retry();
    // Retrying unmounts the active lesson and clears session-owned recordings.
    // Refresh incomplete downloads only when they prevented entry.
    if (topicState.status === 'error' || (topic?.offlineContent && (!topic.cards.length || targetCardMissing))) topicState.retry();
  };
  const returned = useRef(false);
  useFocusEffect(useCallback(() => {
    if (returned.current) refreshOnReturn.current();
    return () => { returned.current = true; };
  }, []));
  useGuideAvailability('study', topicState.status === 'membership-required' ? '这部分题目需要会员，可查看会员方案或返回选择免费内容。'
    : bankState.status === 'error' || topicState.status === 'error' ? '题目暂时无法加载，请在页面重试或返回选择其他内容。'
      : topicState.status === 'ready' && !topicState.topic.cards.length ? '当前没有可学习的题目，请返回选择其他内容或跳过教学。' : undefined);
  const returnFromRadio = returnTo === 'radio';
  const returnLabel = returnFromRadio ? '返回随身听'
    : returnTo === 'annotations' ? '返回我的标注'
      : router.canGoBack() ? '返回上一页'
        : bankState.status === 'ready' ? '返回题库' : '返回首页';
  const returnToSource = () => {
    if (returnTo === 'training') { router.dismissTo('/emergency-phrases'); return; }
    if (router.canGoBack()) router.back();
    else if (returnFromRadio) router.replace('/content/radio');
    else if (returnTo === 'annotations') router.replace('/annotations');
    else if (bankState.status === 'ready') router.replace({ pathname: '/question-bank/[bankId]', params: { bankId: bankState.data.id } });
    else router.replace('/(tabs)');
  };
  const stateScreen = (children: ReactNode) => (
    <Screen>
      {children}
    </Screen>
  );

  if (packageContinuation?.studyPackage) return <QuestionBankStudyScreen studyPackage={packageContinuation.studyPackage}
    loginResume={loginResume} returnTo={returnTo === 'training' ? undefined : returnTo} returnHref={returnTo === 'training' ? '/emergency-phrases' : undefined} returnLabel={returnTo === 'training' ? '返回词组练习' : undefined} sourceRoute={packageContinuation.returnPath}
    onReturn={() => router.replace((packageContinuation.returnPath ?? '/(tabs)') as import('expo-router').Href)} />;
  if (reorganizedTopicOnly || bankState.status === 'loading' || topicState.status === 'loading') return stateScreen(<GlobalLoadingScreen />);
  const category = bankState.status === 'ready'
    ? ((manualTeaching || resuming) ? rawCatalog : bankState.data)?.categories.find((item) => item.id === effectiveCategoryId)
    : undefined;
  const catalogTopic = category?.topics.find((item) => item.id === effectiveTopicId);
  const removedCard = bankState.status === 'ready' && bankState.source === 'remote' && rawCatalog
    && directoryHasCompleteBank(rawCatalog) && cardId && !location;
  if (removedCard) {
    return stateScreen(<CenteredState onReturn={returnToSource} actionLabel={returnLabel}
      onAction={returnToSource} kind="unavailable" />);
  }
  // Directory IDs are public even for protected questions. Scope exclusion is
  // therefore knowable before a member-only topic request returns its text.
  const outsideCatalogScope = cardId && catalogTopic?.scopeCardIds
    && !catalogTopic.scopeCardIds[scope].includes(cardId);
  const rawTopicExists = rawCatalog?.categories.some(category => category.topics.some(topic => topic.id === effectiveTopicId));
  const outsideSelection = !resuming && !manualTeaching && bankState.status === 'ready' && topicState.status !== 'error' && (rawTopicExists && !catalogTopic || outsideCatalogScope
    || (topicState.status === 'ready' && ((cardId && topicState.scopeExcludedCardIds?.includes(cardId))
      || topicState.topic.declaredCardCount === 0)));
  if (outsideSelection) {
    return stateScreen(<CenteredState onReturn={returnToSource} actionLabel="返回题库首页"
      onAction={() => router.dismissTo('/(tabs)')} kind="scope" />);
  }
  if (topicState.status === 'membership-required') {
    return stateScreen(
      <CenteredState onReturn={returnToSource}
        actionLabel="查看会员"
        onAction={openMembership}
        kind="membership"
      />
    );
  }
  const lockedTarget = targetCardMissing && bankState.status === 'ready' && bankState.source === 'remote' && bankState.data.access?.membershipActive === false;

  if (lockedTarget) {
    return stateScreen(
      <CenteredState onReturn={returnToSource}
        actionLabel="查看会员"
        onAction={openMembership}
        kind="membership"
      />
    );
  }
  const warningError = bankState.status === 'ready' && (!category || !topic || targetCardMissing)
    ? bankState.warningError
    : undefined;
  const offlineTargetError = targetCardMissing && topic?.offlineContent
    ? { code: topic.offlineContent === 'outdated' ? 'offline_content_outdated' : 'offline_content_incomplete' }
    : undefined;
  const failure = contentFailure(topicState.error ?? bankState.error ?? warningError ?? offlineTargetError);
  if (failure) {
    return stateScreen(
      <CenteredState
        onReturn={returnToSource}
        kind={failure.kind}
        actionLabel={requestErrorActionLabel(failure.action)}
        onAction={
          failure.action === 'none'
            ? undefined
            : failure.action === 'login'
              ? () => login(`/question-bank/${bankId}/study/${categoryId}/${topicId}${cardId ? `?cardId=${encodeURIComponent(cardId)}` : ''}${bankId === 'opi' && voice === 'opi' ? `${cardId ? '&' : '?'}voice=opi` : ''}`, '重新登录后继续学习')
              : failure.action === 'membership'
                ? openMembership
                : failure.action === 'retry'
                  ? () => { bankState.retry(); topicState.retry(); }
                  : () => router.push({ pathname: '/account/[slug]', params: { slug: 'downloads', bank: bankId } })
        }
      />,
    );
  }
  if (bankState.status === 'error' || topicState.status === 'error' || !category || !topic || targetCardMissing) {
    return stateScreen(
      <CenteredState onReturn={returnToSource}
        actionLabel={returnFromRadio ? returnLabel : '重新加载'}
        onAction={returnFromRadio ? returnToSource : () => { bankState.retry(); topicState.retry(); }}
        kind="failure"
      />
    );
  }
  if (topic.cards.length === 0) {
    return stateScreen(
      <CenteredState onReturn={returnToSource}
        actionLabel={returnLabel}
        onAction={returnToSource}
        kind="empty"
      />
    );
  }
  if (bankId === 'opi' && voice === 'opi') return <VoiceStudyHomeScreen initialCategoryId={category.id} initialTopicId={topic.id} />;
  return <QuestionBankStudyScreen category={category} dataset={(manualTeaching || resuming) ? rawCatalog! : bankState.data} initialCardId={cardId} loginResume={loginResume} returnTo={returnTo === 'training' ? undefined : returnTo} returnHref={returnTo === 'training' ? '/emergency-phrases' : undefined} returnLabel={returnTo === 'training' ? '返回词组练习' : undefined} topic={topic} />;
}
