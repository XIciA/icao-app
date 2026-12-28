import type { Href } from 'expo-router';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { FlatList, Keyboard, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { EmptyState, InlineLoadingState } from '@/components/states/EmptyState';
import { AppText, Button, Screen } from '@/components/ui';
import { Check, ChevronRight, Compass, Funnel, Library, RefreshCw, Search, UserRound, LayoutGrid, X } from '@/components/ui/icons';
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

import { Image } from 'expo-image';
import { useDiscoveryCatalog, type Resource } from '@/features/discovery-next/catalog';
import { useOpenResource } from '@/features/discovery-next/navigation';
import { trackProductClick } from '@/platform/product-clicks.native';
import { WordLookup } from '@/features/discovery-next/WordLookup';
import { definitionFor, type SelectedWord } from '@/features/question-bank/static-word-lookup/context';
import { useWordLookupUpdates } from '@/features/question-bank/static-word-lookup/use-word-lookup';
import { searchMatcher } from './match';
import type { QuestionBankId } from '@/features/question-bank/types';

const bankLabels: Record<QuestionBankId, string> = {
  radiotelephony: '陆空通话', sentences900: '900 句', listening: '听力理解', storytelling: '故事复述', opi: 'OPI 口语',
};
const groups = ['所有结果', ...Object.values(bankLabels), '航空词汇', 'OPI 热点', '备考文章', '陆空通话精听', '航空英语精读', '900 句场景演绎'];
const vocabularyGroup = groups.indexOf('航空词汇');
const hotspotGroup = groups.indexOf('OPI 热点');
const articleGroup = groups.indexOf('备考文章');
type Result = { group: number; title: string; detail: string; art?: string; resource?:Resource; lookup?: SelectedWord; href?: Href };

export function GlobalSearchScreen({ from, initialQuery = '' }: { from?: string; initialQuery?: string }) {
  const status = publicAccountStatus(useAuth());
  const member = useStudyCatalog(status === 'authenticated');
  const guest = usePublicStudyCatalog(status === 'guest');
  const router = useAppRouter();
  const { bottom } = useSafeAreaInsets();
  const vocabulary = useVocabularyCatalog();
  const articles = useResourceEditorial(0);
  const {catalog}=useDiscoveryCatalog();
  const openResource=useOpenResource();
  useEffect(()=>{trackProductClick('feature_open','global-search');},[]);
  const [briefStatus, setBriefStatus] = useState<BriefLoadStatus>('loading');
  const [briefAttempt, setBriefAttempt] = useState(0);
  const briefs = useDiscoveryBriefs(setBriefStatus, briefAttempt);
  const [lookup, setLookup] = useState<SelectedWord>();
  const revision = useWordLookupUpdates();
  useEffect(() => { setLookup(undefined); }, [status]);
  const [input, setInput] = useState(initialQuery);
  const [recent, setRecent] = useState<string[]>([]);
  const [filter, setFilter] = useState(0);
  const [focused, setFocused] = useState(false);
  const [menu, setMenu] = useState(false);
  const text = useDeferredValue(input.trim());
  const Back = from === 'profile' ? UserRound : from === 'discover' ? Compass : from === 'tools' ? LayoutGrid : Library;
  const close = () => router.canGoBack() ? router.back() : router.replace('/(tabs)');
  const remember = () => {
    const term = input.trim();
    if (term) setRecent(prev => [term, ...prev.filter(value => value !== term)].slice(0, 8));
  };
  const results = useMemo(() => {
    void revision; // Re-evaluate exact matches after a cached or live dictionary update.
    if (!text || (status !== 'authenticated' && status !== 'guest')) return [];
    const { matches: contains } = searchMatcher(text);
    const rows: Result[] = searchCatalog(status === 'guest' ? guest : member, text).map(hit => ({
      group: groups.indexOf(bankLabels[hit.bankId]), title: hit.title, detail: hit.detail, art: hit.artId, href: catalogDestination(hit),
    }));
    const seen = new Set<string>();
    for (const book of vocabulary.loadResult?.dataset.books ?? []) {
      if (!bookArt[book.id]) continue;
      for (const word of book.words) if (contains(word.word) || contains(word.meaning)) {
        const key = word.word.trim().toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({ group: vocabularyGroup, title: word.word, detail: word.meaning, art: bookArt[book.id],
          lookup: { word: word.word, sentence: word.example || '', translation: word.exampleTranslation },
          href: { pathname: '/content/[slug]', params: { slug: 'vocab', bookId: book.id, wordId: word.id } } });
      }
    }
    // Exact dictionary and phrase hits are also useful outside the three study books.
    if (!seen.has(text.toLowerCase()) && /[a-z]/i.test(text) && text.length <= 100) {
      const { entry, book } = definitionFor(text);
      if (entry && !seen.has(entry.word.toLowerCase()) && !seen.has(book?.word.toLowerCase() ?? '')) {
        rows.push({ group: vocabularyGroup, title: entry.word, detail: entry.aviationMeaning, art: bookArt.icao4,
          lookup: { word: entry.word, sentence: book?.example ?? '', translation: book?.exampleTranslation } });
      }
    }
    for (const brief of briefs) if (contains(brief.title) || brief.topics.some(t => contains(t.topicTitle))) {
      rows.push({ group: hotspotGroup, title: brief.title, detail: brief.topics.filter(t => contains(brief.title) || contains(t.topicTitle)).map(t => t.topicTitle).join(' · '), art: 'discover-hotspot',
        href: { pathname: '/content/hotspot/[briefId]', params: { briefId: brief.id } } });
    }
    if (articles.status === 'ready') for (const item of articles.value) {
      if (contains(item.title) || contains(item.summary)) rows.push({ group: articleGroup, title: item.title, detail: item.summary,
        art: 'article-' + item.slug, href: { pathname: '/content/resources/[articleSlug]', params: { articleSlug: item.slug } } });
    }
    for (const section of catalog.sections) {
      if (section.kind==='promo') continue;
      const group=groups.indexOf(({opi:'OPI 热点',listen:'陆空通话精听',read:'航空英语精读',video:'900 句场景演绎',article:'备考文章'})[section.kind]);
      for(const item of section.items){
        const detail=[item.subtitle,item.intro,item.source].filter(Boolean).join(' · ');
        if (contains(item.title)||contains(detail)) rows.push({group, title:item.title, detail, resource:item,href:('/discovery-item?id='+item.id) as Href});
      }
    }
    return rows.sort((a, b) => a.group - b.group);
  }, [text, status, guest, member, vocabulary.loadResult, briefs, articles, catalog, revision]);
  const counts = useMemo(() => {
    const totals = new Array<number>(groups.length).fill(0);
    for (const row of results) totals[row.group] = (totals[row.group] ?? 0) + 1;
    return totals;
  }, [results]);
  const shown = filter ? results.filter(item => item.group === filter) : results;
  // Book and article failures do not invalidate the embedded study catalog.
  const sources = [
    { group: vocabularyGroup, pending: !vocabulary.loadResult && !vocabulary.loadError,
      failed: !!vocabulary.loadError && !vocabulary.loadResult, cached: !!vocabulary.loadResult && !!(vocabulary.loadError || vocabulary.loadResult.warning),
      retry: vocabulary.loadError ? vocabulary.retry : undefined },
    { group: hotspotGroup, pending: briefStatus === 'loading',
      failed: !briefs.length && (briefStatus === 'cached' || briefStatus === 'error'),
      cached: !!briefs.length && (briefStatus === 'cached' || briefStatus === 'error'),
      retry: briefStatus === 'cached' || briefStatus === 'error' ? () => setBriefAttempt(value => value + 1) : undefined },
    { group: articleGroup, pending: articles.status === 'loading', failed: articles.status === 'error',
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
      keyExtractor={item => item.lookup ? `word-${item.lookup.word}` : JSON.stringify(item.href)} contentContainerStyle={styles.list}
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
        <View style={styles.result}>
        <Pressable accessibilityRole="button" onPress={() => {
          remember();
          if (item.lookup) { Keyboard.dismiss(); setLookup(item.lookup); }
          else if (item.resource) openResource(item.resource);
          else if (item.href) router.push(item.href);
        }} style={({ pressed }) => [styles.row, styles.copy, pressed && styles.pressed]}>
          {item.resource?.cover && <Image source={item.resource.cover} style={styles.image}/>}
          {item.art && <Artwork id={item.art} style={styles.image} />}
          <View style={styles.copy}><AppText numberOfLines={2} style={styles.name}>{item.title}</AppText>
            <AppText numberOfLines={2} variant="caption">{item.detail}</AppText></View>
          {!item.lookup && <ChevronRight size={16} color={colors.tertiary} />}
        </Pressable>
        {item.lookup && item.href && <Pressable accessibilityRole="button" accessibilityLabel={`学习 ${item.title}`}
          style={styles.study} onPress={() => { remember(); if (item.href) router.push(item.href); }}>
          <AppText color={colors.primary}>学习</AppText>
        </Pressable>}
        </View>
      </View>} />
    {menu && <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenu(false)} accessibilityLabel="关闭筛选菜单">
      <View style={styles.menu}>{groups.map((label, i) => i && !counts[i] && i !== filter && !sources.some(s => s.group === i && (s.pending || s.failed || s.cached)) ? null :
        <Pressable key={label} style={styles.option} onPress={() => { setFilter(i); setMenu(false); }}>
          <Check size={16} color={i === filter ? colors.primary : 'transparent'} /><AppText>{label} ({
            sources.some(source => source.group === i && source.failed) ? '加载失败'
              : sources.some(source => source.group === i && source.pending) ? '加载中'
                : i ? (counts[i] ?? 0) : results.length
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
    {lookup && <WordLookup {...lookup} source="search" readOnly={status !== 'authenticated'} onClose={() => setLookup(undefined)} />}
  </Screen>;
}
const styles = StyleSheet.create({
  page: { alignSelf: 'center', width: '100%', maxWidth: 776, paddingHorizontal: 18 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 58 },
  title: { fontSize: 32, marginTop: 14, marginBottom: 6 },
  group: { marginTop: 14, marginBottom: 6 },
  result: { flexDirection: 'row', alignItems: 'center' },
  study: { minWidth: 48, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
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
