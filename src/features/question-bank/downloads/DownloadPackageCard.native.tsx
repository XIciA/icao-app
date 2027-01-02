import { RecordIcon } from '@/components/visual/ServiceIcon';
import { useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';
import { AppText } from '@/components/ui';
import { Check, ChevronDown, ChevronUp, Trash2, type LucideIcon } from '@/components/ui/icons';
import { colors } from '@/theme';
import { fonts } from '@/theme/font-families';
import { downloadStatusColors } from './download-status-colors';

type Props = {
  title: string; tint?: string; first?: boolean; icon: LucideIcon; open: boolean; toggle(): void;
  status: string; completed: boolean; progress: number; size: string;
  scope: string; scopes: { value: string; label: string; shortLabel: string }[];
  rangeLocked: boolean; onScope(value: string): void;
  action: LucideIcon; actionLabel: string; actionDisabled?: boolean; onAction(): void;
  canDelete: boolean; onDelete(): void;
};
/** One measured template for question banks and vocabulary packages. */
export function DownloadPackageCard(props: Props) {
  const { width, height: viewportHeight, fontScale } = useLayoutDimensions();
  const anchor = useRef<View>(null);
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const selected = props.scopes.find(item => item.value === props.scope)!;
  const statusColors = props.status === '暂停失败' ? downloadStatusColors('下载失败') : downloadStatusColors(props.status);
  const Action = props.action;
  const small = width < 360;
  return <View style={styles.card}>
    {!props.first && <View style={[styles.separator, small && styles.smallSeparator]} />}
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: props.open }} onPress={props.toggle} style={({ pressed }) => [styles.heading, small && styles.smallHeading, pressed && styles.pressed]}>
      <RecordIcon icon={props.icon} color={props.tint ?? colors.primary} /><AppText variant="cardTitle" style={styles.title}>{props.title}</AppText>
      <View style={[styles.badge, { backgroundColor: statusColors.backgroundColor }]}><AppText variant="micro" style={[styles.status, { color: statusColors.color }]} accessibilityLiveRegion="polite">{props.status}</AppText></View>
      {props.open ? <ChevronUp size={16} strokeWidth={1.75} color="#c7c7cc" /> : <ChevronDown size={16} strokeWidth={1.75} color="#c7c7cc" />}
    </Pressable>
    {props.open ? <View style={styles.body}>
      <ScrollView horizontal scrollEnabled={fontScale > 1.2} showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.row, { gap: small ? 6 : 10, minWidth: fontScale > 1.2 ? 310 * fontScale : undefined }]}>
        <Pressable ref={anchor} accessibilityRole="button" accessibilityLabel={`选择下载范围：${selected.label}`} disabled={props.rangeLocked} onPress={event => {
          const point = event?.nativeEvent;
          const bottom = viewportHeight - props.scopes.length * 44 - 24;
          setMenu({ x: point ? point.pageX - point.locationX : 16, y: Math.min(point ? point.pageY - point.locationY + 44 : 150, bottom) });
          anchor.current?.measureInWindow((x, y, _width, height) => setMenu({ x, y: Math.min(y + height, bottom) }));
        }} style={[styles.scope, fontScale > 1.2 && { minWidth: 54 * fontScale }, props.rangeLocked && styles.scopeLocked]}><AppText variant="micro" style={styles.small}>{selected.shortLabel}</AppText><ChevronDown size={12} strokeWidth={1.75} color={colors.mutedForeground} /></Pressable>
        <View accessibilityRole="progressbar" accessibilityLabel={props.completed ? '下载完成' : '下载进度'} accessibilityValue={{ min: 0, max: 100, now: props.progress }} style={styles.progressGroup}>
          <View style={styles.track}>
            <View style={[styles.fill, props.completed && styles.fillComplete, { width: `${Math.max(0, Math.min(100, props.progress))}%` }]} />
          </View>
          {props.completed ? <Check size={16} strokeWidth={2} color={colors.successForeground} /> : <AppText variant="micro" style={[styles.small, styles.pct]} maxFontSizeMultiplier={1.15}>{props.progress}%</AppText>}
        </View>
        <AppText variant="micro" style={[styles.small, styles.size]}>{props.size}</AppText>
        <View style={styles.actions}>
          {props.completed ? <View style={styles.action} /> : <Pressable accessibilityRole="button" accessibilityLabel={props.actionLabel} disabled={props.actionDisabled} onPress={props.onAction} style={[styles.action, props.actionDisabled && styles.disabled]}><Action size={19} strokeWidth={1.75} color={colors.primary} /></Pressable>}
          <Pressable accessibilityRole="button" accessibilityLabel="删除下载" disabled={!props.canDelete} onPress={props.onDelete} style={[styles.action, !props.canDelete && styles.disabled]}><Trash2 size={19} strokeWidth={1.75} color={colors.destructive} /></Pressable>
        </View>
      </ScrollView>
    </View> : null}
    <Modal visible={Boolean(menu) && props.open && !props.rangeLocked} transparent animationType="none" onRequestClose={() => setMenu(undefined)}>
      <Pressable accessibilityLabel="关闭范围选择" style={StyleSheet.absoluteFill} onPress={() => setMenu(undefined)} />
      <View style={[styles.menu, { left: Math.max(8, Math.min(menu?.x ?? 0, width - 196)), top: Math.max(8, Math.min(menu?.y ?? 0, viewportHeight - props.scopes.length * 44 - 24)) }]}>
        {props.scopes.map(item => <Pressable key={item.value} accessibilityRole="radio" accessibilityState={{ checked: props.scope === item.value }} onPress={() => { props.onScope(item.value); setMenu(undefined); }} style={[styles.option, props.scope === item.value && { backgroundColor: colors.secondary }]}><AppText variant="micro" style={styles.small}>{item.label}</AppText>{props.scope === item.value ? <Check size={16} color={colors.primary} /> : null}</Pressable>)}
      </View>
    </Modal>
  </View>;
}
const styles = StyleSheet.create({
  card: { backgroundColor: colors.card },
  separator: { position: 'absolute', top: 0, left: 58, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(60, 60, 67, 0.12)' },
  smallSeparator: { left: 50 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 56, paddingVertical: 12 },
  smallHeading: { gap: 8, paddingHorizontal: 12, paddingVertical: 11 },
  pressed: { backgroundColor: 'rgba(60, 60, 67, 0.05)' },
  title: { flex: 1, fontSize: 15.5, fontWeight: '600', lineHeight: 21 },
  badge: { borderRadius: 999, paddingVertical: 3.5, paddingHorizontal: 8 },
  status: { fontFamily: fonts.sansRegular, fontSize: 12, lineHeight: 16, fontWeight: '500', color: colors.foreground, fontVariant: ['tabular-nums'] },
  small: { fontFamily: fonts.sansRegular, fontSize: 13, lineHeight: 18, color: colors.foreground, fontVariant: ['tabular-nums'] },
  body: { paddingHorizontal: 16, paddingBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44, flexGrow: 1 },
  scope: { minWidth: 54, height: 32, paddingHorizontal: 9, borderRadius: 999, backgroundColor: '#f2f2f7', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  scopeLocked: { opacity: 0.56 },
  progressGroup: { flex: 1, minWidth: 68, flexDirection: 'row', alignItems: 'center', gap: 7 },
  track: { flex: 1, height: 6, borderRadius: 999, backgroundColor: 'rgba(60, 60, 67, 0.10)', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 999, backgroundColor: colors.primary },
  fillComplete: { backgroundColor: colors.successForeground },
  pct: { minWidth: 32, textAlign: 'right', color: colors.mutedForeground },
  size: { minWidth: 56, textAlign: 'right', color: colors.mutedForeground },
  actions: { flexDirection: 'row', width: 80, justifyContent: 'flex-end' },
  action: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.22 },
  menu: { position: 'absolute', minWidth: 180, backgroundColor: colors.card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(60, 60, 67, 0.14)', padding: 5, shadowColor: '#0f172a', shadowOpacity: 0.10, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  option: { minHeight: 42, paddingHorizontal: 12, borderRadius: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
});
