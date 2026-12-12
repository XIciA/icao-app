import { CenteredState } from '@/components/states/CenteredState';
import { GlobalLoadingScreen } from '@/components/states/GlobalLoadingScreen';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { GuideAnchor, useGuide } from '@/features/usage-guide/GuideBindings';
import { hotspotCenters } from '@icao/contracts/app-content';
import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { ChevronRight, MapPin } from '@/components/ui/icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { TopBar } from '@/components/navigation/TopBar';
import { NativeScreenBoundary } from '@/components/states/NativeScreenBoundary.native';
import { AppText, Button, Card, Screen, Tag } from '@/components/ui';
import { classifyRequestError, formatInlineRequestError, requestErrorActionLabel } from '@/platform/request-error';
import { colors, spacing } from '@/theme';

import { loadHotspotBriefs, refreshHotspotDirectory } from './repository.native';

function HotspotListLoginState({ actionLabel }: { actionLabel?: string }) {
  const login = useLoginEntry();
  return <CenteredState kind="login" actionLabel={actionLabel ?? '重新登录'} onAction={() => login('/content/hotspot')} />;
}

export function HotspotListScreen() {
  return <NativeScreenBoundary title="OPI 热点" fallbackHref="/(tabs)/discover"><HotspotListContent /></NativeScreenBoundary>;
}

function HotspotListContent() {
  const router = useRouter();
  const guide = useGuide();
  const [briefs, setBriefs] = useState(loadHotspotBriefs);
  const [loading, setLoading] = useState(true);
  const [warning, setWarning] = useState(false);
  const [warningError, setWarningError] = useState<unknown>(undefined);
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true;
    setLoading(true);
    void refreshHotspotDirectory()
      .then((result) => {
        if (active) {
          setBriefs(result.briefs);
          setWarning(!!result.warning);
          setWarningError(result.warning ? result.warningError : undefined);
        }
      })
      .catch((error) => {
        if (active) {
          setWarning(true);
          setWarningError(error);
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  // Manual retry intentionally recreates the focus effect.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]));

  if (!briefs.length && loading) return <Screen><GlobalLoadingScreen /></Screen>;
  if (!briefs.length && warning) {
    const classified = classifyRequestError(warningError);
    const actionLabel = requestErrorActionLabel(classified.action);
    if (classified.action === 'login') {
      return <Screen><HotspotListLoginState actionLabel={actionLabel} /></Screen>;
    }
    return (
      <Screen>
        <CenteredState
          kind={classified.kind}
          actionLabel={actionLabel}
          onAction={classified.action === 'none' ? undefined : () => setAttempt(n => n + 1)}
        />
      </Screen>
    );
  }
  if (!briefs.length) return <Screen><CenteredState kind="empty" /></Screen>;

  const inlineWarning = warning
    ? formatInlineRequestError(warningError, '暂时无法更新热点，正在显示本机已有内容，可能缺少最新考点。请联网后重试。')
    : '';

  return (
    <Screen contentStyle={styles.screen} scroll header={<TopBar title="OPI 热点" />}>
      <View style={styles.list}>
        {warning ? <View><AppText>{inlineWarning || '暂时无法更新热点，正在显示本机已有内容，可能缺少最新考点。请联网后重试。'}</AppText><Button variant="outline" onPress={() => setAttempt(n => n + 1)}>重新加载热点</Button></View> : null}
        {briefs.map((brief) => {
          const totalQuestions = brief.topics.reduce((sum, t) => sum + t.cardIds.length, 0);

          return (
            <Card key={brief.id} style={styles.card}>
              <Pressable
                accessibilityLabel={`打开 ${brief.title}`}
                onPress={() => { guide?.event('hotspot-topic'); router.push({
                  pathname: '/content/hotspot/[briefId]',
                  params: { briefId: brief.id },
                }); }}
                style={({ pressed }) => [styles.cardPressable, pressed ? styles.pressed : null]}
              >
                <GuideAnchor id="hotspot-topic" /><View style={styles.cardTop}>
                  <View style={styles.cardInfo}>
                    <AppText style={styles.briefTitle} variant="cardTitle">{brief.title}</AppText>
                    <View style={styles.tagsRow}>
                      {hotspotCenters(brief).map((center) => <Tag key={center}><MapPin size={11} /> {center}</Tag>)}
                    </View>
                    <AppText variant="caption">{hotspotCenters(brief).length ? `${hotspotCenters(brief).length} 个考点` : '全部考点'} · {totalQuestions} 道题</AppText>
                  </View>
                  <ChevronRight color={colors.mutedForeground} size={18} />
                </View>
              </Pressable>
            </Card>
          );
        })}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 0 },
  list: { paddingTop: spacing[4], gap: spacing[3], paddingBottom: spacing[8], paddingHorizontal: spacing[4] },
  card: { overflow: 'hidden', padding: 0 },
  cardPressable: { padding: spacing[4] },
  pressed: { opacity: 0.78, transform: [{ scale: 0.99 }] },
  cardTop: { alignItems: 'center', flexDirection: 'row', gap: spacing[3] },
  cardInfo: { flex: 1, gap: spacing[1.5] },
  briefTitle: { fontSize: 16 },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[1.5] },
});
