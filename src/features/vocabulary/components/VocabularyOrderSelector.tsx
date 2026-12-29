import { type RefObject, useLayoutEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppModal } from '@/components/platform/AppModal';
import { AppText } from '@/components/ui';
import { Check, RotateCcw } from '@/components/ui/icons';
import type { VocabularyStudyOrder } from '../study-order';

export const orders = { frequency:'按考频', alphabetical:'按字母', random:'乱序' } as const;

export function VocabularyOrderSelector({ anchor, value, onChange, onClose, onReset }: {
  anchor: RefObject<View | null>;
  value: VocabularyStudyOrder; onChange: (order: VocabularyStudyOrder) => void; onClose: () => void; onReset: () => void;
}) {
  const { width, height } = useLayoutDimensions();
  const insets = useSafeAreaInsets();
  const [button, setButton] = useState<{ right: number; top: number; bottom: number }>();
  useLayoutEffect(() => {
    let current = true;
    anchor.current?.measureInWindow((x, y, w, h) => {
      if (current && w > 0 && h > 0) setButton({ right: width - x - w, top: y, bottom: y + h });
    });
    return () => { current = false; };
  }, [anchor, width, height]);
  const right = Math.max(insets.right + 8, Math.min(button?.right ?? 14, width - insets.left - 204));
  const top = Math.max(insets.top + 8, (button?.bottom ?? insets.top + 48) + 6);
  const below = height - top - insets.bottom - 8;
  const above = (button?.top ?? 0) - insets.top - 14;
  const position = button && below < 225 && above > below
    ? { right, bottom: height - button.top + 6, maxHeight: above }
    : { right, top, maxHeight: Math.max(0, below) };
  return <AppModal transparent visible onRequestClose={onClose} animationType="none">
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={onClose}>
    <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="关闭菜单" onPress={onClose} />
    <View style={[styles.menu, position]} testID="vocabulary-order-menu">
      <ScrollView keyboardShouldPersistTaps="handled">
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
      </ScrollView>
    </View>
    </View>
  </AppModal>;
}

const styles = StyleSheet.create({
  menu:{position:'absolute', backgroundColor:'rgba(255,255,255,.98)', borderRadius:22, padding:6, width:196, boxShadow:'0 20px 54px rgba(15,23,42,.16), 0 4px 14px rgba(15,23,42,.07), 0 0 0 0.5px rgba(60,60,67,.09)'},
  title:{fontSize:12.5, fontWeight:'500', color:'#8e8e93', marginHorizontal:12, marginTop:4},
  label:{fontSize:15, lineHeight:20},
  row:{minHeight:44, gap:10, flexDirection:'row', alignItems:'center', paddingHorizontal:12},
  check:{width:16}, line:{height:StyleSheet.hairlineWidth, backgroundColor:'rgba(60,60,67,.14)'},
});
