import { useId, useMemo, useRef } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { resolveWebContentWidth } from '@/components/platform/web-layout';
import { bankRailLayout, railGap, railInset } from '../lib/bank-rail-layout';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { AppText } from '@/components/ui';
import { Artwork } from '@/components/visual/Artwork';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { trackProductClick } from '@/platform/product-clicks.native';
import { bankUnit, catalogDestination, categoryArt, categoryName } from '../lib/catalog-browser';
import { SENTENCE_SCENARIOS, sentenceScenarioCounts } from '../lib/sentence-scenarios';
import type { QuestionBankDataset } from '../types';
import { QuestionBankCategoryIcon } from './QuestionBankCategoryIcon';

type RailItem = {
  id: string;
  name: string;
  total: number;
  artId: string;
  topicId?: string;
  scene?: string;
};

function CoverShading() {
  const name = 'shade' + useId().replace(/[^a-zA-Z0-9]/g, '');
  return <View style={StyleSheet.absoluteFill} pointerEvents="none">
    <Svg width="100%" height="100%">
      <Defs>
        <LinearGradient id={name} x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="46%" stopColor="#08101E" stopOpacity={0} />
          <Stop offset="64%" stopColor="#08101E" stopOpacity={0.14} />
          <Stop offset="100%" stopColor="#08101E" stopOpacity={0.74} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${name})`} />
    </Svg>
  </View>;
}

function railItems(bank: QuestionBankDataset, sceneMode: boolean): RailItem[] {
  if (bank.id === 'sentences900' && sceneMode) {
    const counts = sentenceScenarioCounts(bank);
    return SENTENCE_SCENARIOS.filter(item => counts[item.id]).map(item => ({
      id: 'scenario-' + item.id, scene: item.id, artId: 'sentences-scene-' + item.id,
      name: item.id === 'weather' ? '气象与机场信息' : item.name, total: counts[item.id],
    }));
  }
  return bank.categories.map(category => ({
    id: category.id, name: categoryName(category), total: category.declaredCardCount,
    artId: categoryArt(category), topicId: category.topics.length === 1 ? category.topics[0].id : undefined,
  }));
}

export function BankRail({ bank, sceneMode }: { bank: QuestionBankDataset; sceneMode: boolean }) {
  const router = useAppRouter();
  const { width } = useLayoutDimensions();
  const items = useMemo(() => railItems(bank, sceneMode), [bank, sceneMode]);
  const duo = bank.id === 'storytelling' && items.length === 2;
  const web = Platform.OS === 'web';
  const { cardWidth, fits } = bankRailLayout(width, web ? resolveWebContentWidth(width) : width, items.length);
  const rail = useRef<ScrollView>(null);
  const previouslyFit = useRef(fits);
  function onWebLayout() {
    // WebKit may snap to the last card as a fully visible row becomes scrollable.
    // Only restore the start in that transition, preserving normal swipe positions.
    if (previouslyFit.current && !fits) rail.current?.scrollTo({ x: 0, animated: false });
    previouslyFit.current = fits;
  }
  const fontSize = Math.min(19, Math.max(16, width * 0.043));
  function open(item: RailItem) {
    trackProductClick('bank_open', bank.id);
    router.push(item.scene
      ? { pathname: '/question-bank/[bankId]', params: { bankId: bank.id, scene: item.scene } }
      : catalogDestination({ bankId: bank.id, categoryId: item.id, topicId: item.topicId }));
  }
  const cards = items.map(item => {
    const time = bank.id === 'listening' ? item.name.match(/^\d+ 秒/)?.[0] : undefined;
    const count = item.total + ' ' + bankUnit(bank);
    return <Pressable accessibilityRole="button" accessibilityLabel={item.name + '，' + count} key={item.id}
      onPress={() => open(item)} style={({ pressed }) => [styles.frame, duo ? styles.duoCard : { width: cardWidth },
        web && { scrollSnapAlign: 'start' }, pressed && styles.pressed]}>
      <View style={styles.card}>
        {item.artId ? <Artwork id={item.artId} style={styles.image} resizeMode="cover" /> :
          <View style={styles.fallback}><QuestionBankCategoryIcon bankId={bank.id} categoryId={item.id} categoryName={item.name} /></View>}
        <CoverShading />
        {time ? <View style={styles.badge}><AppText style={styles.time}>{time}</AppText></View> : null}
        <View style={styles.copy}>
          <AppText numberOfLines={2} style={[styles.title, { fontSize, lineHeight: fontSize * 1.18, letterSpacing: -0.02 * fontSize }]}>
            {time ? item.name.slice(time.length).trim() : item.name}
          </AppText>
          <AppText style={styles.count}>{count}</AppText>
        </View>
      </View>
    </Pressable>;
  });
  if (duo) return <View style={styles.rail}>{cards}</View>;
  return <ScrollView ref={web ? rail : undefined} onLayout={web ? onWebLayout : undefined}
      horizontal directionalLockEnabled showsHorizontalScrollIndicator={false}
      decelerationRate="fast" snapToAlignment="start" snapToInterval={cardWidth + railGap}
      style={styles.scroller} contentContainerStyle={styles.rail}>
    {cards}
  </ScrollView>;
}

const styles = StyleSheet.create({
  scroller: { flexGrow: 0, ...Platform.select({ web: { scrollSnapType: 'x mandatory', scrollPadding: railInset, overscrollBehaviorX: 'contain' } }) },
  rail: { flexDirection: 'row', gap: railGap, paddingHorizontal: railInset, paddingBottom: 6 },
  frame: { aspectRatio: 1, borderRadius: 16, boxShadow: '0 2px 10px rgba(15,23,42,0.06)' },
  duoCard: { flex: 1, maxWidth: 216 },
  card: { flex: 1, overflow: 'hidden', borderRadius: 16, backgroundColor: '#dfe8ef', justifyContent: 'flex-end' },
  image: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  fallback: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', paddingBottom: 38 },
  pressed: { opacity: 0.82, transform: [{ scale: 0.98 }] },
  copy: { paddingHorizontal: 13, paddingVertical: 12, gap: 2 },
  title: { color: '#fff', fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.24)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 },
  count: { color: 'rgba(255,255,255,0.82)', fontWeight: '500', fontVariant: ['tabular-nums'], fontSize: 12.5, lineHeight: 16, textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4, textShadowColor: 'rgba(0,0,0,0.22)' },
  badge: { position: 'absolute', top: 10, left: 10, backgroundColor: 'rgba(14,20,34,0.64)', borderWidth: 0.5, borderColor: 'rgba(255,255,255,0.24)', paddingVertical: 3, paddingHorizontal: 9, borderRadius: 99 },
  time: { color: '#fff', fontSize: 11.5, lineHeight: 15, fontWeight: '600' },
});
