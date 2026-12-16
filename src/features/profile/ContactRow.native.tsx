import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { AppText } from '@/components/ui';
import { Copy } from '@/components/ui/icons';

export function ContactRow({ showDivider = false }: { showDivider?: boolean } = {}) {
  const [feedback, setFeedback] = useState('');
  const pending = useRef(false);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; clearTimeout(timer.current); };
  }, []);
  async function copy() {
    if (pending.current) return;
    pending.current = true;
    try {
      const copied = await Clipboard.setStringAsync('15739508390');
      if (mounted.current) setFeedback(copied ? '已复制' : '复制失败，请重试');
    } catch {
      if (mounted.current) setFeedback('复制失败，请重试');
    } finally {
      pending.current = false;
      if (mounted.current) {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setFeedback(''), 3000);
      }
    }
  }
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="联系我们，复制手机号15739508390" onPress={() => { void copy(); }} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {showDivider && <View style={styles.divider} />}
      <AppText style={styles.label}>联系我们</AppText>
      <AppText numberOfLines={1} style={styles.number}>157 3950 8390</AppText>
      <Copy color="#8e8e93" size={15} />
    </Pressable>
    {feedback ? <AppText accessibilityLiveRegion="polite" variant="caption" style={styles.feedback}>{feedback}</AppText> : null}
  </>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingVertical: 12, paddingHorizontal: 16 },
  divider: { position: 'absolute', top: 0, left: 16, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(60,60,67,0.12)' },
  label: { flex: 1, fontSize: 16, lineHeight: 21, fontWeight: '500' },
  number: { fontSize: 14, lineHeight: 19, color: '#8e8e93', flexShrink: 0, fontVariant: ['tabular-nums'] },
  pressed: { backgroundColor: 'rgba(60,60,67,0.05)' },
  feedback: { paddingHorizontal: 16, paddingBottom: 10, fontSize: 12.5, lineHeight: 17, color: '#6e6e73', textAlign: 'right' },
});
