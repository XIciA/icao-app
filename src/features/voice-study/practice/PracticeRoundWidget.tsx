import { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet } from 'react-native';
import { AppText } from '@/components/ui';
import { ClipboardList } from '@/components/ui/icons';
import { colors, radii, shadows, spacing } from '@/theme';

/** Presentation only: moving this control never changes the call or the report. */
export function PracticeRoundWidget({ width, height, done, total, onPress }: {
  width: number; height: number; done: number; total: number; onPress: () => void;
}) {
  const [size, setSize] = useState({ width: 160, height: 44 });
  const position = useRef(new Animated.ValueXY({ x: 0, y: 100 })).current;
  const point = useRef({ x: 0, y: 100 });
  const start = useRef(point.current);
  const bounds = useRef({ width, height, size }); bounds.current = { width, height, size };
  const dragged = useRef(false);
  const open = useRef(onPress); open.current = onPress;
  const clamp = (x: number, y: number) => {
    const b = bounds.current;
    return { x: Math.max(0, Math.min(x, b.width - b.size.width)), y: Math.max(100, Math.min(y, b.height - b.size.height - 150)) };
  };
  useEffect(() => {
    point.current = clamp(width - size.width, point.current.y);
    position.setValue(point.current);
  }, [width, height, size.width, size.height, position]);
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponderCapture: () => true,
    onPanResponderGrant: () => { dragged.current = false; start.current = point.current; },
    onPanResponderMove: (_, g) => { if (Math.abs(g.dx) + Math.abs(g.dy) > 7) dragged.current = true; point.current = clamp(start.current.x + g.dx, start.current.y + g.dy); position.setValue(point.current); },
    onPanResponderRelease: (_, g) => {
      if (!dragged.current && Math.abs(g.dx) + Math.abs(g.dy) <= 7) { open.current(); return; }
      dragged.current = true;
      point.current = clamp(start.current.x + g.dx, start.current.y + g.dy);
      const b = bounds.current;
      point.current = clamp(point.current.x + b.size.width / 2 < b.width / 2 ? 0 : b.width - b.size.width, point.current.y);
      position.setValue(point.current);
    },
    onPanResponderTerminate: () => { position.setValue(point.current); },
  })).current;
  return <Animated.View {...pan.panHandlers} style={[s.position, { transform: position.getTranslateTransform() }]} onLayout={e => setSize(e.nativeEvent.layout)}>
    <Pressable accessibilityRole="button" accessibilityLabel={`本轮记录，已练 ${done} 题，共 ${total} 题`} accessibilityHint="轻点打开，拖动可移动位置" style={s.button}
      onPressIn={() => { dragged.current = false; }} onPress={() => { if (!dragged.current) onPress(); }}>
      <ClipboardList size={17} color={colors.primary} />
      <AppText variant="caption">{total ? `本轮 · 已练 ${done}/${total} 题` : '本轮 · 未选题'}</AppText>
    </Pressable>
  </Animated.View>;
}
const s = StyleSheet.create({
  position: { position: 'absolute', left: 0, top: 0, zIndex: 5, maxWidth: '90%' },
  button: { flexDirection: 'row', gap: spacing[2], alignItems: 'center', paddingHorizontal: spacing[4], minHeight: 44, paddingVertical: spacing[2], borderRadius: radii.full, backgroundColor: colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, ...shadows.floating },
});
