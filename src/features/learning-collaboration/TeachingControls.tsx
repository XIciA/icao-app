import type { TeachingRole } from '@icao/contracts/learning-collaboration';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { ChevronRight } from '@/components/ui/icons';
import { shadows } from '@/theme';
import { TeachingUnreadDot } from './TeachingUnread';

type Choice = { value: string; label: string; count?: number };
export function TeachingSegments({ choices, selected, onSelect, disabled }: {
  choices: Choice[]; selected: string; onSelect: (value: string) => void; disabled?: boolean;
}) {
  return <View style={styles.segments}>
    {choices.map(({ label, value, count }) =>
      <Pressable key={value} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: selected === value, disabled }}
        disabled={disabled} onPress={() => onSelect(value)} style={[styles.segment, selected === value && styles.active]}>
        <AppText style={[styles.text, selected === value && styles.activeText]}>{label}{count !== undefined ? ` (${count})` : ''}</AppText>
      </Pressable>)}
  </View>;
}

export function TeachingRoleField({ value, onChange, disabled }: { value: TeachingRole; onChange: (role: TeachingRole) => void; disabled?: boolean }) {
  return <TeachingSegments choices={[{ label: '我是学员', value: 'student' }, { label: '申请认证教师', value: 'teacher' }]}
    selected={value} disabled={disabled} onSelect={role => onChange(role === 'teacher' ? 'teacher' : 'student')}/>;
}

export function TeachingGroup({ heading, summary, children }: { heading: string; summary: string; children: ReactNode }) {
  return <View style={styles.group}>
    <View style={styles.groupHead}>
      <AppText style={styles.groupTitle}>{heading}</AppText>
      <AppText style={styles.summary}>{summary}</AppText>
    </View>
    <View style={styles.list}>{children}</View>
  </View>;
}

export function TeachingRow({ title, detail, first, status, unread, lead, onPress }: {
  title: string; detail: string; first: boolean; unread?: boolean; status?: ReactNode; lead?: ReactNode; onPress: () => void;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`${title}${unread ? '，有新内容' : ''}`}
    onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
    {lead}
    <View style={[styles.content, !first && styles.divider]}>
      <View style={styles.copy}>
        <AppText style={styles.title} numberOfLines={2}>{title}</AppText>
        <AppText style={styles.detail} numberOfLines={2}>{detail}</AppText>
      </View>
      <TeachingUnreadDot unread={unread} />
      {status}
      <ChevronRight size={16} color="#c7c7cc"/>
    </View>
  </Pressable>;
}

export const teachingStyles = StyleSheet.create({
  page: { width: '100%', maxWidth: 696, alignSelf: 'center', paddingTop: 8, paddingBottom: 48, gap: 16 },
  widePage: { width: '100%', maxWidth: 976, alignSelf: 'center', paddingTop: 8, paddingBottom: 48, gap: 16 },
  section: { gap: 12, borderRadius: 20, backgroundColor: '#f5f5f7', padding: 16 },
});
const styles = StyleSheet.create({
  segments: { flexDirection: 'row', backgroundColor: 'rgba(118,118,128,0.12)', borderRadius: 12, padding: 3, gap: 2 },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 9, paddingVertical: 7, paddingHorizontal: 2, minHeight: 32 },
  active: { backgroundColor: '#fff', ...shadows.card },
  text: { fontSize: 12.5, lineHeight: 16, color: '#3a3a3c', fontWeight: '500', textAlign: 'center' },
  activeText: { color: '#1d1d1f', fontWeight: '600' },
  group: { gap: 8 },
  groupHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4 },
  groupTitle: { fontSize: 13, fontWeight: '500', lineHeight: 18, color: '#6e6e73' },
  summary: { fontSize: 12.5, lineHeight: 17, color: '#8e8e93' },
  list: { backgroundColor: '#f5f5f7', borderRadius: 20, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, gap: 11 },
  pressed: { backgroundColor: 'rgba(60,60,67,0.06)' },
  content: { flex: 1, minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12, paddingRight: 14 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(60,60,67,0.12)' },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 15, fontWeight: '500', lineHeight: 20, letterSpacing: -0.18 },
  detail: { fontSize: 12.5, lineHeight: 17, color: '#8e8e93' },
});
