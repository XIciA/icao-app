import type { TeachingDashboard, TeachingItem } from '@icao/contracts/learning-collaboration';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, Button, Card } from '@/components/ui';
import { CalendarDays, ChevronLeft, ChevronRight } from '@/components/ui/icons';
import { colors, radii, spacing } from '@/theme';
import { CalendarStudentMarker, studentColor, studentIdsOnDate } from './TeachingCalendarMarker';
import { TeachingEmptyState } from './TeachingEmptyState';

export function useTeachingCalendarState() {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selectedDate, setSelectedDate] = useState('');
  return {month, setMonth, selectedDate, setSelectedDate};
}
export function TeachingCalendar({ state, dashboard, student = '', compact = false, onOpen, onLesson }: {
  state?: ReturnType<typeof useTeachingCalendarState>; dashboard: TeachingDashboard; student?: string; compact?: boolean; onOpen?: () => void; onLesson: (item: TeachingItem) => void;
}) {
  const localState = useTeachingCalendarState();
  const {month, setMonth, selectedDate, setSelectedDate} = state ?? localState;
  const teacher = dashboard.profile?.role === 'teacher';
  const lessons = dashboard.items.filter(item => item.kind === 'lesson' && item.status === 'completed' && (!student || item.studentId === student));
  const studentIds = [...new Set([...dashboard.relations.map(r => r.studentId), ...lessons.map(i => i.studentId)])];
  const colorFor = (id: string) => studentColor(id, teacher ? studentIds : [id]);
  const prefix = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
  const navigateMonth = (offset: number) => { setSelectedDate(''); setMonth(current => new Date(current.getFullYear(), current.getMonth() + offset, 1)); };
  return (
      <Card style={styles.section}>
        <View style={styles.row}><AppText variant="cardTitle">{month.getFullYear()} 年 {month.getMonth() + 1} 月</AppText>{onOpen ? <Button size="sm" variant="outline" onPress={onOpen}>查看记录</Button> : null}</View><View style={styles.controls}>
          <Pressable accessibilityRole="button" accessibilityLabel="上个月" style={styles.touch} onPress={() => navigateMonth(-1)}><ChevronLeft size={20} color={colors.foreground} /></Pressable>
          <Pressable accessibilityRole="button" style={styles.touch} onPress={() => { setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1)); setSelectedDate(''); }}><AppText>本月</AppText></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="下个月" style={styles.touch} onPress={() => navigateMonth(1)}><ChevronRight size={20} color={colors.foreground} /></Pressable>
        </View>
        <View style={styles.calendar}>{['一', '二', '三', '四', '五', '六', '日'].map(day => <View key={day} style={[styles.day, compact && styles.compactDay]}><AppText color={colors.mutedForeground}>{day}</AppText></View>)}
          {Array.from({ length: Math.ceil(((month.getDay() + 6) % 7 + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7) * 7 }, (_, index) => {
            const day = index - (month.getDay() + 6) % 7 + 1;
            if (day < 1 || day > new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) return <View key={`empty-${index}`} style={[styles.day, compact && styles.compactDay]} />;
            const date = `${prefix}-${String(day).padStart(2, '0')}`;
            const ids = studentIdsOnDate(lessons, date);
            return <Pressable key={date} accessibilityRole="button" accessibilityLabel={`${date}，${lessons.filter(item => item.data.date === date).length} 节已上课程`} accessibilityState={{ selected: selectedDate === date }} onPress={() => setSelectedDate(selectedDate === date ? '' : date)} style={[styles.day, compact && styles.compactDay, selectedDate === date && styles.selectedDay]}>
              <AppText color={selectedDate === date ? colors.primary : colors.foreground}>{day}</AppText><View style={styles.marker}>{ids.length ? <CalendarStudentMarker colors={ids.map(colorFor)} /> : null}</View>
            </Pressable>;
          })}
        </View>
        {selectedDate ? <View style={styles.selectedRecords}><AppText variant="button">{selectedDate} · 上课记录</AppText>
          {lessons.filter(item => item.data.date === selectedDate).length ? lessons.filter(item => item.data.date === selectedDate).sort((a,b) => (b.data.start ?? '').localeCompare(a.data.start ?? '')).map(item => <Pressable accessibilityRole="button" key={item.id} onPress={() => onLesson(item)} style={styles.record}>
            <View style={styles.flex}><AppText>{teacher ? `${dashboard.relations.find(r => r.studentId === item.studentId)?.name ?? '学生'} · ` : ''}{item.title}</AppText><AppText variant="caption">{item.data.start}—{item.data.end}</AppText></View><ChevronRight size={16} color={colors.mutedForeground} />
          </Pressable>) : <TeachingEmptyState embedded title="当天暂无课程记录" icon={CalendarDays} />}
        </View> : null}
      </Card>
  );
}
const styles = StyleSheet.create({
  section: { gap: spacing[2] }, row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[2] },
  controls: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing[2] },
  calendar: { flexDirection: 'row', flexWrap: 'wrap' }, day: { width: `${100 / 7}%`, minHeight: 60, alignItems: 'center', justifyContent: 'center', borderRadius: radii.md }, compactDay: { minHeight: 44 },
  selectedDay: { backgroundColor: colors.primary08 }, touch: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radii.md, borderWidth: 1, borderColor: colors.border },
  marker: { height: 20, alignItems: 'center', justifyContent: 'center' },
  selectedRecords: { gap: spacing[2], borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing[3] },
  record: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], padding: spacing[3], borderWidth: 1, borderColor: colors.border, borderRadius: radii.md }, flex: { flex: 1 },
});
