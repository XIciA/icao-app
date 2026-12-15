import { CenteredState } from '@/components/states/CenteredState';
import { GlobalLoadingScreen } from '@/components/states/GlobalLoadingScreen';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { GuideAnchor, useGuide } from '@/features/usage-guide/GuideBindings';
import { ReadingGrid } from '@/components/visual/ReadingGrid';
import { Artwork } from '@/components/visual/Artwork';
import { hotspotCenters, hotspotSources, selectHotspotSource } from '@icao/contracts/app-content';
import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { ChevronRight } from '@/components/ui/icons';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { TopBar } from '@/components/navigation/TopBar';
import { NativeScreenBoundary } from '@/components/states/NativeScreenBoundary.native';
import { AppText, Button, Screen } from '@/components/ui';
import { classifyRequestError, formatInlineRequestError, requestErrorActionLabel } from '@/platform/request-error';
import { colors, spacing } from '@/theme';

import { hotspotArt } from './hotspot-art';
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
  const [selection, setSelection] = useState('all');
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

  const selectable = (brief: typeof briefs[number]) => hotspotSources(brief)
    .filter(source => source.kind === 'feedback').flatMap(hotspotCenters);
  const centers = [...new Set(briefs.flatMap(selectable))];
  const selected = centers.includes(selection) ? selection : 'all';
  const visible = selected === 'all' ? briefs : briefs.filter(brief => selectable(brief).includes(selected));
  const inlineWarning = warning
    ? formatInlineRequestError(warningError, '暂时无法更新热点，正在显示本机已有内容，可能缺少最新考点。请联网后重试。')
    : '';

  return (
    <Screen contentStyle={styles.screen} scroll header={<TopBar title="OPI 考情热点" />}>
      <View style={styles.list}>
        {warning ? <View><AppText>{inlineWarning || '暂时无法更新热点，正在显示本机已有内容，可能缺少最新考点。请联网后重试。'}</AppText><Button variant="outline" onPress={() => setAttempt(n => n + 1)}>重新加载热点</Button></View> : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
          {['all', ...centers].map(center => <Pressable key={center} accessibilityRole="button"
            accessibilityState={{selected: selected === center}} onPress={() => setSelection(center)}
            style={[styles.chip, selected === center && styles.selected]}>
            <AppText style={styles.chipText} color={selected === center ? colors.card : colors.foreground}>
              {center === 'all' ? '全部考点' : center}
            </AppText>
          </Pressable>)}
        </ScrollView>
        <ReadingGrid gap={13}>
          {visible.map((brief, index) => {
            const source = selectHotspotSource(brief, selected);
            const total = source.topics.reduce((sum, item) => sum + item.cardIds.length, 0);
            const scope = selected === 'all' ? hotspotCenters(brief).join(' · ') || '全部考点' : selected;
            return <Pressable key={brief.id} accessibilityRole="button" accessibilityLabel={`打开 ${brief.title}`}
              onPress={() => {
                guide?.event('hotspot-topic');
                router.push({ pathname: '/content/hotspot/[briefId]',
                  params: { briefId: brief.id, ...(selected !== 'all' ? { center: selected } : {}) } });
              }} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
              {index === 0 && <GuideAnchor id="hotspot-topic" />}
              <View style={styles.top}>
                <View style={styles.copy}>
                  <AppText style={styles.kicker} color={colors.primary}>{scope} · {brief.date}</AppText>
                  <AppText style={styles.title}>{brief.title}</AppText>
                  <AppText numberOfLines={2} color={colors.mutedForeground} style={styles.summary}>
                    {source.topics.map(topic => topic.topicTitle).join(' · ')}
                  </AppText>
                </View>
                <Artwork id={hotspotArt(source)} style={styles.thumb} />
              </View>
              <View style={styles.footer}>
                <AppText variant="caption">{total} 道关联题库真题</AppText>
                <ChevronRight color={colors.tertiary} size={15} />
              </View>
            </Pressable>;
          })}
        </ReadingGrid>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { alignSelf: 'center', width: '100%', maxWidth: 976 },
  list: { paddingTop: spacing[3], gap: 18, paddingBottom: spacing[8] },
  rail: { gap: 8, paddingTop: 2, paddingBottom: 4 },
  chip: { backgroundColor: colors.secondary, borderRadius: 17, paddingHorizontal: 14, height: 34, justifyContent: 'center' },
  selected: { backgroundColor: colors.foreground },
  chipText: { fontSize: 13.5, fontWeight: '600' },
  card: { flexGrow: 1, backgroundColor: colors.secondary, borderRadius: 22, padding: 16, gap: 12, justifyContent: 'space-between' },
  pressed: { backgroundColor: '#EDEDF2' },
  top: { flexDirection: 'row', gap: 14 },
  copy: { flex: 1, gap: 5 },
  kicker: { fontSize: 12, fontWeight: '600', lineHeight: 15 },
  title: { fontSize: 16.5, fontWeight: '600', lineHeight: 22, letterSpacing: -0.25 },
  summary: { fontSize: 13.5, lineHeight: 20 },
  thumb: { width: 84, height: 84, borderRadius: 15 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 0.5, borderColor: colors.border, paddingTop: 10 },
});
