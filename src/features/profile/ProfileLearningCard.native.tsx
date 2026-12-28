import { useFocusEffect } from 'expo-router';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import { normalizeStudyScope } from '@icao/contracts';
import { AppText } from '@/components/ui';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { useAuth } from '@/features/auth/AuthProvider';
import { useProfile } from '@/features/account/profile-store.native';
import { nativeCommerceEnvironmentSnapshot, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment';
import { useStudyCatalog } from '@/features/question-bank/hooks/useStudyCatalog.native';
import { loadStudyCatalogProgress, type StudyCatalogProgress } from '@/features/question-bank/lib/study-catalog-progress';
import { readAnnotationStore, subscribeAnnotationStore } from '@/features/question-bank/annotations/annotation-store.native';
import { readVocabularyState, subscribeVocabularyState } from '@/features/vocabulary/persistence';
import { currentVocabularyRelease } from '@/features/vocabulary/live-catalog';
import { getStaticWordLookupEntries } from '@/features/question-bank/static-word-lookup/repository';
import { readFavoriteOrigins, subscribeFavoriteOrigins } from '@/features/vocabulary/favorite-origin';
import { buildWordFavoriteItems } from '@/features/vocabulary/favorites';
import { TodayWidget, useStudyStatistics } from './StudyStatistics.native';

const shortcuts = [
  { title: '学习记录', unit:'次', route: '/learning-records' },
  { title: '我的标注', unit:'条', route: '/annotations' },
  { title: '单词收藏', unit:'词', route: '/word-favorites' },
] as const;

function useAssetCounts(owner: string, showFavorites: boolean) {
  const [result, setResult] = useState<{ owner: string; annotations?: number; favorites?: number }>();
  useFocusEffect(useCallback(() => {
    if (!owner) return;
    let active = true, seq = 0;
    const refresh = async () => {
      const request = ++seq;
      const [annotations, favorites] = await Promise.allSettled([
        readAnnotationStore().then(store => Object.values(store.entries).filter(entry =>
          entry.tagIds.length || entry.highlights.length || entry.note.trim()).length),
        showFavorites ? Promise.all([readVocabularyState(), readFavoriteOrigins(owner).catch(() => undefined)]).then(([state, origins]) => {
          if (!Object.keys(origins?.local ?? {}).length && !Object.values(state.words).some(item => item.favorite)) return 0;
          const books = currentVocabularyRelease()?.dataset.books;
          if (!books) return undefined;
          return buildWordFavoriteItems({books, lookupEntries:getStaticWordLookupEntries(), state, local:origins?.local}).length;
        }) : undefined,
      ]);
      if (active && request === seq) setResult({owner, annotations:annotations.status === 'fulfilled' ? annotations.value : undefined,
        favorites:favorites.status === 'fulfilled' ? favorites.value : undefined});
    };
    void refresh();
    const a = subscribeAnnotationStore(refresh), b = subscribeVocabularyState(refresh);
    const c = subscribeFavoriteOrigins(refresh);
    return () => { active = false; a(); b(); c(); };
  }, [owner, showFavorites]));
  return result?.owner === owner ? result : undefined;
}

export function ProfileLearningCard({ sharing = false }: { sharing?: boolean } = {}) {
  const router = useAppRouter();
  const profile = useProfile();
  const auth = useAuth();
  const accountId = auth.accountReady ? auth.account?.accountId : undefined;
  const environment = useSyncExternalStore(subscribeNativeCommerceEnvironment, nativeCommerceEnvironmentSnapshot, nativeCommerceEnvironmentSnapshot);
  const owner = `${accountId ?? ''}:${environment}:${normalizeStudyScope(profile.studyScope)}:${profile.target}`;
  const catalog = useStudyCatalog();
  const scope = normalizeStudyScope(profile.studyScope);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ owner: string; catalog: typeof catalog; progress?: StudyCatalogProgress; failed?: boolean }>();
  useFocusEffect(useCallback(() => {
    if (!accountId) return;
    let active = true, sequence = attempt;
    async function refresh() {
      const request = ++sequence;
      try {
        const progress = await loadStudyCatalogProgress(catalog, scope);
        if (active && sequence === request) setResult({ owner, catalog, progress });
      } catch { if (active && sequence === request) setResult(previous => ({ owner, catalog: previous?.owner === owner ? previous.catalog : catalog, progress: previous?.owner === owner ? previous.progress : undefined, failed: true })); }
    }
    void refresh();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { active = false; subscription.remove(); };
  }, [accountId, attempt, catalog, owner, scope]));
  const visibleResult = result?.owner === owner ? result : undefined;
  const stats = useStudyStatistics();
  const assets = useAssetCounts(accountId ? owner : '', !sharing);
  const counts = [stats.stats?.count, assets?.annotations, assets?.favorites];

  return <View style={styles.cluster}>
    {!sharing && <TodayWidget {...stats} />}
    <View style={[styles.card, sharing && styles.sharedCard]} testID="profile-learning-card">
      <View style={styles.progress}>
        <AppText style={styles.heading}>题库进度</AppText>
        {(visibleResult?.progress ? visibleResult.catalog : catalog).map(bank => {
          const learned = visibleResult?.progress?.[bank.id];
          const percent = Math.round(Math.min(1,(learned ?? 0) / Math.max(1,bank.declaredCardCount))*100);
          return <Pressable key={bank.id} accessibilityRole="button" accessibilityLabel={`${bank.title}，${learned === undefined ? '进度待读取' : `已练习 ${learned} 题`}，共 ${bank.declaredCardCount} 题`} accessibilityHint="进入对应题库"
            onPress={() => router.push({ pathname: '/question-bank/[bankId]', params: { bankId: bank.id } })} style={({pressed}) => [styles.part,pressed && styles.pressed]}>
            <AppText numberOfLines={1} style={styles.bankName}>{bank.id === 'opi' ? 'OPI' : bank.title}</AppText>
            <View style={styles.track}><View style={[styles.fill,{width:`${percent}%`}]} /></View>
            <AppText style={styles.percent}>{learned === undefined ? '—' : `${percent}%`}</AppText>
          </Pressable>;
        })}
        {visibleResult?.failed && <Pressable accessibilityRole="button" onPress={() => setAttempt(n => n + 1)}><AppText variant="caption" color="#007aff">进度读取失败，点击重试</AppText></Pressable>}
      </View>
      <View style={styles.shortcuts}>{shortcuts.filter(item => !sharing || item.route !== '/word-favorites').map((item,i) =>
        <Pressable key={item.route} accessibilityRole="button" accessibilityLabel={item.title} accessibilityValue={{text:counts[i] === undefined ? '待读取' : `${counts[i]} ${item.unit}`}} onPress={() => router.push(item.route)} style={({pressed}) => [styles.shortcut,i > 0 && styles.divider,pressed && styles.pressed]}>
          <AppText numberOfLines={1} style={styles.label}>{item.title}</AppText>
          <AppText style={styles.count}>{counts[i] ?? '–'}<AppText style={styles.unit}> {item.unit}</AppText></AppText>
        </Pressable>)}</View>
    </View>
  </View>;
}
const styles = StyleSheet.create({
  cluster: {gap:10},
  sharedCard: { backgroundColor: '#fff' },
  card: { backgroundColor:'#f5f5f7',borderRadius:20,overflow:'hidden',paddingHorizontal:18 },
  progress:{paddingTop:15,paddingBottom:8,gap:1},
  heading:{fontSize:13,lineHeight:18,fontWeight:'600',color:'#6e6e73',letterSpacing:-.1,marginBottom:5},
  part:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:7},
  bankName:{fontSize:14,lineHeight:18,fontWeight:'500',minWidth:58,maxWidth:'40%'},
  track:{flex:1,height:6,borderRadius:6,backgroundColor:'rgba(60,60,67,.09)',overflow:'hidden'},
  fill:{height:'100%',borderRadius:6,backgroundColor:'#007aff'},
  percent:{minWidth:36,fontSize:13,lineHeight:17,fontWeight:'600',color:'#6e6e73',fontVariant:['tabular-nums'],textAlign:'right'},
  shortcuts:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:'rgba(60,60,67,.12)',flexDirection:'row',paddingTop:13,paddingBottom:15},
  shortcut:{flex:1,minWidth:0,minHeight:44,gap:4,paddingVertical:2,paddingRight:6},divider:{borderLeftWidth:StyleSheet.hairlineWidth,borderLeftColor:'rgba(60,60,67,.12)',paddingLeft:12},
  label:{fontSize:13,lineHeight:18,color:'#6e6e73',fontWeight:'500'},
  count:{fontSize:20,lineHeight:24,fontWeight:'700',letterSpacing:-.5,fontVariant:['tabular-nums']},
  unit:{fontSize:12,lineHeight:15,color:'#6e6e73',fontWeight:'500'},
  pressed:{opacity:.6},
});
