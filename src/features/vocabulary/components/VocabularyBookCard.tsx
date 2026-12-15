import { Pressable, StyleSheet, View } from 'react-native';
import { Play } from '@/components/ui/icons';
import { AppText } from '@/components/ui';
import { Artwork } from '@/components/visual/Artwork';
import { vocabularyBookDescription } from '../book-description';
import type { VocabularyBook, VocabularyBookStats } from '../types';

export const bookArtwork = {
  preview: { id: 'vocab-preview', tag: '入门' },
  icao4: { id: 'vocab-level4', tag: '核心' },
  icao5: { id: 'vocab-level5', tag: '进阶' },
  'question-bank-core': { id: 'vocab-preview', tag: '高频' },
};

export function VocabularyBookCard({ book, stats, onStudy, onDetail, first }: {
  book: VocabularyBook; stats: VocabularyBookStats; first: boolean; onStudy: () => void; onDetail: () => void;
}) {
  const art = bookArtwork[book.id];
  const pct = stats.total ? Math.round(stats.learned * 100 / stats.total) : 0;
  return <View style={styles.card}>
    {!first && <View style={styles.rule} />}
    <Pressable accessibilityLabel={'查看' + book.name + '详情'} accessibilityRole="button" onPress={onDetail}
      style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
      <View style={styles.photo}>
        <Artwork id={art.id} style={{width:'100%',height:'100%'}} />
        <View style={styles.badge}><AppText style={styles.count}>{stats.total} 词</AppText></View>
      </View>
      <View style={styles.body}>
        <View style={styles.heading}><AppText style={styles.title}>{book.name}</AppText><AppText style={styles.tag}>{art.tag}</AppText></View>
        <AppText numberOfLines={1} style={styles.description}>{vocabularyBookDescription(book)}</AppText>
        <AppText style={styles.meta}>{stats.learned ? '已学 ' + stats.learned + ' / ' + stats.total + ' 词 · ' + pct + '%' : '共 ' + stats.total + ' 词 · 尚未开始'}</AppText>
      </View>
    </Pressable>
    <Pressable hitSlop={6} accessibilityLabel={'直接开始学习' + book.name} accessibilityRole="button"
      disabled={!book.words.length} onPress={onStudy} style={({ pressed }) => [styles.play, pressed && styles.pressed]}>
      <Play size={13} color="#007aff" />
    </Pressable>
  </View>;
}

const styles = StyleSheet.create({
  card: { flexDirection:'row', alignItems:'center', gap:10 },
  rule: { position:'absolute', left:122, right:0, top:0, height:StyleSheet.hairlineWidth, backgroundColor:'rgba(60,60,67,.12)' },
  main: { flex:1, flexDirection:'row', alignItems:'center', gap:14, paddingVertical:12 },
  pressed: { opacity:.72 },
  photo: { width:108, height:64, backgroundColor:'#dfe8ef', borderRadius:10, overflow:'hidden', boxShadow:'0 1px 5px rgba(15,23,42,.08)' },
  badge: { position:'absolute', bottom:5, right:5, paddingHorizontal:6, paddingVertical:2, borderRadius:5, backgroundColor:'rgba(0,0,0,.66)' },
  count: { fontSize:10.5, lineHeight:13, fontWeight:'600', color:'#fff' },
  body: { flex:1, minWidth:0, gap:3 },
  heading: { flexDirection:'row', alignItems:'baseline', gap:7 },
  title: { fontSize:16.5, lineHeight:21.5, fontWeight:'600', letterSpacing:-.25, flexShrink:1 },
  tag: { fontWeight:'500', color:'#8e8e93', fontSize:12, lineHeight:16 },
  description: { color:'#6e6e73', fontSize:13, lineHeight:17.5 },
  meta: { color:'#8e8e93', fontSize:12.5, lineHeight:16.5, fontVariant:['tabular-nums'] },
  play: { width:34, height:34, paddingLeft:1.5, alignItems:'center', justifyContent:'center', backgroundColor:'rgba(0,122,255,.10)',borderRadius:17 },
});
