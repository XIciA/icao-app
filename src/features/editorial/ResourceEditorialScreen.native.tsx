import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { GuideAnchor, useGuide, useGuideAvailability } from '@/features/usage-guide/GuideBindings';
import { artworkSources } from '@/components/visual/artwork-sources';
import { ReadingGrid } from '@/components/visual/ReadingGrid';
import { ArticleCover } from './ArticleCover';
import { ChevronRight, FileText, WifiOff } from '@/components/ui/icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { CenteredState } from '@/components/states/CenteredState';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { classifyRequestError, requestErrorActionLabel } from '@/platform/request-error';
import { AppText, Screen } from '@/components/ui';
import { colors, radii, spacing } from '@/theme';
import { useResourceEditorial } from './use-editorial';
import { EmptyState, InlineLoadingState } from '@/components/states/EmptyState';

function EditorialLoginState({ action, actionLabel, kind }: { action: 'login' | 'membership'; actionLabel?: string; kind: 'login' | 'membership' }) {
  const login = useLoginEntry();
  return (
    <CenteredState
      allowReturn={false}
      kind={kind}
      actionLabel={actionLabel}
      onAction={() => login(action === 'membership' ? '/account/membership' : '/content/resources')}
    />
  );
}

export function ResourceEditorialScreen() {
  const router = useRouter();
  const guide = useGuide();
  const state = useResourceEditorial();
  useGuideAvailability('resources', state.status === 'error' ? '资源加载失败，可在页面重新加载，也可以跳过教学。' : state.status === 'empty' ? '暂时没有资源文章，可跳过教学，稍后再来。' : undefined);
  const header = <TopBar title="资源分享" />;
  if (state.status === 'loading') return <Screen header={header}><InlineLoadingState label="正在加载资源…" /></Screen>;
  if (state.status === 'error') {
    const classified = classifyRequestError('error' in state ? state.error : undefined);
    const actionLabel = requestErrorActionLabel(classified.action);
    if (classified.action === 'login' || classified.action === 'membership') {
      return <Screen header={header}><EditorialLoginState action={classified.action} actionLabel={actionLabel} kind={classified.action} /></Screen>;
    }
    return (
      <Screen header={header}>
        <CenteredState
          allowReturn={false}
          kind={classified.kind}
          actionLabel={actionLabel}
          onAction={classified.action === 'none' ? undefined : state.retry}
        />
      </Screen>
    );
  }
  if (state.status === 'empty') return <Screen header={header}><EmptyState icon={FileText} title="暂无资源文章" description="文章发布后会显示在这里。" /></Screen>;
  return (
    <Screen scroll contentStyle={styles.screen} header={header}>
      {state.status === 'ready' ? (
        <View style={styles.list}>
          {state.warning ? (
            <View style={styles.cacheNotice}>
              <WifiOff color={colors.accent} size={16} />
              <AppText color={colors.foreground} style={styles.noticeText} variant="caption">网络不可用，正在显示上次缓存的内容。</AppText>
            </View>
          ) : null}
          <ReadingGrid gap={15}>
          {state.value.map((item, index) => (
            <Pressable
              accessibilityRole="button" style={styles.card} accessibilityLabel={`阅读${item.title}`}
              key={item.slug}
              onPress={() => { guide?.event('resource-open'); router.push({ pathname: '/content/resources/[articleSlug]', params: { articleSlug: item.slug } }); }}
            >
              {index === 0 && <GuideAnchor id="resource-open" />}
                {item.coverUrl || artworkSources['article-' + item.slug] ? <ArticleCover slug={item.slug} alt={item.cover.alt} url={item.coverUrl} style={styles.image} /> : <View style={styles.imageFallback}><FileText color={colors.primary} size={30} /></View>}
                <View style={styles.badge}><AppText style={styles.badgeText}>{item.badge}</AppText></View>
                <View style={styles.copy}>
                  <AppText variant="cardTitle">{item.title}</AppText>
                  <AppText style={styles.summary} numberOfLines={2}>{item.summary}</AppText>
                  <View style={styles.meta}>
                    <AppText variant="micro">{formatDate(item.publishedAt)}</AppText>
                    <View style={styles.spacer} />
                    <AppText color={colors.primary} variant="button">阅读全文</AppText>
                    <ChevronRight color={colors.primary} size={15} />
                  </View>
                </View>
            </Pressable>
          ))}
          </ReadingGrid>
        </View>
      ) : null}
    </Screen>
  );
}

function formatDate(value: string | null) {
  if (!value) return '发布前预览';
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long' }).format(new Date(value));
}

const styles = StyleSheet.create({
  screen: { alignSelf: 'center', maxWidth: 976, paddingTop: 12, width: '100%' },
  list: { gap: spacing[3], paddingBottom: spacing[8] },
  card: { flexGrow: 1, overflow: 'hidden', backgroundColor: colors.secondary, borderRadius: 22 },
  badge: { position: 'absolute', top: 12, left: 12, paddingHorizontal: 10, minHeight: 26, justifyContent: 'center', borderRadius: 15, backgroundColor: 'rgba(14,20,34,0.60)', borderWidth: 0.5, borderColor: 'rgba(255,255,255,0.24)' },
  badgeText: { fontSize: 11.5, fontWeight: '600', color: colors.card },
  summary: { fontSize: 13.5, lineHeight: 20, color: colors.mutedForeground },
  image: { aspectRatio: 8 / 5, width: '100%' },
  imageFallback: { alignItems: 'center', aspectRatio: 8 / 5, backgroundColor: colors.primary06, justifyContent: 'center', width: '100%' },
  copy: { gap: 7, padding: 16, paddingTop: 15 },
  meta: { alignItems: 'center', flexDirection: 'row', gap: spacing[2], marginTop: spacing[1] },
  spacer: { flex: 1 },
  cacheNotice: { alignItems: 'center', backgroundColor: 'rgba(183,118,16,0.10)', borderRadius: radii.lg, flexDirection: 'row', gap: spacing[2], padding: spacing[3] },
  noticeText: { flex: 1 },
});
