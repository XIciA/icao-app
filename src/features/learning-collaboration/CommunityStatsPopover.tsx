import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppModal } from '@/components/platform/AppModal';
import { AppText } from '@/components/ui';
import { X } from '@/components/ui/icons';
import { colors, radii, spacing } from '@/theme';

type Row = { key: string; label: string; count: number; color: string; leading?: boolean };
/** One compact, dismissible window for both tag labels and per-word highlight counts. */
export function CommunityStatsPopover({ title, scope, rows, onClose }: { title: string; scope: string; rows: Row[]; onClose: () => void }) {
  return <AppModal transparent visible animationType="fade" onRequestClose={onClose} accessibilityLabel={title}>
    <View style={styles.overlay}>
      <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="关闭共学统计" onPress={onClose} />
      <View style={styles.window} accessibilityViewIsModal>
        <View style={styles.header}><AppText variant="button" style={{ flex: 1 }}>{title}</AppText><Pressable accessibilityRole="button" accessibilityLabel="关闭统计" onPress={onClose} style={styles.close}><X size={18} color={colors.mutedForeground} /></Pressable></View>
        <AppText variant="micro" color={colors.mutedForeground}>{scope}</AppText>
        <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={styles.list}>{rows.map(row => <View key={row.key} style={styles.row}><View style={[styles.dot, { backgroundColor: row.color }]} /><AppText variant="caption" style={{ flex: 1 }}>{row.label}{row.leading ? ' · 并列最多' : ''}</AppText><AppText variant="caption">{row.count} 人</AppText></View>)}</ScrollView>
      </View>
    </View>
  </AppModal>;
}
const styles = StyleSheet.create({ overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing[5], backgroundColor: 'rgba(17,22,31,0.16)' }, window: { width: '100%', maxWidth: 320, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radii.xl, padding: spacing[4], gap: spacing[2] }, header: { flexDirection: 'row', alignItems: 'center' }, close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, list: { gap: spacing[3], paddingVertical: spacing[2] }, row: { flexDirection: 'row', gap: spacing[2], alignItems: 'center' }, dot: { width: 9, height: 9, borderRadius: 5 } });
