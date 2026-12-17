import type { Href } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { useAppRouter } from '@/components/navigation/useAppRouter';
import { AppText, Screen } from '@/components/ui';
import { ChevronRight, History, ListMusic, Pause, Play, Zap } from '@/components/ui/icons';
import { Artwork } from '@/components/visual/Artwork';
import { PhotoShade } from '@/components/visual/PhotoShade';
import { useProfile } from '@/features/account/profile-store.native';
import { ProfileAvatar } from '@/features/account/ProfileAvatar';
import { useAuth } from '@/features/auth/AuthProvider';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { useMemberAction } from '@/features/auth/use-member-action';
import { ArticleCover } from '@/features/editorial/ArticleCover';
import { useResourceEditorial } from '@/features/editorial/use-editorial.native';
import { useRadioPlayer } from '@/features/radio-player/RadioPlayerProvider';
import { bookArt } from '@/features/search/use-discovery-content';
import { statsForBook, useVocabularyState } from '@/features/vocabulary/progress-store.native';
import { useVocabularyCatalog } from '@/features/vocabulary/use-vocabulary-catalog';
import { trackProductClick } from '@/platform/product-clicks.native';
import { colors } from '@/theme';

const white = '#FFFFFF';
const pressed = ({ pressed }: {pressed: boolean}) => pressed && s.pressed;

function Posters({ wide }: { wide: boolean }) {
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(width * 0.88, 354);
  const [index, setIndex] = useState(0);
  const rail = useRef<ScrollView>(null);
  const router = useAppRouter();
  const login = useLoginEntry();
  const items = [
    { kicker: 'OPI 热点', title: '最新 OPI 热点速报', id: 'discover-hotspot', cta: '查看热点',
      onPress: () => { trackProductClick('feature_open', 'hotspot'); router.push('/content/hotspot'); } },
    { kicker: '飞猪 ICAO', title: '飞猪 ICAO · 系统备考课程', id: 'promo-feizhu', cta: '了解更多', onPress: () => router.push('/content/courses') },
    { kicker: '使用指南', title: '3 分钟上手「听你五个」', id: 'promo-guide', cta: '打开指南', onPress: () => login('/info/guide') },
  ];
  const cards = items.map(({ kicker, title, id, cta, onPress }) =>
    <Pressable key={id} accessibilityRole="button" accessibilityLabel={kicker} onPress={onPress}
      style={state => [s.poster, wide ? s.widePoster : { width: cardWidth }, pressed(state)]}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Artwork id={id} style={s.fillImage} />
        <PhotoShade tone="poster" />
      </View>
      <AppText style={s.kicker}>{kicker}</AppText>
      <AppText style={s.headline} numberOfLines={2}>{title}</AppText>
      <View style={s.cta}><AppText variant="caption" color={white} style={s.semibold}>{cta}</AppText><ChevronRight size={14} color={white} /></View>
    </Pressable>);
  if (wide) return <View style={s.columns}>{cards}</View>;
  return <View>
    <ScrollView horizontal ref={rail} showsHorizontalScrollIndicator={false} decelerationRate="fast"
      snapToInterval={cardWidth + 12} style={s.rail} contentContainerStyle={s.strip}
      onScroll={e => setIndex(Math.max(0, Math.min(items.length - 1, Math.round(e.nativeEvent.contentOffset.x / (cardWidth + 12)))))}
      scrollEventThrottle={64}>{cards}</ScrollView>
    <View style={s.dots}>{items.map((item, i) => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={'切换到' + item.kicker}
      accessibilityState={{ selected: index === i }} hitSlop={6} style={[s.dot, index === i && s.active]}
      onPress={() => rail.current?.scrollTo({ x: i * (cardWidth + 12), animated: true })} />)}</View>
  </View>;
}

function Section({ title, open, extra }: { title: string; open?: () => void; extra?: React.ReactNode }) {
  return <View style={s.row}>
    {open ? <Pressable accessibilityRole="button" accessibilityLabel={'打开' + title} onPress={open} style={s.heading}>
      <AppText variant="sectionTitle">{title}</AppText><ChevronRight size={18} color={colors.tertiary} />
    </Pressable> : <AppText variant="sectionTitle">{title}</AppText>}
    {extra}
  </View>;
}

function Books({ wide }: { wide: boolean }) {
  const { width, fontScale } = useWindowDimensions();
  const narrowCover = !wide && width / fontScale < 430;
  const { loadResult, loadError, retry } = useVocabularyCatalog();
  const { state, ready } = useVocabularyState();
  const router = useAppRouter();
  return <View style={s.block}>
    <Section title="单词学习" open={() => { trackProductClick('feature_open', 'vocab'); router.push('/content/vocab'); }}
      extra={<Pressable style={s.tag} onPress={() => router.push('/content/vocab?action=test')}><Zap size={14} /><AppText variant="widgetTitle" color={colors.foreground}>词汇测评</AppText></Pressable>} />
    <View style={[s.columns, !wide && s.tight]}>
      {loadResult?.dataset.books.filter(book => bookArt[book.id]).map(book => {
        const stats = statsForBook(book, state);
        const url = '/content/vocab?bookId=' + encodeURIComponent(book.id);
        return <View key={book.id} style={[s.book, wide && s.wideBook]}>
          <Artwork id={bookArt[book.id]!} style={s.image} /><PhotoShade tone="book" />
          <View style={s.spine} />
          <Pressable accessibilityRole="button" accessibilityLabel={book.name} onPress={() => router.push(url as Href)} style={s.bookBody}>
            <AppText style={s.badge}>{book.id === 'preview' ? '入门' : book.id === 'icao4' ? '核心' : '进阶'}</AppText>
            <View><AppText numberOfLines={2} style={[s.bookTitle, wide && s.largeBookTitle]}>
              {narrowCover ? book.name.replace(/^(ICAO(?: [45])?) *(?=[\u4e00-\u9fff])/, '$1\n') : book.name}
            </AppText>
              <AppText numberOfLines={1} style={s.counter}>{ready ? stats.learned + '/' : ''}{stats.total}</AppText></View>
          </Pressable>
          <Pressable accessibilityLabel={'直接继续学习' + book.name} accessibilityRole="button" hitSlop={6}
            style={s.playBook} onPress={() => router.push((url + '&action=continue') as Href)}><Play color={colors.foreground} size={11} fill={colors.foreground} /></Pressable>
        </View>;
      })}
      {!loadResult && (loadError ? <Pressable onPress={retry}><AppText color={colors.primary}>重试加载词书</AppText></Pressable> :
        ['preview','level4','level5'].map(id => <View key={id} style={[s.book, wide && s.wideBook]}><Artwork id={'vocab-' + id} style={s.image} /></View>))}
    </View>
  </View>;
}

function Articles({ wide }: { wide: boolean }) {
  const router = useAppRouter();
  const state = useResourceEditorial();
  const { width } = useWindowDimensions();
  const cards = state.status === 'ready' && state.value.slice(0, 3).map(item =>
    <Pressable key={item.slug} accessibilityRole="button" onPress={() => router.push({ pathname: '/content/resources/[articleSlug]', params: { articleSlug: item.slug } })}
      style={evt => [wide ? s.flex : { width: Math.min(width * 0.68, 286) }, pressed(evt)]}>
      <ArticleCover slug={item.slug} url={item.coverUrl} alt={item.cover.alt} style={s.article} />
      <AppText style={s.articleTitle} numberOfLines={2}>{item.title}</AppText><AppText variant="caption">{item.badge}</AppText>
    </Pressable>);
  return <View style={s.block}>
    <Section title="资源分享" open={() => { trackProductClick('feature_open', 'resources'); router.push('/content/resources'); }} />
    {wide ? <View style={s.columns}>{cards}</View> :
      <ScrollView horizontal style={s.rail} contentContainerStyle={s.strip} showsHorizontalScrollIndicator={false}>{cards}</ScrollView>}
    {state.status === 'error' && <Pressable onPress={state.retry}><AppText color={colors.primary}>重试加载文章</AppText></Pressable>}
  </View>;
}

export function DiscoverHomeScreen() {
  const router = useAppRouter();
  const login = useLoginEntry();
  const openMember = useMemberAction();
  const profile = useProfile();
  const auth = useAuth();
  const radio = useRadioPlayer();
  const wide = useWindowDimensions().width >= 740;
  const playing = radio.playing || radio.waitingForNext;
  const tools = [
    { id: 'voice', title: 'AI 口语对练', sub: '自由练习与模考', slug: 'voice-study', action: '历史记录', more: () => login('/content/voice-study?history=1') },
    { id: 'mock', title: '模拟练习', sub: '全真计时与四维评估', slug: 'mock-exam', action: '模拟历史', more: () => login('/learning-records?filter=mock_exam') },
    { id: 'radio', title: '随身听', sub: radio.currentTrack?.title ?? '选择题库与播放范围', slug: 'radio', action: '播放列表', more: () => router.push('/content/radio?queue=1') },
  ] as const;
  return <Screen bottomInset scroll contentStyle={s.page}>
    <View style={[s.row, s.header]}>
      <AppText variant="pageTitle">发现</AppText>
      <Pressable accessibilityLabel="个人资料" accessibilityRole="button" onPress={() => login('/account/profile')}>
        <ProfileAvatar size={36} uri={auth.canAccessApp ? profile.avatarUri : null} name={auth.canAccessApp ? profile.displayName : undefined} />
      </Pressable>
    </View>
    <View style={s.flow}>
      <Posters wide={wide} />
      <View style={s.block}>
        <Section title="实用功能" />
        <View style={wide ? s.columns : s.tight}>
          {tools.map(tool => {
            const light = tool.id === 'mock';
            const audio = tool.id === 'radio';
            const ink = light ? colors.foreground : white;
            const More = audio ? ListMusic : History;
            const Action = audio && playing ? Pause : Play;
            const open = () => {
              trackProductClick('feature_open', tool.slug);
              if (light) openMember('/content/mock-exam');
              else if (audio) router.push('/content/radio');
              else login('/content/voice-study');
            };
            const label = audio ? (playing ? '暂停' : '播放') : '开始';
            return <View key={tool.id} style={[s.tool, light && s.light, wide && s.wideTool]}>
              <Artwork id={'discover-' + tool.id} style={s.image} /><PhotoShade tone={tool.id} />
              <Pressable accessibilityRole="button" accessibilityLabel={'打开' + tool.title} onPress={open} style={s.toolBody}>
                <AppText style={s.toolTitle} color={ink}>{tool.title}</AppText>
                <AppText numberOfLines={1} style={s.subtitle} color={light ? colors.mutedForeground : '#FFFFFFDC'}>{tool.sub}</AppText>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={tool.action} onPress={tool.more} hitSlop={5} style={[s.more, light && s.bright]}>
                <More size={16} color={ink} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={label + tool.title}
                onPress={!audio ? open : () => radio.currentTrack ? void radio.toggle() : router.push('/content/radio?play=1')}
                style={[s.start, !light && s.bright]}>
                <Action size={12} color={light ? white : colors.foreground} />
                <AppText variant="widgetTitle" color={light ? white : colors.foreground}>{label}</AppText>
              </Pressable>
            </View>;
          })}
        </View>
      </View>
      <Books key={auth.account?.accountId ?? 'public'} wide={wide} />
      <Articles wide={wide} />
    </View>
  </Screen>;
}

const s = StyleSheet.create({
  page: { width: '100%', alignSelf: 'center', maxWidth: 1176, paddingTop: 10, paddingHorizontal: 18, paddingBottom: 180 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  header: { marginBottom: 16 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  flex: { flex: 1 },
  flow: { gap: 28 }, block: { gap: 12 }, tight: { gap: 10 }, columns: { flexDirection: 'row', gap: 14 },
  image: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  fillImage: { width: '100%', height: '100%' },
  pressed: { opacity: 0.82, transform: [{ scale: 0.985 }] },
  rail: { marginHorizontal: -18 }, strip: { paddingHorizontal: 18, gap: 12 },
  dots: { justifyContent: 'center', flexDirection: 'row', gap: 6, paddingTop: 10 },
  dot: { width: 6, height: 6, borderRadius: 4, backgroundColor: 'rgba(110,110,115,0.26)' },
  active: { width: 18, backgroundColor: colors.foreground },
  poster: { minHeight: 162, justifyContent: 'flex-end', alignItems: 'flex-start', paddingHorizontal: 20, paddingVertical: 18, gap: 5, borderRadius: 22, backgroundColor: '#203452', overflow: 'hidden' },
  widePoster: { flex: 1, minHeight: 188 },
  kicker: { fontSize: 11, lineHeight: 14, color: white, letterSpacing: 0.88, fontWeight: '700' },
  headline: { fontSize: 20, lineHeight: 25, letterSpacing: -0.4, fontWeight: '700', color: white },
  cta: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, height: 30, gap: 3, backgroundColor: '#FFFFFF33', borderRadius: 18, marginTop: 5 },
  semibold: { fontWeight: '600' },
  tool: { height: 116, borderRadius: 22, overflow: 'hidden', backgroundColor: '#102242' },
  light: { backgroundColor: colors.secondary }, wideTool: { flex: 1, height: 138 },
  toolBody: { flex: 1, paddingTop: 15, paddingLeft: 18, paddingRight: 58, gap: 3 },
  toolTitle: { fontSize: 19.5, lineHeight: 24, fontWeight: '700', letterSpacing: -0.43 },
  subtitle: { fontSize: 12.5, lineHeight: 16, maxWidth: '90%' },
  more: { position: 'absolute', right: 15, top: 15, alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 17, backgroundColor: '#FFFFFF30', borderWidth: 1, borderColor: '#FFFFFF3D' },
  start: { position: 'absolute', bottom: 15, right: 15, height: 34, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 14, backgroundColor: colors.foreground },
  bright: { backgroundColor: '#FFFFFFEF' },
  tag: { borderRadius: 18, flexDirection: 'row', gap: 5, alignItems: 'center', paddingHorizontal: 12, height: 32, backgroundColor: colors.secondary },
  book: { flex: 1, aspectRatio: 0.75, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.stage },
  wideBook: { aspectRatio: 1.6, minHeight: 176 },
  bookBody: { flex: 1, justifyContent: 'space-between', alignItems: 'flex-start', paddingTop: 11, paddingHorizontal: 12, paddingBottom: 10 },
  badge: { fontSize: 10.5, fontWeight: '600', lineHeight: 15, backgroundColor: '#0E142257', color: white, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 11, overflow: 'hidden' },
  spine: { position: 'absolute', left: 6, top: 0, bottom: 0, width: 2, borderLeftWidth: 1, borderLeftColor: '#00000029', borderRightWidth: 1, borderRightColor: '#FFFFFF3D' },
  bookTitle: { fontSize: 13.5, lineHeight: 17.5, fontWeight: '700', color: white, marginBottom: 14 },
  largeBookTitle: { fontSize: 17, lineHeight: 22 },
  counter: { fontSize: 11, color: white, lineHeight: 15, fontVariant: ['tabular-nums'] },
  playBook: { position: 'absolute', bottom: 10, right: 9, width: 28, height: 28, backgroundColor: '#FFFFFFEF', borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  article: { width: '100%', aspectRatio: 1.6, borderRadius: 16, backgroundColor: colors.secondary },
  articleTitle: { fontSize: 15, lineHeight: 20, fontWeight: '600', marginTop: 7, marginBottom: 2 },
});
