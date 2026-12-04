import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { colors, radii, spacing } from '@/theme';
export const homeworkStatusLabels = { pending: '待提交', submitted: '待批阅', completed: '已完成', void: '已作废' } as const;
export function TeachingStatus({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'pending' | 'completed' }) {
  return <View style={[styles.badge, tone === 'pending' && styles.pending, tone === 'completed' && styles.completed]}><AppText variant="caption" color={tone === 'completed' ? colors.successForeground : tone === 'pending' ? colors.accent : colors.mutedForeground}>{label}</AppText></View>;
}
const styles = StyleSheet.create({ badge: { alignSelf: 'center', flexShrink: 0, backgroundColor: colors.muted, paddingHorizontal: spacing[2], paddingVertical: spacing[1], borderRadius: radii.full }, pending: { backgroundColor: `${colors.accent}18` }, completed: { backgroundColor: colors.answerCorrectBackground } });
