import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { Check, RotateCcw } from '@/components/ui/icons';
import type { VocabularyStudyOrder } from '../study-order';

export const orders = { frequency:'按考频', alphabetical:'按字母', random:'乱序' } as const;

export function VocabularyOrderSelector({ value, onChange, onClose, onReset }: {
  value: VocabularyStudyOrder; onChange: (order: VocabularyStudyOrder) => void; onClose: () => void; onReset: () => void;
}) {
  return <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={onClose}>
    <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="关闭菜单" onPress={onClose} />
    <View pointerEvents="box-none" style={styles.anchor}>
      <View style={styles.menu}>
        <AppText style={styles.title}>学习顺序</AppText>
        {(Object.keys(orders) as VocabularyStudyOrder[]).map(order => <Pressable
          accessibilityRole="radio" accessibilityState={{ checked: value === order }} accessibilityLabel={orders[order]}
          key={order} onPress={() => { onChange(order); onClose(); }} style={styles.row}>
          <View style={styles.check}>{order === value && <Check size={16} />}</View>
          <AppText style={styles.label}>{orders[order]}</AppText>
        </Pressable>)}
        <View style={styles.line} />
        <Pressable accessibilityRole="button" onPress={() => { onClose(); onReset(); }} style={styles.row}>
          <RotateCcw size={16} color="#ff3b30" /><AppText color="#ff3b30" style={styles.label}>重新学习这本词书</AppText>
        </Pressable>
      </View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  anchor:{position:'absolute', top:54, width:'100%', maxWidth:776, alignSelf:'center', alignItems:'flex-end', paddingHorizontal:14},
  menu:{backgroundColor:'rgba(255,255,255,.98)', borderRadius:22, padding:6, minWidth:196, boxShadow:'0 20px 54px rgba(15,23,42,.16), 0 4px 14px rgba(15,23,42,.07), 0 0 0 0.5px rgba(60,60,67,.09)'},
  title:{fontSize:12.5, fontWeight:'500', color:'#8e8e93', marginHorizontal:12, marginTop:4},
  label:{fontSize:15, lineHeight:20},
  row:{minHeight:44, gap:10, flexDirection:'row', alignItems:'center', paddingHorizontal:12},
  check:{width:16}, line:{height:StyleSheet.hairlineWidth, backgroundColor:'rgba(60,60,67,.14)'},
});
