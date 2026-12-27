import { useMemo, useState } from 'react';
import { X } from '@/components/ui/icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, BottomSheet } from '@/components/ui';
import { colors, radii } from '@/theme';

const numberSize = 48;
const rowGap = 14;
export const answerCardWebGridStyle = { justifyContent: 'flex-start', maxWidth: '100%' } as const;
export const answerCardWebNumberStyle = { maxWidth: 48 } as const;
type Props = {
  visible: boolean; total: number; current: number; marked: Set<number>;
  results?: readonly ('correct' | 'incorrect' | undefined)[];
  tagColors?: readonly (readonly string[])[]; highlightColors?: readonly (readonly string[])[];
  markedLabel?: string; unmarkedLabel?: string;
  onSelect: (index: number) => void; onClose: () => void;
};
export function AnswerCardSheet(props: Props) {
  const { visible, total, current, marked, results, tagColors, highlightColors, onSelect, onClose } = props;
  const [gridTop, setGridTop] = useState(0);
  const learned = visible ? Array.from(marked).filter(index => index >= 0 && index < total).length : 0;
  // Measuring the header updates gridTop on open. Reuse the grid across
  // that layout update, but recreate it when any answer or marker changes.
  const cells = useMemo(() => Array.from({ length: visible ? total : 0 }, (_, index) => {
    const studied = marked.has(index), selected = current === index;
    const result = results?.[index];
    const resultColor = result === 'correct' ? colors.answerCorrect : result === 'incorrect' ? colors.destructive : undefined;
    const tags = [...new Set(tagColors?.[index] ?? [])], highlights = [...new Set(highlightColors?.[index] ?? [])];
    return <View key={index} style={styles.cell}><Pressable accessibilityRole="button" accessibilityLabel={`第 ${index + 1} 题`} accessibilityState={{ selected }} accessibilityHint={`${result === 'correct' ? '答对' : result === 'incorrect' ? '答错' : studied ? '已学习' : '未学习'}${tags.length ? `，${tags.length} 种标签` : ''}${highlights.length ? `，${highlights.length} 种高亮` : ''}`} onPress={() => onSelect(index)} style={({ pressed }) => [styles.number, studied && styles.learned, result === 'correct' && styles.correct, result === 'incorrect' && styles.incorrect, selected && styles.current, pressed && styles.pressed]}>
      <AppText color={selected ? colors.primary : resultColor ?? (studied ? colors.primary : colors.foreground)} style={[styles.numberText, selected && styles.currentText]}>{index + 1}</AppText>
      {tags.length ? <View pointerEvents="none" style={styles.tags}>{tags.slice(0, 4).map((color, i) => <View key={color} style={[styles.dot, { backgroundColor: color, zIndex: 5 - i }, i > 0 && styles.dotOverlap]} />)}</View> : null}
      {highlights.length ? <View pointerEvents="none" style={styles.highlights}>{highlights.slice(0, 3).map((color, i) => <View key={color} style={[styles.line, { backgroundColor: color, zIndex: 4 - i }, i > 0 && styles.lineOverlap]} />)}</View> : null}
    </Pressable></View>;
  }), [visible, total, marked, current, results, tagColors, highlightColors, onSelect]);
  return <BottomSheet dismissOnHandleDrag initialScrollY={current >= 10 ? gridTop + Math.max(0, Math.floor(current / 5) - 2) * (numberSize + rowGap) : 0} accessibilityLabel="答题卡" visible={visible} onClose={onClose}>
    <View style={styles.header}><AppText variant="sectionTitle">答题卡</AppText><Pressable accessibilityLabel="关闭答题卡" hitSlop={6} accessibilityRole="button" onPress={onClose} style={styles.close}><X size={20} color={colors.foreground} /></Pressable></View>
    <View style={styles.stats}><AppText style={styles.stat}>共 {total} 题</AppText><AppText style={styles.stat}>已学习 {learned}</AppText><AppText style={styles.stat}>未学习 {total - learned}</AppText></View>
    <View style={styles.legend}><Legend label="当前" current />{results ? <><Legend label="答对" result="correct" /><Legend label="答错" result="incorrect" /></> : null}<Legend label="已学习" learned /><Legend label="未学习" /></View>
    <View onLayout={({ nativeEvent }) => setGridTop(nativeEvent.layout.y)} style={styles.grid}>{cells}</View>
  </BottomSheet>;
}
function Legend({ label, current, learned, result }: { label: string; current?: boolean; learned?: boolean; result?: 'correct' | 'incorrect' }) {
  return <View style={styles.legendItem}><View style={[styles.legendDot, learned && styles.learned, result === 'correct' && styles.correct, result === 'incorrect' && styles.incorrect, current && styles.current]} /><AppText style={styles.legendText}>{label}</AppText></View>;
}
const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, close: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', backgroundColor: '#efeff4', borderRadius: 17 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', marginVertical: 13 },
  stat: { fontSize: 14, lineHeight: 19, fontVariant: ['tabular-nums'], color: '#3a3a3c' },
  legend: { flexDirection: 'row', gap: 14, flexWrap: 'wrap', marginBottom: 13 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendText: { fontSize: 12.5, lineHeight: 17, color: colors.mutedForeground },
  legendDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: 'rgba(60,60,67,0.18)', backgroundColor: colors.card },
  grid: { flexDirection: 'row', flexWrap: 'wrap', width: '100%', alignSelf: 'center', paddingVertical: 6, rowGap },
  cell: { width: '20%', alignItems: 'center' },
  number: { width: numberSize, height: numberSize, borderRadius: radii.full, borderWidth: 1, borderColor: 'rgba(60,60,67,0.08)', backgroundColor: '#f5f5f7', alignItems: 'center', justifyContent: 'center' },
  learned: { backgroundColor: 'rgba(0,122,255,0.12)', borderColor: 'transparent' },
  current: { borderWidth: 2, borderColor: colors.primary },
  numberText: { fontSize: 14.5, fontWeight: '500', lineHeight: 20, fontVariant: ['tabular-nums'], textAlign: 'center' },
  currentText: { fontWeight: '700' },
  correct: { backgroundColor: colors.answerCorrectBackground, borderColor: colors.answerCorrectBorder },
  incorrect: { backgroundColor: '#ffefef', borderColor: 'rgba(215,0,21,0.35)' },
  tags: { position: 'absolute', right: -2, top: -3, flexDirection: 'row' }, dot: { height: 13, width: 13, borderRadius: radii.full, borderWidth: 2, borderColor: colors.card }, dotOverlap: { marginLeft: -5 },
  highlights: { position: 'absolute', right: -2, bottom: 2, flexDirection: 'row', alignItems: 'center' }, line: { height: 6, width: 15, borderRadius: radii.full, borderWidth: 1, borderColor: colors.card }, lineOverlap: { marginLeft: -6 }, pressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },
});
