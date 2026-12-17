import type { Href } from 'expo-router';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { type ComponentProps, useMemo } from 'react';
import { selectHotspotSource } from '@icao/contracts/app-content';
import { buildHotspotStudyPackage } from './build-hotspot-study-package.native';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { InlineLoadingState } from '@/components/states/EmptyState';
import { CenteredState } from '@/components/states/CenteredState';
import { NativeScreenBoundary } from '@/components/states/NativeScreenBoundary.native';
import { Screen } from '@/components/ui';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { QuestionBankStudyScreen } from '@/features/question-bank/components/QuestionBankStudyScreen';
import { spacing } from '@/theme';
import { HotspotAccessNotice } from './HotspotAccessView.native';
import { useHotspotAccess } from './use-hotspot-access.native';

function HotspotStudyLoginNotice({
  briefId,
  center,
  ...props
}: Omit<ComponentProps<typeof HotspotAccessNotice>, 'onLogin'> & { briefId: string; center?: string }) {
  const login = useLoginEntry();
  const target = `/content/hotspot/${encodeURIComponent(briefId)}/study${center && center !== 'all' ? `?center=${encodeURIComponent(center)}` : ''}`;
  return <HotspotAccessNotice {...props} onLogin={() => login(target)} />;
}

export function HotspotStudyScreen({ briefId }: { briefId: string }) {
  return <NativeScreenBoundary title="OPI 热点" fallbackHref="/content/hotspot" resetKey={briefId}><HotspotStudyContent briefId={briefId} /></NativeScreenBoundary>;
}

function HotspotStudyContent({ briefId }: { briefId: string }) {
  const router = useRouter();
  const {center}=useLocalSearchParams<{center?:string}>();
  const { retry, state } = useHotspotAccess(briefId, { freezeReadyForStudy: true });
  const studyPackage=useMemo(()=>{
    if(state.status!=='ready')return undefined;
    if(!center||center==='all')return state.session;
    const brief=selectHotspotSource(state.brief,center);
    const dataset=state.session.items[0]?.dataset;
    return dataset&&brief.topics.length?buildHotspotStudyPackage(brief,dataset):undefined;
  },[state,center]);
  const goBack = () => { if (router.canGoBack()) router.back(); else router.replace('/content/hotspot'); };
  if (state.status === 'loading') {
    return <Screen contentStyle={styles.screen} header={<TopBar title="OPI 热点" onBack={goBack} />}>
      <InlineLoadingState label="正在读取热点题目…" />
    </Screen>;
  }

  if (state.status !== 'ready') {
    const noticeProps = {
      onReturn: goBack,
      onMembership: () => router.push({ pathname: '/account/[slug]', params: { slug: 'membership', from: 'learning' } }),
      onRetry: retry,
      result: state,
    };
    return (
      <Screen contentStyle={styles.screen}>
        <View style={{ flex: 1 }}>
          {state.status === 'login-required'
            ? <HotspotStudyLoginNotice briefId={briefId} center={center} {...noticeProps} />
            : <HotspotAccessNotice {...noticeProps} />}
        </View>
      </Screen>
    );
  }

  const returnHref: Href = {
    pathname: '/content/hotspot/[briefId]',
    params: { briefId: state.brief.id, ...(center?{center}:{}) },
  };
  if (!studyPackage) return <Screen contentStyle={styles.screen}><CenteredState kind="scope" actionLabel="重新选择考点" onAction={() => router.replace(returnHref)} onReturn={goBack} /></Screen>;
  return (
    <QuestionBankStudyScreen
      returnHref={returnHref}
      returnLabel="返回热点详情"
      sourceRoute={`/content/hotspot/${state.brief.id}/study`}
      studyPackage={studyPackage!}
    />
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 0 },
  body: { gap: spacing[4], paddingBottom: spacing[10], paddingHorizontal: spacing[4] },
});
