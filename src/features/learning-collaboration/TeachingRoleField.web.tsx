import type { TeachingRole } from '@icao/contracts/learning-collaboration';
import { View } from 'react-native';
import { AppText } from '@/components/ui';
import { colors, fonts, radii, spacing } from '@/theme';
export function TeachingRoleField({ value, onChange, disabled }: { value: TeachingRole; onChange: (value: TeachingRole) => void; disabled?: boolean }) {
  return <View style={{ gap: spacing[2] }}><AppText variant="button">申请身份</AppText><select aria-label="申请身份" value={value} disabled={disabled} onChange={event => onChange(event.target.value as TeachingRole)} style={{ boxSizing: 'border-box', width: '100%', minHeight: 48, padding: `0 ${spacing[3.5]}px`, border: `1px solid ${colors.input}`, borderRadius: radii.md, backgroundColor: colors.card, color: colors.foreground, fontFamily: fonts.sansRegular, fontSize: 14 }}><option value="student">飞猪学员</option><option value="teacher">飞猪教师</option></select></View>;
}
