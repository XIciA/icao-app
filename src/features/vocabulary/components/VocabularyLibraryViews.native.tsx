import { isWideLayout } from '@/components/platform/adaptive-layout';
import { colors } from '@/theme';import { WordLookup } from '@/features/discovery-next/WordLookup';
import type { SelectedWord } from '@/features/question-bank/static-word-lookup/context';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Keyboard, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TopBar } from '@/components/navigation/TopBar';
import { EmptyState } from '@/components/states/EmptyState';
import { AppText, Button, Screen } from '@/components/ui';
import { ChevronDown, ChevronRight, Play, Search, Star, Volume2, Zap } from '@/components/ui/icons';
import { Artwork } from '@/components/visual/Artwork';
import { ServiceIcon } from '@/components/visual/ServiceIcon';
import { OfflineBadge } from '@/features/question-bank/components/OfflineBadge';
import { CatalogSearch } from '@/features/question-bank/components/CatalogRows';
import { CatalogAction } from '@/features/question-bank/components/CatalogActions';
import { vocabularyBookDescription } from '../book-description';
import { discoveryExtensions, vocabularyFavoriteReference } from '../discovery-extensions';
import { isWordFavorite } from '../favorites';
import { originalExamplesFor } from '../original-examples';
import { progressFor } from '../progress-store';
import { speakVocabularyWithFeedback, stopVocabularySpeech } from '../speech';
import { orderVocabularyWords, type VocabularyStudyOrder } from '../study-order';
import type { VocabularyBook, VocabularyBookStats, VocabularyState, VocabularyTestResult, VocabularyWord, VocabularyWordStatus } from '../types';
import { filterVocabularyWords, toggleVocabularyStatus } from '../word-filters';
import { bookArtwork, VocabularyBookCard } from './VocabularyBookCard';
import { VocabularyFrequency } from './VocabularyFrequency';
import { VocabularyLearningDetails } from './VocabularyLearningDetails';
import { orders, VocabularyOrderSelector } from './VocabularyOrderSelector';
import { VocabularyProgress } from './VocabularyProgress';

const labels = { new:'未学', known:'认识', vague:'模糊', forgot:'忘记', wrong:'记错' };
const statusColors = {new:'#8e8e93',known:'#248a3d',vague:'#b77610',forgot:'#c8101c',wrong:'#c8101c'};
const filters = ['all','new','known','vague','forgot','wrong','favorite'] as const;
const captions = { ...labels, all:'全部', favorite:'收藏' };

function searchText(text: string, query: string, title = false) {
  const at = query ? text.toLocaleLowerCase().indexOf(query) : -1;
  if (at < 0) return text;
  const prefix = at > 12 && !title ? '…' + text.slice(at - 8, at) : text.slice(0, at);
  return <>{prefix}<AppText style={[title ? styles.word : styles.description, styles.match]}>
    {text.slice(at, at + query.length)}
  </AppText>{text.slice(at + query.length)}</>;
}

export function VocabularyBooksView({ books, statsByBook, offline = false, lastTest, onDetail, onStart, onTest }: {
  books: VocabularyBook[]; statsByBook: Record<string, VocabularyBookStats>; offline?: boolean; lastTest?: VocabularyTestResult;
  onDetail: (id: VocabularyBook['id']) => void; onStart: (book: VocabularyBook) => void; onTest: () => void;
}) {
  return <Screen contentStyle={styles.zero} header={<TopBar title="单词学习" right={<OfflineBadge offline={offline} />} />}>
    <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
      <View>
        <AppText accessibilityRole="header" style={[styles.title,styles.bookHeading]}>航空词书</AppText>
        {books.map((book, index) => <View key={book.id}>
          <VocabularyBookCard book={book} stats={statsByBook[book.id]} first={!index}
            onStudy={() => onStart(book)} onDetail={() => onDetail(book.id)} />
        </View>)}
      </View>
      <View style={styles.group}>
        <AppText accessibilityRole="header" style={styles.title}>词汇测评</AppText>
        <Pressable accessibilityLabel="开始30题词汇测评" accessibilityRole="button" onPress={onTest} style={styles.assessment}>
          <ServiceIcon icon={Zap} size={36} color="#007aff" />
          <View style={styles.copy}>
            <AppText style={styles.word}>30 题词汇测评</AppText>
            <AppText style={styles.meta}>10 秒自适应速测{lastTest ? ' · 上次 ' + lastTest.verdict + ' · ' + lastTest.totalRate + '%' : ''}</AppText>
          </View>
          <ChevronRight color="#c7c7cc" size={16} />
        </Pressable>
      </View>
    </ScrollView>
  </Screen>;
}

type ListProps = {
  offline?: boolean; book: VocabularyBook; state: VocabularyState; onBack: () => void; initialWordId?: string;
  onToggleFavorite: (word: VocabularyWord) => Promise<unknown> | unknown; onStart: (words: VocabularyWord[]) => void;
  stats?: VocabularyBookStats; order?: VocabularyStudyOrder; onOrderChange?: (value: VocabularyStudyOrder) => void;
  onReset?: () => Promise<unknown> | unknown;
  onSearchBack?: (dismiss?: () => void) => void;
};

export function VocabularyWordListView({offline = false, book, state, initialWordId, onBack, onToggleFavorite, onStart,
  stats, order, onOrderChange, onReset, onSearchBack}: ListProps) {
  const insets = useSafeAreaInsets();
  const wide = isWideLayout(useLayoutDimensions().width);
  const extensions = discoveryExtensions();
  const extras = useMemo(() => extensions.filter(word => word.bookId === book.id), [extensions, book.id]);
  const [extensionBook, setExtensionBook] = useState<VocabularyBook['id']>();
  const extended = Boolean(stats && extensionBook === book.id && extras.length);
  const [searching,setSearching] = useState(false);
  const [menu, setMenu] = useState<'settings' | 'order'>();
  const settingsButton = useRef<View>(null);
  const orderButton = useRef<View>(null);
  const [focusId,setFocusId] = useState(initialWordId);
  const [query,setQuery] = useState(() => book.words.find(word => word.id === initialWordId)?.word ?? '');
  const [statuses,setStatuses] = useState<VocabularyWordStatus[]>([]);
  const [favoritesOnly,setFavoritesOnly] = useState(false);
  const [expanded,setExpanded] = useState(initialWordId);
  const [lookup, setLookup] = useState<SelectedWord>();
  const showLookup = (selection: SelectedWord) => {
    void stopVocabularySpeech();
    setLookup(selection);
  };
  const list = useRef<FlatList<VocabularyWord>>(null);
  const dismissSearch = useCallback(() => {
    Keyboard.dismiss();
    setFocusId(undefined);
    setQuery('');
    setSearching(false);
    list.current?.scrollToOffset({offset:0,animated:false});
  }, []);
  const switchList = useCallback((target?: VocabularyBook['id']) => {
    setExtensionBook(target);
    setExpanded(undefined);
    setStatuses([]);
    setFavoritesOnly(false);
    dismissSearch();
  }, [dismissSearch]);
  useEffect(() => {
    if ((!searching && !extended) || !onSearchBack) return;
    onSearchBack(searching ? dismissSearch : () => switchList());
    return () => onSearchBack();
  }, [searching, extended, dismissSearch, switchList, onSearchBack]);
  const clearFilters = () => {
    setStatuses([]);
    setFavoritesOnly(false);
    dismissSearch();
  };
  const ordered = useMemo(() => {
    if (!order) return book.words;
    // Keep the same visible order while expanding, filtering or toggling a favorite.
    return orderVocabularyWords(book.words, order);
  }, [book.words, order]);
  const scope = extended ? extras : ordered;
  const visible = useMemo(() => filterVocabularyWords(focusId ? scope.filter(word => word.id === focusId) : scope,
    state, { statuses, favoritesOnly, query }), [scope, focusId, state, statuses, favoritesOnly, query]);
  const filtered = statuses.length > 0 || favoritesOnly || Boolean(query.trim());
  const needle = searching ? query.trim().toLocaleLowerCase() : '';
  const selected = (key: typeof filters[number]) => key === 'all'
    ? !statuses.length && (!extended || !favoritesOnly)
    : key === 'favorite' ? favoritesOnly : statuses.includes(key);
  const toggleFilter = (key: typeof filters[number]) => {
    if (key === 'all' && extended) setFavoritesOnly(false);
    else if (key === 'all') setStatuses([]);
    else if (key === 'favorite') setFavoritesOnly(value => !value);
    else setStatuses(value => toggleVocabularyStatus(value, key));
  };
  const confirmReset = () => Alert.alert('重新学习这本词书？', '会把本词书的学习状态恢复为“未学”，收藏不会删除。', [
    { text: '取消', style: 'cancel' },
    { text: '确认重置', style: 'destructive', onPress: () => { void onReset?.(); } },
  ]);
  const distribution = stats && [
    { title:'认识', value:stats.known, statuses:['known'] },
    { title:'模糊', value:stats.vague, statuses:['vague'] },
    { title:'忘记/记错', value:stats.forgot + stats.wrong, statuses:['forgot','wrong'] },
    { title:'收藏', value:stats.favorite, statuses:[] },
  ] as {title:string; value:number; statuses:VocabularyWordStatus[]}[];
  const activeCell = distribution?.findIndex(item => item.statuses.length
    ? !favoritesOnly && statuses.length === item.statuses.length && statuses.every(s => item.statuses.includes(s))
    : favoritesOnly && !statuses.length);
  const art = bookArtwork[book.id];
  const ratio = stats?.total ? stats.learned / stats.total : 0;
  const top = <TopBar title={stats && !extended ? '' : book.name} onBack={extended ? () => switchList() : onBack} right={stats && !extended
    ? <View ref={settingsButton} collapsable={false}>
      <CatalogAction label="词书设置" active={menu === 'settings'} onPress={() => setMenu('settings')}>
        <View style={styles.inline}>{[0,1,2].map(id => <View key={id} style={styles.dot} />)}</View>
      </CatalogAction>
    </View> : <OfflineBadge offline={offline} />} />;
  const header = <View style={styles.listHead}>
    {stats && distribution && !searching && !extended && <View style={styles.overview}>
      <View style={styles.hero}>
        <Artwork id={art.id} style={[styles.cover, wide && styles.wideCover]} />
        <View style={styles.copy}>
          <View style={styles.between}><AppText style={styles.kicker}>{art.tag}词书 · {stats.total} 词</AppText><OfflineBadge offline={offline} /></View>
          <AppText style={styles.name}>{book.name}</AppText>
          <AppText style={styles.description}>{vocabularyBookDescription(book)}</AppText>
          <View style={styles.between}><AppText style={styles.meta}>已学 {stats.learned} / {stats.total} 词</AppText>
            <AppText style={styles.pct}>{Math.round(ratio*100)}%</AppText></View>
          <VocabularyProgress value={ratio} />
        </View>
      </View>
      <Button style={styles.cta} leading={<Play size={14} color="#fff" fill="#fff" />}
        disabled={!book.words.length} onPress={() => onStart(book.words)}>{stats.learned ? '继续学习' : '开始学习'}</Button>
      <View style={styles.distribution}>
        <View style={styles.between}>
          <AppText style={styles.widgetTitle}>掌握分布</AppText>
          {order && <Pressable ref={orderButton} hitSlop={8} accessibilityRole="button" accessibilityLabel="切换学习顺序" style={styles.orderTrigger} onPress={()=>setMenu('order')}>
            <AppText style={styles.kicker}>{orders[order]}</AppText><ChevronDown size={13} color="#007aff" />
          </Pressable>}
        </View>
        <View style={styles.cells}>
          {distribution.map((item,index) => {
            const active = activeCell === index;
            return <Pressable accessibilityRole="button" accessibilityLabel={item.title + ' ' + item.value} accessibilityState={{selected:active}}
              key={item.title} style={[styles.cell, active && styles.on]} onPress={() => {
                setStatuses(active ? [] : item.statuses); setFavoritesOnly(!active && !item.statuses.length);
              }}>
              {!!index && !active && activeCell !== index - 1 && <View style={styles.cellRule} />}
              <AppText style={[styles.stat,active && styles.selected]}>{item.value}</AppText>
              <AppText style={[styles.statName,active && styles.selected]}>{item.title}</AppText>
            </Pressable>;
          })}
        </View>
      </View>
    </View>}
    {!searching && <View style={[styles.between,styles.listSection]}>
      <View style={styles.sectionLabel}><AppText accessibilityRole="header" style={styles.title}>{extended ? '精读与精听拓展' : '词表'}</AppText>
        <AppText style={styles.meta}>{filtered ? '筛选' : '共'} {visible.length} 词</AppText></View>
      {stats && !extended && extras.length > 0 && !filtered && <Pressable accessibilityRole="button" accessibilityLabel="精读与精听拓展"
        accessibilityValue={{ text: extras.length + ' 词，不计入学习进度' }}
        style={[styles.mini, styles.extensionButton]} onPress={() => switchList(book.id)}>
        <AppText style={[styles.kicker,{flexShrink:1}]}>精读与精听拓展 · {extras.length}</AppText><ChevronRight color="#007aff" size={13} />
      </Pressable>}
      {stats && !extended && filtered && !!visible.length && <Pressable accessibilityRole="button" style={styles.mini} onPress={()=>onStart([...visible])}>
        <Play color="#007aff" fill="#007aff" size={11} /><AppText style={styles.kicker}>学习这 {visible.length} 词</AppText>
      </Pressable>}
    </View>}
    {extended && !searching && <AppText style={[styles.description,styles.extensionNote]}>
      {offline ? '拓展词不计入学习进度，部分发音需联网。' : '拓展词可以查阅和收藏，不计入学习进度。'}
    </AppText>}
    <View style={styles.search}>
      <CatalogSearch title={extended ? '拓展词' : book.name} value={query} onChange={text => {setFocusId(undefined);setQuery(text);}}
        active={searching} onActive={active => {setSearching(active);list.current?.scrollToOffset({offset:0,animated:false});}} />
    </View>
    <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
      {(extended ? ['all', 'favorite'] as const : filters).map(key => <Pressable accessibilityLabel={'筛选' + captions[key]} key={key} accessibilityRole="checkbox"
        accessibilityState={{checked:selected(key)}} onPress={()=>toggleFilter(key)} style={[styles.filter, selected(key) && styles.filterActive]}>
        <AppText style={[styles.filterText, selected(key) && styles.white]}>{captions[key]}</AppText>
      </Pressable>)}
    </ScrollView>
  </View>;
  return <Screen keyboard contentStyle={styles.zero} header={searching ? undefined : top}>
    <FlatList ref={list} style={styles.list} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}
      data={visible} keyExtractor={word=>word.id} ListHeaderComponent={header}
      ListEmptyComponent={<EmptyState compact icon={Search} title={filtered ? '没有符合条件的单词' : '暂无单词'}
        actionLabel={filtered ? '清除筛选' : undefined} onAction={filtered ? clearFilters : undefined} />}
      renderItem={({item:word}) => {
        const open = expanded === word.id;
        const status = extended ? undefined : progressFor(word.id,state).status;
        const favorite = isWordFavorite(vocabularyFavoriteReference(word),state);
        const examples = originalExamplesFor(word);
        const contains = (text: string) => text.toLocaleLowerCase().includes(needle);
        const exampleHit = needle && !contains(word.word) && !contains(word.meaning)
          ? examples.find(row => contains(row.text) || contains(row.translation)) : undefined;
        const example = exampleHit ?? examples[0];
        const snippet = exampleHit && (contains(exampleHit.text) ? exampleHit.text : exampleHit.translation);
        return <View style={styles.row}>
          <View style={styles.inline}>
            <Pressable accessibilityRole="button" accessibilityLabel={(open?'收起':'展开')+word.word}
              accessibilityState={{expanded:open}} onPress={()=>setExpanded(open ? undefined : word.id)} style={styles.wordMain}>
              <View style={styles.copy}>
                <View style={styles.inline}>
                  <AppText style={styles.word}>{searchText(word.word, needle, true)}</AppText>
                  <View style={[styles.pill,{backgroundColor:status ? statusColors[status]+'16' : 'rgba(0,122,255,.1)'}]}>
                    <AppText style={styles.pillText} color={status ? statusColors[status] : '#007aff'}>{status ? labels[status] : '拓展'}</AppText>
                  </View>
                </View>
                <AppText style={styles.description} numberOfLines={1}>{searchText(word.meaning, needle)}</AppText>
                {snippet && <AppText style={styles.description} numberOfLines={1}>{searchText(snippet, needle)}</AppText>}
              </View>
              <ChevronDown size={15} color="#c7c7cc" style={{transform:[{rotate:open?'180deg':'0deg'}]}} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={favorite?'取消收藏':'收藏单词'} hitSlop={4} onPress={()=>void onToggleFavorite(word)} style={styles.star}>
              <Star size={17} color={favorite?'#e08e00':'#c7c7cc'} fill={favorite?'#e08e00':'transparent'} />
            </Pressable>
          </View>
          {open && <View style={styles.drawer}>
            <View style={styles.between}>
              <Pressable accessibilityRole="button" accessibilityLabel={'播放'+word.word+(example?'及原文例句':'发音')}
                style={styles.mini} onPress={()=>void speakVocabularyWithFeedback(word.pronunciationText ?? word.word,example?.text)}>
                <Volume2 color="#007aff" size={15} /><AppText style={styles.kicker}>播放发音</AppText>
              </Pressable>
              <VocabularyFrequency word={word} compact />
            </View>
            <AppText style={styles.word}>{word.meaning}</AppText>
            <VocabularyLearningDetails word={word} onLookup={showLookup} />
            <Pressable accessibilityRole="button" accessibilityLabel={'查看 ' + word.word + ' 释义'} style={styles.mini}
              onPress={() => showLookup({ word: word.word, sentence: example?.text ?? '', translation: example?.translation })}>
              <AppText style={styles.kicker}>更多释义</AppText><ChevronRight size={13} color="#007aff" />
            </Pressable>
          </View>}
        </View>;
      }} />
    {!extended && (!stats || (searching && filtered)) && <View style={[styles.dock,{paddingBottom:Math.max(16,insets.bottom)}]}>
      <Button style={styles.cta} disabled={!visible.length} onPress={() => onStart([...visible])}>学习当前 {visible.length} 词</Button>
    </View>}
    {lookup && <WordLookup {...lookup} source="vocabulary" vocabularyWord={book.words.find(item => item.word === lookup.word)}
      onClose={() => setLookup(undefined)} />}
    {menu && onOrderChange && order && <VocabularyOrderSelector anchor={menu === 'settings' ? settingsButton : orderButton}
      value={order} onChange={onOrderChange} onClose={()=>setMenu(undefined)} onReset={confirmReset} />}
  </Screen>;
}

const styles = StyleSheet.create({
  zero:{paddingHorizontal:0,backgroundColor:'#fff'},
  match:{color:'#007aff',fontWeight:'600'},
  page:{alignSelf:'center',width:'100%',maxWidth:776,paddingHorizontal:18,paddingTop:6,paddingBottom:38,gap:26},
  title:{fontSize:21,lineHeight:28,letterSpacing:-.42,fontWeight:'700'},
  group:{gap:10},
  bookHeading:{marginBottom:10},
  assessment:{flexDirection:'row',alignItems:'center',backgroundColor:'#f5f5f7',borderRadius:20,gap:13,padding:15},
  copy:{flex:1,minWidth:0,gap:4},
  word:{fontSize:16.5,lineHeight:21,fontWeight:'600',letterSpacing:-.25,flexShrink:1},
  meta:{fontSize:13,lineHeight:18,fontWeight:'500',color:'#8e8e93'},
  dot:{width:3.5,height:3.5,borderRadius:2,backgroundColor:'#1d1d1f'},
  inline:{flexDirection:'row',alignItems:'center',gap:4},
  between:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},
  list:{alignSelf:'center',width:'100%',maxWidth:776},
  content:{paddingHorizontal:18,paddingBottom:44},
  listSection:{minHeight:30,flexWrap:'wrap'},
  extensionButton:{minHeight:44,maxWidth:'100%',borderRadius:22},
  extensionNote:{backgroundColor:colors.secondary,padding:10,borderRadius:10,marginTop:8},
  sectionLabel:{flexDirection:'row',alignItems:'baseline',gap:8,flexWrap:'wrap'},
  listHead:{gap:11,paddingTop:6,paddingBottom:8},
  overview:{gap:18,paddingBottom:11},
  hero:{flexDirection:'row',alignItems:'center',gap:18,paddingVertical:2},
  cover:{width:96,height:122,borderRadius:18,backgroundColor:'#dfe8ef',boxShadow:'0 12px 28px rgba(15,23,42,.14)'},
  wideCover:{width:112,height:142},
  kicker:{fontSize:12.5,lineHeight:18,color:'#007aff',fontWeight:'600'},
  name:{fontSize:24,lineHeight:29,letterSpacing:-.6,fontWeight:'700'},
  description:{fontSize:13.5,lineHeight:19.5,color:'#6e6e73'},
  pct:{fontSize:13,lineHeight:18,fontWeight:'600'},
  cta:{minHeight:48,borderRadius:14,backgroundColor:'#007aff',borderColor:'#007aff'},
  distribution:{backgroundColor:'#f5f5f7',borderRadius:20,padding:14,paddingBottom:12,gap:11},
  widgetTitle:{fontWeight:'600',fontSize:13,lineHeight:18,color:'#6e6e73'},
  orderTrigger:{flexDirection:'row',alignItems:'center',gap:3,paddingVertical:2,paddingHorizontal:6,borderRadius:12},
  cells:{flexDirection:'row'},
  cellRule:{position:'absolute',left:0,top:'20%',bottom:'20%',width:0.5,backgroundColor:'rgba(60,60,67,.14)'},
  cell:{paddingHorizontal:4,alignItems:'center',flex:1,borderRadius:12,paddingVertical:7,gap:3},
  on:{backgroundColor:'rgba(0,122,255,.11)'},
  stat:{fontSize:19,lineHeight:23,fontWeight:'700',fontVariant:['tabular-nums']},
  statName:{fontSize:11.5,lineHeight:15,fontWeight:'500',color:'#6e6e73'},
  selected:{color:'#007aff'},
  search:{marginHorizontal:-18,marginBottom:-10},
  filters:{gap:7,paddingVertical:1,flexDirection:'row'},
  filter:{minHeight:31,paddingHorizontal:13,borderRadius:999,backgroundColor:'#f5f5f7',justifyContent:'center'},
  filterActive:{backgroundColor:'#007aff'},
  filterText:{color:'#3a3a3c',fontSize:13,fontWeight:'600'},
  white:{color:'#fff'},
  mini:{gap:5,flexDirection:'row',alignItems:'center',backgroundColor:'rgba(0,122,255,.1)',paddingHorizontal:12,minHeight:32,borderRadius:999},
  row:{borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'rgba(60,60,67,.12)'},
  wordMain:{flex:1,paddingVertical:13,gap:10,paddingRight:4,flexDirection:'row',alignItems:'center'},
  pill:{borderRadius:6,paddingHorizontal:6,paddingVertical:2},
  pillText:{fontSize:11,lineHeight:15,fontWeight:'600'},
  star:{width:38,height:38,alignItems:'center',justifyContent:'center'},
  drawer:{gap:10,paddingBottom:16},
  dock:{alignSelf:'center',width:'100%',maxWidth:776,paddingHorizontal:18,paddingTop:12},
});
