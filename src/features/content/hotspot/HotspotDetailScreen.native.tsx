import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { type ComponentProps, useState } from 'react';
import { normalizeHotspotCenter, hotspotCenters, hotspotSources, selectHotspotSource, hotspotReportedPrompts, hotspotQuestionOrigins } from '@icao/contracts/app-content';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { InlineLoadingState } from '@/components/states/EmptyState';
import { NativeScreenBoundary } from '@/components/states/NativeScreenBoundary.native';
import { AppText, Button, Card, Screen, Tag } from '@/components/ui';
import { colors, fonts, radii, spacing } from '@/theme';
import { HotspotAccessNotice, HotspotBriefCard } from './HotspotAccessView.native';
import { useHotspotOverview } from './use-hotspot-overview.native';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { useMemberAction } from '@/features/auth/use-member-action';

function HotspotDetailLoginNotice({
  briefId,
  selection,
  ...props
}: Omit<ComponentProps<typeof HotspotAccessNotice>, 'onLogin'> & { briefId: string; selection: string }) {
  const login = useLoginEntry();
  const target = `/content/hotspot/${encodeURIComponent(briefId)}${selection !== 'all' ? `?center=${encodeURIComponent(selection)}` : ''}`;
  return <HotspotAccessNotice {...props} onLogin={() => login(target)} />;
}

export function HotspotDetailScreen({ briefId }: { briefId: string }) {
  return <NativeScreenBoundary title="OPI 热点" fallbackHref="/content/hotspot" resetKey={briefId}><HotspotDetailContent briefId={briefId} /></NativeScreenBoundary>;
}

function HotspotDetailContent({ briefId }: { briefId: string }) {
  const router = useRouter();
  const openMember = useMemberAction();
  const params=useLocalSearchParams<{center?:string}>();
  const [selection,setSelection]=useState(!params.center || params.center === 'all' || params.center === 'general' ? 'all' : normalizeHotspotCenter(params.center));
  const { retry, state } = useHotspotOverview(briefId);

  const goBack = () => { if (router.canGoBack()) router.back(); else router.replace('/content/hotspot'); };
  if (state.status === 'loading') {
    return <Screen contentStyle={styles.screen} header={<TopBar title="热点详情" onBack={goBack} />}>
      <InlineLoadingState label="正在读取热点详情…" />
    </Screen>;
  }

  if (state.status !== 'ready') {
    const noticeProps = {
      onReturn: goBack,
      onRetry: retry,
      result: state,
      onMembership: () => router.push({ pathname: '/account/[slug]', params: { slug: 'membership', from: 'learning' } }),
    };
    return (
      <Screen>
        {state.status === 'login-required'
          ? <HotspotDetailLoginNotice briefId={briefId} selection={selection} {...noticeProps} />
          : <HotspotAccessNotice {...noticeProps} />}
      </Screen>
    );
  }
  const selectedBrief=state.brief?selectHotspotSource(state.brief,selection):undefined;
  const selectedIds=new Set(selectedBrief?.topics.flatMap(t=>t.cardIds));
  const topics=state.status==='ready'?state.topics.map(t=>({...t,cards:t.cards.filter(c=>selectedIds.has(c.id))})).filter(t=>t.cards.length):[];
  const totalQuestions = selectedBrief?.topics.reduce((sum, topic) => sum + topic.cardIds.length, 0) ?? 0;
  return (
    <Screen contentStyle={styles.screen} scroll header={<TopBar onBack={goBack} title="热点详情" />}>
      <View style={styles.body}>
        <HotspotBriefCard brief={state.brief} />
          <>
            <View style={styles.filters}>
              <Button size="sm" variant={selection==='all'?'primary':'outline'} onPress={()=>setSelection('all')}>全部考点</Button>
              {hotspotCenters(state.brief).filter(center=>hotspotSources(state.brief).some(s=>s.kind==='feedback'&&hotspotCenters(s).includes(center))).map(center=><Button key={center} size="sm" variant={selection===center?'primary':'outline'} onPress={()=>setSelection(center)}>{center}</Button>)}
            </View>
            <View style={styles.topicsSection}>
              <AppText variant="sectionTitle">涵盖话题与问题（{topics.length}）</AppText>
              {topics.map((topic, topicIndex) => (
                <Card key={topic.topicId} style={styles.topicCard}>
                  <View style={styles.topicHeader}>
                    <View style={styles.topicNumberBadge}>
                      <AppText color={colors.primary} style={styles.topicNumberText} variant="micro">
                        TOPIC {String(topicIndex + 1).padStart(2, '0')}
                      </AppText>
                    </View>
                    <AppText style={styles.topicName} variant="cardTitle">{topic.topicTitle}</AppText>
                  </View>
                  <View style={styles.questionList}>
                    {topic.cards.map((card, cardIndex) => (
                      <View key={card.id} style={styles.questionRow}>
                        <AppText color={colors.primary} style={styles.questionIndex} variant="micro">
                          {String(cardIndex + 1).padStart(2, '0')}
                        </AppText>
                        <View style={styles.questionContent}><AppText>{hotspotReportedPrompts(selectedBrief!,card).join('\n') || card.prompt}</AppText><View style={styles.filters}>{hotspotQuestionOrigins(selectedBrief!,card.id).map(origin=><Tag key={origin} tone="muted">{origin}</Tag>)}</View></View>
                      </View>
                    ))}
                  </View>
                </Card>
              ))}
            </View>
            <Button
              onPress={() => openMember(`/content/hotspot/${encodeURIComponent(state.brief.id)}/study${selection !== 'all' ? `?center=${encodeURIComponent(selection)}` : ''}`)}
              disabled={!totalQuestions}
              size="lg"
              style={styles.cta}
            >
              开始学习（共 {totalQuestions} 题）
            </Button>
          </>

      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 0, alignSelf: 'center', maxWidth: 776, width: '100%' },
  body: { gap: spacing[4], paddingBottom: spacing[10], paddingHorizontal: spacing[4] },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  questionContent: { flex: 1, gap: spacing[1.5] },
  topicsSection: { gap: spacing[3] },
  topicCard: { borderRadius: 20, gap: spacing[3], padding: spacing[4] },
  topicHeader: { alignItems: 'center', flexDirection: 'row', gap: spacing[3] },
  topicNumberBadge: { backgroundColor: colors.primary08, borderRadius: radii.md, paddingHorizontal: spacing[2], paddingVertical: spacing[1] },
  topicNumberText: { fontFamily: fonts.monoRegular, fontSize: 11 },
  topicName: { flex: 1, fontSize: 16 },
  questionList: { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth, gap: spacing[2.5], paddingTop: spacing[3] },
  questionRow: { alignItems: 'flex-start', flexDirection: 'row', gap: spacing[2.5] },
  questionIndex: { width: 26, lineHeight: 26, textAlign: 'center', fontWeight: '700', borderRadius: 13, overflow: 'hidden', backgroundColor: colors.primary10 },
  questionText: { flex: 1 },
  cta: { width: '100%' },
});
