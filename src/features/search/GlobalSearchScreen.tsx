import type { Href } from 'expo-router';
import { useDeferredValue, useMemo, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { EmptyState, InlineLoadingState } from '@/components/states/EmptyState';
import { AppText, Button, Screen } from '@/components/ui';
import { Check, ChevronRight, Compass, Funnel, Library, RefreshCw, Search, UserRound, X } from '@/components/ui/icons';
import { Artwork } from '@/components/visual/Artwork';
import { GlassSurface, glassShell } from '@/components/visual/GlassSurface';
import { useAuth } from '@/features/auth/AuthProvider';
import { publicAccountStatus } from '@/features/auth/public-account-status';
import { usePublicStudyCatalog, useStudyCatalog } from '@/features/question-bank/hooks/useStudyCatalog.native';
import { catalogDestination, searchCatalog } from '@/features/question-bank/lib/catalog-browser';
import { useVocabularyCatalog } from '@/features/vocabulary/use-vocabulary-catalog';
import { useResourceEditorial } from '@/features/editorial/use-editorial.native';
import { colors } from '@/theme';
import { bookArt, type BriefLoadStatus, useDiscoveryBriefs } from './use-discovery-content';

const groups = ['所有结果', '题库分类', '精选题目', '航空词汇', 'OPI 热点', '备考文章'];
type Result = { group: number; title: string; detail: string; art?: string; href: Href };

export function GlobalSearchScreen({ from, initialQuery = '' }: { from?: string; initialQuery?: string }) {
  const status = publicAccountStatus(useAuth());
  const member = useStudyCatalog(status === 'authenticated');
  const guest = usePublicStudyCatalog(status === 'guest');
  const router = useAppRouter();
  const { bottom } = useSafeAreaInsets();
  const vocabulary = useVocabularyCatalog();
  const articles = useResourceEditorial();
  const [briefStatus, setBriefStatus] = useState<BriefLoadStatus>('loading');
  const [briefAttempt, setBriefAttempt] = useState(0);
  const briefs = useDiscoveryBriefs(setBriefStatus, briefAttempt);
  const [input, setInput] = useState(initialQuery);
  const [recent, setRecent] = useState<string[]>([]);
  const [filter, setFilter] = useState(0);
  const [focused, setFocused] = useState(false);
  const [menu, setMenu] = useState(false);
  const text = useDeferredValue(input.trim());
  const Back = from === 'profile' ? UserRound : from === 'discover' ? Compass : Library;
  const close = () => router.canGoBack() ? router.back() : router.replace('/(tabs)');
  const remember = () => {
    const term = input.trim();
    if (term) setRecent(prev => [term, ...prev.filter(value => value !== term)].slice(0, 8));
  };
  const results = useMemo(() => {
    if (!text || (status !== 'authenticated' && status !== 'guest')) return [];
    const contains = (str: string) => str.toLowerCase().includes(text.toLowerCase());
    const rows: Result[] = searchCatalog(status === 'guest' ? guest : member, text).map(hit => ({
      group: hit.kind === 'card' ? 2 : 1, title: hit.title, detail: hit.detail, art: hit.artId, href: catalogDestination(hit),
    }));
    for (const book of vocabulary.loadResult?.dataset.books ?? []) {
      if (!bookArt[book.id]) continue;
      for (const word of book.words) if (contains(word.word) || contains(word.meaning)) {
        rows.push({ group: 3, title: word.word, detail: word.meaning, art: bookArt[book.id],
          href: { pathname: '/content/[slug]', params: { slug: 'vocab', bookId: book.id, wordId: word.id } } });
      }
    }
    for (const brief of briefs) if (contains(brief.title) || brief.topics.some(t => contains(t.topicTitle))) {
      rows.push({ group: 4, title: brief.title, detail: brief.topics.map(t => t.topicTitle).join(' · '), art: 'discover-hotspot',
        href: { pathname: '/content/hotspot/[briefId]', params: { briefId: brief.id } } });
    }
    if (articles.status === 'ready') for (const item of articles.value) {
      if (contains(item.title) || contains(item.summary)) rows.push({ group: 5, title: item.title, detail: item.summary,
        art: 'article-' + item.slug, href: { pathname: '/content/resources/[articleSlug]', params: { articleSlug: item.slug } } });
    }
    return rows;
  }, [text, status, guest, member, vocabulary.loadResult, briefs, articles]);
  const shown = filter ? results.filter(item => item.group === filter) : results;
  // Book and article failures do not invalidate the embedded study catalog.
  const sources = [
    { group: 3, pending: !vocabulary.loadResult && !vocabulary.loadError,
      failed: !!vocabulary.loadError && !vocabulary.loadResult, cached: !!vocabulary.loadResult && !!(vocabulary.loadError || vocabulary.loadResult.warning),
      retry: vocabulary.loadError ? vocabulary.retry : undefined },
    { group: 4, pending: briefStatus === 'loading',
      failed: !briefs.length && (briefStatus === 'cached' || briefStatus === 'error'),
      cached: !!briefs.length && (briefStatus === 'cached' || briefStatus === 'error'),
      retry: briefStatus === 'cached' || briefStatus === 'error' ? () => setBriefAttempt(value => value + 1) : undefined },
    { group: 5, pending: articles.status === 'loading', failed: articles.status === 'error',
      cached: articles.status === 'ready' && articles.warning, retry: articles.status === 'error' ? articles.retry : undefined },
  ];
  const active = sources.filter(source => !filter || source.group === filter);
  const failed = active.filter(source => source.failed);
  const cached = active.filter(source => source.cached);
  const pending = active.some(source => source.pending);
  const incomplete = failed.length > 0 || cached.length > 0;
  const allFailed = failed.length > 0 && failed.length === active.length && !shown.length &&
    (filter !== 0 || !(status === 'guest' ? guest : member).length);
  const retryable = active.filter(source => source.retry);
  const retry = retryable.length ? () => retryable.forEach(source => source.retry?.()) : undefined;
  const detail = [
    failed.length ? `${failed.map(source => groups[source.group]).join('、')}加载失败。` : '',
    cached.length ? `${cached.map(source => groups[source.group]).join('、')}仅搜索了本地缓存。` : '',
    pending ? '其余内容仍在加载。' : '',
  ].join('');
  const canSearch = status === 'authenticated' || status === 'guest';
  const empty = status === 'restoring' ? <InlineLoadingState label="正在确认账号状态…" />
    : !canSearch ? <EmptyState icon={UserRound} title="暂时无法搜索" description="请先在「我的」确认账号状态。" />
      : incomplete ? <EmptyState icon={RefreshCw} tone={allFailed ? 'red' : 'amber'}
        title={allFailed ? '搜索内容加载失败' : '搜索结果可能不完整'} description={detail} actionLabel="重试" onAction={retry} />
        : pending ? <InlineLoadingState label="正在搜索…" />
          : <EmptyState icon={Search} title="未找到相关结果" description={filter ? '试试更换关键词或查看全部结果。' : '试试其他关键词。'}
            actionLabel="查看全部结果" onAction={filter ? () => setFilter(0) : undefined} />;
  const change = (value: string) => { setInput(value); setMenu(false); if (!value.trim()) setFilter(0); };
  return <Screen keyboard contentStyle={styles.page}>
    {text ? <View style={styles.header}>
      <AppText variant="cardTitle">{groups[filter]}{shown.length || (canSearch && !pending && !incomplete) ? ` · ${shown.length}` : ''}</AppText>
      <Pressable style={styles.circle} accessibilityRole="button" accessibilityLabel="按分类筛选结果" onPress={() => setMenu(!menu)}>
        <GlassSurface /><Funnel size={19} color={filter ? colors.primary : colors.foreground} />
      </Pressable>
    </View> : <AppText variant="pageTitle" style={styles.title}>搜索</AppText>}
    <FlatList data={shown} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      keyExtractor={item => JSON.stringify(item.href)} contentContainerStyle={styles.list}
      ListHeaderComponent={text && shown.length && incomplete ? (
        <View style={styles.notice}>
          <AppText variant="caption" style={styles.copy}>{detail}</AppText>
          {retry ? <Button size="sm" variant="tinted" onPress={retry}>重试</Button> : null}
        </View>
      ) : null}
      ListEmptyComponent={text
        ? empty
        : recent.length ? <View><View style={styles.header}><AppText variant="cardTitle">最近搜索</AppText>
          <Pressable accessibilityRole="button" onPress={() => setRecent([])}><AppText color={colors.primary}>清除</AppText></Pressable></View>
          <View style={styles.chips}>{recent.map(term => <Pressable key={term} style={styles.chip} onPress={() => change(term)}><AppText>{term}</AppText></Pressable>)}</View>
        </View> : null}
      renderItem={({ item, index }) => <View>
        {shown[index - 1]?.group !== item.group && <AppText variant="sectionTitle" style={styles.group}>{groups[item.group]}</AppText>}
        <Pressable accessibilityRole="button" onPress={() => { remember(); router.push(item.href); }} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
          {item.art && <Artwork id={item.art} style={styles.image} />}
          <View style={styles.copy}><AppText numberOfLines={2} style={styles.name}>{item.title}</AppText>
            <AppText numberOfLines={2} variant="caption">{item.detail}</AppText></View>
          <ChevronRight size={16} color={colors.tertiary} />
        </Pressable>
      </View>} />
    {menu && <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenu(false)} accessibilityLabel="关闭筛选菜单">
      <View style={styles.menu}>{groups.map((label, i) =>
        <Pressable key={label} style={styles.option} onPress={() => { setFilter(i); setMenu(false); }}>
          <Check size={16} color={i === filter ? colors.primary : 'transparent'} /><AppText>{label} ({
            sources.some(source => source.group === i && source.failed) ? '加载失败'
              : sources.some(source => source.group === i && source.pending) ? '加载中'
                : i ? results.filter(r => r.group === i).length : results.length
          })</AppText>
        </Pressable>)}</View>
    </Pressable>}
    <View style={[styles.controls, { marginBottom: Math.max(10, bottom) }]}>
      <Pressable accessibilityLabel="返回上一页面" accessibilityRole="button" style={styles.circle} onPress={close}><GlassSurface /><Back size={21} /></Pressable>
      <View style={[styles.input, focused && styles.focused]}><GlassSurface /><Search size={18} color={colors.foreground} />
        <TextInput accessibilityLabel="搜索题目、词汇、热点" autoFocus autoCorrect={false} autoCapitalize="none" returnKeyType="search"
          onSubmitEditing={remember} placeholder="搜索题目、词汇、热点" placeholderTextColor={colors.tertiary}
          value={input} style={styles.field} onChangeText={change} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
        {!!input && <Pressable hitSlop={9} onPress={() => change('')} accessibilityRole="button" accessibilityLabel="清空关键词"><X size={16} color={colors.tertiary} /></Pressable>}
      </View>
      <Pressable style={styles.circle} accessibilityLabel="退出搜索" accessibilityRole="button" onPress={close}><GlassSurface /><X size={20} /></Pressable>
    </View>
  </Screen>;
}
const styles = StyleSheet.create({
  page: { alignSelf: 'center', width: '100%', maxWidth: 776, paddingHorizontal: 18 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 58 },
  title: { fontSize: 32, marginTop: 14, marginBottom: 6 },
  group: { marginTop: 14, marginBottom: 6 },
  row: { flexDirection: 'row', gap: 14, alignItems: 'center', paddingVertical: 11 },
  pressed: { opacity: 0.7 },
  list: { paddingBottom: 24 },
  image: { width: 100, height: 60, borderRadius: 9 },
  copy: { flex: 1, gap: 3 },
  name: { fontSize: 16, fontWeight: '600' },
  controls: { flexDirection: 'row', alignSelf: 'center', width: '100%', maxWidth: 520, gap: 10, paddingTop: 8 },
  circle: { ...glassShell, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  input: { ...glassShell, height: 48, flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', paddingLeft: 15, paddingRight: 11 },
  focused: { borderColor: colors.primary },
  field: { ...Platform.select({ web: { outlineWidth: 0, outlineStyle: 'solid' as const } }), flex: 1, minWidth: 0, fontSize: 15, color: colors.foreground, paddingVertical: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { backgroundColor: colors.secondary, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 22 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.secondary, borderRadius: 14, padding: 12 },
  menu: { ...glassShell, top: 58, right: 16, position: 'absolute', borderRadius: 22, backgroundColor: colors.card, padding: 8, width: 224 },
  option: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 10, minHeight: 44 },
});
