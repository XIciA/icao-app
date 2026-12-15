import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';

export const homeworkStatusLabels = { pending: '待提交', submitted: '待批阅', completed: '已完成', void: '已作废' } as const;
const tones = {
  neutral: { color: '#6e6e73', backgroundColor: 'rgba(60,60,67,0.08)' },
  completed: { color: '#1d7a36', backgroundColor: 'rgba(36,138,61,0.11)' },
  pending: { color: '#9a6008', backgroundColor: 'rgba(183,118,16,0.11)' },
};

export function TeachingStatus({ label, tone = 'neutral' }: { label: string; tone?: keyof typeof tones }) {
  const { backgroundColor, color } = tones[tone];
  return <View style={[styles.badge, { backgroundColor }]}><AppText style={styles.label} color={color}>{label}</AppText></View>;
}

const styles = StyleSheet.create({
  badge: { alignSelf: 'center', justifyContent: 'center', minHeight: 24, paddingHorizontal: 9, borderRadius: 99 },
  label: { fontSize: 12, lineHeight: 16, fontWeight: '500', fontVariant: ['tabular-nums'] },
});
