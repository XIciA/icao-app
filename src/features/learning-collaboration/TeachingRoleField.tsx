import type { TeachingRole } from '@icao/contracts/learning-collaboration';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { Check, ChevronDown } from '@/components/ui/icons';
import { colors, radii, spacing } from '@/theme';
export function TeachingRoleField({ value, onChange, disabled }: { value: TeachingRole; onChange: (value: TeachingRole) => void; disabled?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  return <View style={{ gap: spacing[2] }}><AppText variant="button">申请身份</AppText><Pressable accessibilityRole="button" accessibilityLabel="申请身份" accessibilityState={{ expanded, disabled }} disabled={disabled} onPress={() => setExpanded(v => !v)} style={styles.field}><AppText>{value === 'student' ? '飞猪学员' : '飞猪教师'}</AppText><ChevronDown size={18} color={colors.mutedForeground} /></Pressable>{expanded ? <View style={styles.menu}>{(['student', 'teacher'] as const).map(role => <Pressable key={role} accessibilityRole="button" accessibilityState={{ selected: role === value }} style={styles.field} onPress={() => { onChange(role); setExpanded(false); }}><AppText>{role === 'student' ? '飞猪学员' : '飞猪教师'}</AppText>{role === value ? <Check size={18} color={colors.primary} /> : null}</Pressable>)}</View> : null}</View>;
}
const styles = StyleSheet.create({ field: { minHeight: 48, paddingHorizontal: spacing[3.5], borderWidth: 1, borderColor: colors.input, borderRadius: radii.md, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, menu: { gap: spacing[1] } });
