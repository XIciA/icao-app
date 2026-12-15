import { useEffect, useMemo, useState, useRef, type ReactNode } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { GlassSurface } from '@/components/visual/GlassSurface';
import { AppText } from '@/components/ui';
import { ChevronRight, Mic, Search, X } from '@/components/ui/icons';
import { Artwork } from '@/components/visual/Artwork';
import type { QuestionBankCategory, QuestionBankDataset, QuestionBankTopic } from '../types';
import { bankUnit, categoryArt, categoryName, searchCatalog, type CatalogHit } from '../lib/catalog-browser';
import { QuestionBankCategoryIcon } from './QuestionBankCategoryIcon';
import type { CatalogProgressMap } from '../lib/catalog-progress';

export function CatalogSearch({ value, onChange, active, onActive, title, header }: {
  value: string; onChange: (next: string) => void; active: boolean; onActive: (next: boolean) => void; title: string;
  header?: ReactNode;
}) {
  const placeholder = '在「' + title + '」中查找';
  const input = useRef<TextInput>(null);
  const motionOff = useReducedMotion();
  const [focus] = useState(() => new Animated.Value(active ? 1 : 0));
  const previous = useRef(active);
  useEffect(() => {
    if (motionOff || previous.current === active) {
      previous.current = active;
      focus.setValue(active ? 1 : 0);
      return;
    }
    previous.current = active;
    const transition = Animated.timing(focus, {
      toValue: active ? 1 : 0, duration: 220, easing: Easing.bezier(.22, 1, .36, 1), useNativeDriver: false,
    });
    transition.start();
    return () => transition.stop();
  }, [active, focus, motionOff]);
  const interpolate = (from: number, to: number) => focus.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  return <>
    {header && <Animated.View pointerEvents={active ? 'none' : 'auto'} accessibilityElementsHidden={active}
      importantForAccessibility={active ? 'no-hide-descendants' : 'auto'}
      style={{ height: interpolate(56, 0), opacity: interpolate(1, 0), overflow: 'hidden' }}>{header}</Animated.View>}
    <Animated.View style={[styles.dock, { paddingTop: interpolate(2, 8) }]}>
    <View style={[styles.pill, active && styles.selected]}>
      <Search size={17} color="#3a3a3c" />
      <TextInput ref={input} style={styles.input} autoCapitalize="none" autoCorrect={false} returnKeyType="search"
        accessibilityLabel={placeholder} placeholder={placeholder} placeholderTextColor="#8e8e93"
        value={value} onChangeText={onChange} onFocus={() => onActive(true)} />
      {value ? <Pressable hitSlop={8} accessibilityRole="button" accessibilityLabel="清空查找" onPress={() => { onChange(''); input.current?.focus(); }} style={styles.clear}>
        <X size={12} color="#fff" strokeWidth={3} />
      </Pressable> : null}
    </View>
    <Animated.View style={{ width: interpolate(0, 52), opacity: focus, alignItems: 'flex-end', transform: [{scale:interpolate(.78,1)}] }}>
      {active ? <Pressable hitSlop={4} accessibilityLabel="退出查找" accessibilityRole="button" style={styles.cancel}
        onPress={() => { input.current?.blur(); onChange(''); onActive(false); }}><GlassSurface /><X size={19} color="#1d1d1f" /></Pressable> : null}
    </Animated.View>
  </Animated.View></>;
}

function highlight(text: string, query: string) {
  if (!query) return text;
  const offset = text.toLowerCase().indexOf(query.toLowerCase());
  if (offset < 0) return text;
  return <>{text.slice(0, offset)}<AppText style={styles.match}>{text.slice(offset, offset + query.length)}</AppText>{text.slice(offset + query.length)}</>;
}

export function CatalogSection({ title, children }: {title: string; children: ReactNode}) {
  return <View><AppText accessibilityRole="header" style={styles.heading}>{title}</AppText>{children}</View>;
}

type RowProps = {
  bank: QuestionBankDataset; artId: string; id: string; title: string; meta: string; onPress: () => void;
  count?: number; label?: string; intro?: string; access?: string; query?: string;
  onVoice?: () => void; voiceName?: string; first?: boolean; disabled?: boolean;
};
function VoiceAction({ name, onPress }: { name: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={'与' + name + '进行 AI 对练'} style={styles.voice} onPress={onPress}>
    <Mic size={18} color="#007aff" />
  </Pressable>;
}

export function CatalogRow({ bank, artId, id, title, intro, count, label, meta, access, onPress, onVoice, voiceName, query = '', first, disabled }: RowProps) {
  return <View style={styles.row}>
    {!first && <View style={styles.rule} />}
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
      accessibilityHint={label ? [access, meta].filter(Boolean).join('，') : undefined}
      onPress={onPress} style={({ pressed }) => [styles.item, (pressed || disabled) && styles.pressed]}>
      <View testID={'catalog-icon-' + id} style={styles.thumb}>
        {artId ? <Artwork id={artId} resizeMode="cover" style={styles.image} /> :
          <QuestionBankCategoryIcon bankId={bank.id} categoryId={id} categoryName={title} />}
        {count !== undefined && <View style={styles.badge}><AppText style={styles.badgeText}>{count} {bankUnit(bank)}</AppText></View>}
      </View>
      <View style={styles.copy}>
        {intro && <AppText numberOfLines={1} style={styles.intro}>{intro}</AppText>}
        <AppText numberOfLines={2} style={styles.title}>{!query && title.includes(' · ') && bank.id === 'radiotelephony' ? <>{title.split(' · ')[0]}<AppText style={styles.alias}> · {title.slice(title.indexOf(' · ')+3)}</AppText></> : highlight(title, query)}</AppText>
        <AppText numberOfLines={1} style={styles.meta}>{highlight(meta, query)}</AppText>
      </View>
      {access && <AppText style={styles.lock}>{access}</AppText>}
      <ChevronRight size={16} color="#c7c7cc" />
    </Pressable>
    {onVoice ? <VoiceAction name={voiceName ?? title} onPress={onVoice} /> : null}
  </View>;
}

function EmptySearch({query, globalSearch}: {query: string; globalSearch?: () => void}) {
  return <View style={styles.empty}>
    <View style={styles.emptyIcon}><Search size={24} color="#8e8e93" /></View>
    <AppText style={styles.title}>未找到包含“{query}”的内容</AppText>
    {globalSearch ? <Pressable accessibilityRole="button" style={styles.next} onPress={globalSearch}>
      <AppText color="#007aff">在全站搜索“{query}”</AppText>
    </Pressable> : <AppText style={styles.meta}>试试其他关键词</AppText>}
  </View>;
}

export function CatalogSearchResults({ bank, category, query, open, includeCards, globalSearch }: {
  category?: QuestionBankCategory; globalSearch?: () => void;
  bank: QuestionBankDataset; query: string; open: (hit: CatalogHit) => void; includeCards: boolean;
}) {
  const hits = useMemo(() => {
    const source = category ? { ...bank, categories: [category] } : bank;
    return searchCatalog([source], query).filter(hit => (!category || hit.kind !== 'category') &&
      (includeCards || (hit.kind !== 'card' && !hit.sceneId)));
  }, [bank, category, query, includeCards]);
  const [limit, setLimit] = useState(30);
  if (!hits.length) return <EmptySearch query={query} globalSearch={globalSearch} />;
  return <>{[false, true].map(questions => {
    const group = hits.filter(hit => (hit.kind === 'card') === questions);
    if (!group.length) return null;
    return <CatalogSection key={String(questions)} title={questions ? '本库题目' : '分类与题组'}>
      {group.slice(0, limit).map((hit, idx) =>
        <CatalogRow first={!idx} key={JSON.stringify([hit.kind, hit.sceneId, hit.categoryId, hit.topicId, hit.cardId])} bank={bank} id={hit.categoryId ?? hit.sceneId}
          title={hit.title} artId={hit.artId} meta={hit.detail} query={query} onPress={() => open(hit)} />)}
      {group.length > limit && <Pressable accessibilityRole="button" style={styles.next} onPress={() => setLimit(n => n + 30)}>
        <AppText color="#007aff">显示更多</AppText>
      </Pressable>}
    </CatalogSection>;
  })}</>;
}

type TopicsProps = {
  bank: QuestionBankDataset; category: QuestionBankCategory; progress: CatalogProgressMap; ready: boolean;
  scopeTitle: string; open: (topic: QuestionBankTopic) => void; voice?: (topic: QuestionBankTopic) => void;
  access: (topic: QuestionBankTopic) => string | undefined;
};
export function CatalogTopics({ bank, category, progress, ready, scopeTitle, open, voice, access }: TopicsProps) {
  const learned = category.topics.reduce((n, t) => n + (progress[t.id]?.learned ?? 0), 0);
  const pct = Math.min(100, Math.round(100 * learned / Math.max(1, category.declaredCardCount)));
  const topics = category.topics;
  const lastVisit = ready && Math.max(0, ...topics.map(topic => progress[topic.id]?.lastVisit ?? 0));
  return <View style={styles.topics}>
    <View style={styles.hero}>
      <Artwork id={categoryArt(category)} style={styles.heroArt} resizeMode="cover" />
      <View style={styles.heroCopy}>
        <AppText style={styles.heroTitle}>{categoryName(category)}</AppText>
        <AppText style={styles.intro}>{bank.title} · {scopeTitle} · 共 {category.declaredCardCount} {bankUnit(bank)}{ready ? ' · 已掌握 ' + pct + '%' : ''}</AppText>
        <View style={styles.track}><View style={[styles.fill, { width: ready ? `${pct}%` : 0 }]} /></View>
      </View>
    </View>
    {topics.length ? <CatalogSection title="全部题组">
      <View style={styles.tracklist}>
        {topics.map((topic, index) => {
          const done = progress[topic.id]?.learned ?? 0;
          const tier = access(topic);
          const recent = Boolean(lastVisit && progress[topic.id]?.lastVisit === lastVisit);
          return <View style={styles.row} key={topic.id}>
            {index > 0 && <View style={[styles.rule, styles.trackRule]} />}
            <Pressable accessibilityRole="button" onPress={() => open(topic)}
              style={({ pressed }) => [styles.trackItem, pressed && styles.pressed]}>
              <AppText style={[styles.number, recent && styles.recent]}>{index + 1}</AppText>
              <View style={styles.copy}>
                <AppText style={styles.topicTitle}>{topic.name}</AppText>
                <AppText style={styles.topicInfo}>{topic.declaredCardCount} {bankUnit(bank)}{ready && done ? ' · 已练 ' + done : ''}{tier ? ' · ' + tier : ''}{recent ? <AppText style={styles.recent}> · 上次学到</AppText> : null}</AppText>
              </View>
              {!voice && <ChevronRight size={16} color="#c7c7cc" />}
            </Pressable>
            {voice && <VoiceAction name={topic.name} onPress={() => voice(topic)} />}
          </View>;
        })}
      </View>
    </CatalogSection> : <AppText style={styles.meta}>此范围暂无内容</AppText>}
  </View>;
}

const styles = StyleSheet.create({
  dock: { flexDirection: 'row', paddingHorizontal: 18, maxWidth: 776, alignSelf: 'center', width: '100%', paddingTop: 2, paddingBottom: 10, alignItems: 'center' },
  pill: { flex: 1, minWidth: 0, height: 42, borderRadius: 21, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 11, backgroundColor: '#fff', boxShadow: '0 3px 14px rgba(15,23,42,.07), 0 0 0 0.5px rgba(60,60,67,.10)' },
  selected: { boxShadow: '0 6px 20px rgba(15,23,42,.10), 0 0 0 1px rgba(0,122,255,.24)' },
  input: { flex: 1, minWidth: 0, padding: 0, height: 42, fontSize: 15, color: '#1d1d1f', ...Platform.select({web:{outlineWidth:0, outlineStyle:'solid' as const}}) },
  clear: { width: 16, height: 16, backgroundColor: '#8e8e93', alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  cancel: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', boxShadow:'0 4px 16px rgba(15,23,42,.10), 0 0 0 .5px rgba(60,60,67,.08)' },
  heading: { fontSize: 21, fontWeight: '700', lineHeight: 28, letterSpacing: -0.46, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center' },
  item: { flexDirection: 'row', flex: 1, alignItems: 'center', gap: 14, paddingVertical: 11, minHeight: 86 },
  rule: { position: 'absolute', left: 122, top: 0, right: 0, height: 0.5, backgroundColor: 'rgba(60,60,67,.12)' },
  thumb: { width: 108, height: 64, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#dfe8ef', borderRadius: 10, boxShadow: '0 1px 5px rgba(15,23,42,.08)' },
  image: { width: '100%', height: '100%' },
  badge: { position: 'absolute', right: 5, bottom: 5, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5, backgroundColor: 'rgba(15,18,26,.74)' },
  badgeText: { color: '#fff', fontSize: 10.5, fontWeight: '600', lineHeight: 13, fontVariant: ['tabular-nums'] },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  title: { fontSize: 16, fontWeight: '600', lineHeight: 21, letterSpacing: -0.22 },
  meta: { color: '#8e8e93', fontSize: 13.5, lineHeight: 18, fontVariant: ['tabular-nums'] },
  intro: { color: '#8e8e93', fontSize: 12, fontWeight: '500', lineHeight: 15 },
  alias: { color:'#6e6e73', fontWeight:'400', fontSize:14.5,lineHeight:20 },
  match: { color: '#007aff', fontWeight: '600', fontSize: 14, lineHeight: 18 },
  pressed: { opacity: 0.72 },
  voice: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  lock: { color: '#007aff', fontSize: 12, fontWeight: '500', lineHeight: 16 },
  empty: { alignItems: 'center', paddingVertical: 46, paddingHorizontal: 16, gap: 8 },
  emptyIcon: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 26, backgroundColor: '#f5f5f7' },
  next: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  topics: { gap: 13 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingTop: 4, paddingBottom: 6 },
  heroArt: { width: 82, height: 82, borderRadius: 18, boxShadow: '0 6px 18px rgba(15,23,42,.11)' },
  heroCopy: { flex: 1, minWidth: 0, gap: 6 },
  heroTitle: { fontSize: 24, fontWeight: '700', lineHeight: 29, letterSpacing: -0.6 },
  track: { height: 5, marginTop: 2, backgroundColor: '#efeff4', borderRadius: 5, overflow: 'hidden' },
  fill: { height: 5, backgroundColor: '#007aff', borderRadius: 5 },
  tracklist: { overflow: 'hidden', borderRadius: 20, backgroundColor: '#f5f5f7', marginTop: 10 },
  trackItem: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 12, paddingVertical: 14, paddingLeft: 18, paddingRight: 16 },
  trackRule: { left: 48 },
  number: { width: 18, textAlign: 'center', fontSize: 14, fontWeight: '500', fontVariant: ['tabular-nums'], color: '#8e8e93' },
  recent: { fontSize:12.5, lineHeight:16, color:'#007aff', fontWeight:'600' },
  topicTitle: { fontSize: 15.5, lineHeight: 21, fontWeight: '600', letterSpacing: -0.19 },
  topicInfo: { fontSize: 12.5, lineHeight: 16, color: '#8e8e93', fontVariant: ['tabular-nums'] },
});
