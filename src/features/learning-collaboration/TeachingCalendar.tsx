import { lessonCalendarDay } from './lesson-clock';
import { teachingRecordTitle, type TeachingDashboard, type TeachingItem } from '@icao/contracts/learning-collaboration';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { CalendarDays, ChevronLeft, ChevronRight } from '@/components/ui/icons';
import { colors } from '@/theme';
import { CalendarStudentMarker, studentColor, studentIdsOnDate } from './TeachingCalendarMarker';
import { TeachingEmptyState } from './TeachingEmptyState';

export function useTeachingCalendarState() {
  const [month, setMonth] = useState(() => { const today = lessonCalendarDay(); return new Date(today.getFullYear(), today.getMonth(), 1); });
  const [selectedDate, setSelectedDate] = useState('');
  return {month, setMonth, selectedDate, setSelectedDate};
}
export function TeachingCalendar({ state, dashboard, student = '', compact = false, onOpen, onLesson }: {
  state?: ReturnType<typeof useTeachingCalendarState>; dashboard: TeachingDashboard; student?: string; compact?: boolean; onOpen?: () => void; onLesson: (item: TeachingItem) => void;
}) {
  const localState = useTeachingCalendarState();
  const {month, setMonth, selectedDate, setSelectedDate} = state ?? localState;
  const teacher = dashboard.profile?.role === 'teacher';
  const [selectedStudent, setSelectedStudent] = useState('');
  const allowFilter = compact && teacher && dashboard.relations.length > 0;
  const filter = allowFilter && dashboard.relations.some(r => r.studentId === selectedStudent) ? selectedStudent : student;
  const allLessons = dashboard.items.filter(item => item.kind === 'lesson' && item.status === 'completed');
  const lessons = allLessons.filter(item => !filter || item.studentId === filter);
  const studentIds = [...new Set([...dashboard.relations.map(r => r.studentId), ...allLessons.map(i => i.studentId)])];
  const colorFor = (id: string) => studentColor(id, teacher ? studentIds : [id]);
  const today = lessonCalendarDay();
  const isCurrentMonth = today.getMonth() === month.getMonth() && today.getFullYear() === month.getFullYear();
  const prefix = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
  const monthly = lessons.filter(item => item.data.date?.startsWith(prefix + '-'));
  const monthDays = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const leadingDays = (month.getDay() + 6) % 7;
  const navigateMonth = (offset: number) => {
    setSelectedDate('');
    setMonth(current => offset ? new Date(current.getFullYear(), current.getMonth() + offset, 1) : new Date(today.getFullYear(), today.getMonth(), 1));
  };
  const selectedRecords = monthly.filter(item => item.data.date === selectedDate).sort((a,b) => (b.data.start ?? '').localeCompare(a.data.start ?? ''));
  return <>
    {onOpen ? <View style={styles.row}>
      <AppText variant="sectionTitle" style={styles.heading}>课程日历</AppText>
      <Pressable accessibilityRole="button" accessibilityLabel="查看记录" hitSlop={8} style={styles.link} onPress={onOpen}>
        <AppText color="#8e8e93" style={styles.linkText}>{teacher ? '详细记录' : '全部记录'}</AppText>
        <ChevronRight size={14} color="#c7c7cc" />
      </Pressable>
    </View> : null}
    <View style={[styles.section, compact && styles.compact]}>
      <View style={styles.row}>
        <View style={styles.month}>
          <AppText style={styles.title}>{month.getFullYear()} 年 {month.getMonth() + 1} 月</AppText>
          {teacher || (!compact && monthly.length) ? <AppText style={styles.count}>本月 {monthly.length} 节</AppText> : null}
        </View>
        <View style={styles.controls}>
          <Pressable accessibilityRole="button" accessibilityLabel="上个月" hitSlop={4} style={styles.touch} onPress={() => navigateMonth(-1)}><ChevronLeft size={15} color="#3a3a3c" /></Pressable>
          <Pressable accessibilityRole="button" hitSlop={3} style={[styles.touch, styles.reset, isCurrentMonth && styles.activeMonth]} onPress={() => navigateMonth(0)}><AppText style={styles.resetText}>本月</AppText></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="下个月" hitSlop={4} style={styles.touch} onPress={() => navigateMonth(1)}><ChevronRight size={15} color="#3a3a3c" /></Pressable>
        </View>
      </View>
      {allowFilter ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {[{ studentId: '', name: '全部' }, ...dashboard.relations].map(({studentId, name}) => {
          const selected = studentId === filter;
          return <Pressable key={studentId} accessibilityRole="button" accessibilityLabel={`筛选课程，${name}`}
            accessibilityState={{ selected }} onPress={() => { setSelectedStudent(studentId); setSelectedDate(''); }}
            style={[styles.chip, selected && styles.activeChip]}>
            {studentId ? <View style={[styles.dot, { backgroundColor: colorFor(studentId) }]} /> : null}
            <AppText style={[styles.resetText, selected && styles.activeChipText]}>{name}</AppText>
          </Pressable>;
        })}
      </ScrollView> : null}
      <View style={styles.calendar}>
        {['一', '二', '三', '四', '五', '六', '日'].map(day => <View key={day} style={styles.cell}><AppText style={styles.weekday}>{day}</AppText></View>)}
        {Array.from({ length: Math.ceil((leadingDays + monthDays) / 7) * 7 }, (_, index) => {
          const day = index - leadingDays + 1;
          if (day < 1 || day > monthDays) return <View key={index} style={styles.cell} />;
          const date = `${prefix}-${String(day).padStart(2, '0')}`;
          const ids = studentIdsOnDate(monthly, date);
          const selected = selectedDate === date;
          const isToday = isCurrentMonth && day === today.getDate();
          const future = new Date(month.getFullYear(), month.getMonth(), day) > today;
          return <View key={date} style={styles.cell}>
            <Pressable accessibilityRole="button" accessibilityLabel={`${date}，${monthly.filter(item => item.data.date === date).length} 节已上课程`}
              accessibilityState={{ selected }} onPress={() => setSelectedDate(selected ? '' : date)}
              style={[styles.day, compact && styles.compactDay, selected && styles.selectedDay]}>
              {ids.length ? <View style={styles.marker}><CalendarStudentMarker size={30} colors={ids.map(colorFor)} /></View> : null}
              <AppText style={[styles.number, isToday && styles.today, future && !selected && styles.future, selected && styles.bold, ids.length > 0 && styles.filled]}>{isToday ? '今' : day}</AppText>
            </Pressable>
          </View>;
        })}
      </View>
      {selectedDate ? <View style={styles.selectedRecords}><AppText style={styles.drawerHeading}>{selectedDate} · 上课记录</AppText>
        {selectedRecords.length ? selectedRecords.map(item => <Pressable accessibilityRole="button" key={item.id} onPress={() => onLesson(item)} style={styles.record}>
          <View style={{flex: 1}}><AppText variant="button">{teacher ? `${dashboard.relations.find(r => r.studentId === item.studentId)?.name ?? '学生'} · ` : ''}{teachingRecordTitle(item)}</AppText><AppText variant="caption" color={colors.mutedForeground}>{item.data.start}—{item.data.end}</AppText></View><ChevronRight size={16} color="#c7c7cc" />
        </Pressable>) : <TeachingEmptyState embedded title="当天暂无课程记录" icon={CalendarDays} />}
      </View> : null}
    </View>
  </>;
}
const styles = StyleSheet.create({
  heading: { fontSize: 21, lineHeight: 28, fontWeight: '700', letterSpacing: -0.42 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  linkText: { fontSize: 13.5, lineHeight: 18 },
  section: { gap: 10, padding: 14, paddingTop: 15, borderRadius: 20, backgroundColor: '#f5f5f7' },
  compact: { gap: 9, paddingHorizontal: 13, paddingTop: 14, paddingBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  month: { flexDirection: 'row', alignItems: 'baseline', columnGap: 8, flexWrap: 'wrap', flex: 1 },
  title: { fontSize: 17, fontWeight: '700', lineHeight: 22, letterSpacing: -0.34, fontVariant: ['tabular-nums'] },
  count: { fontSize: 12, fontWeight: '500', lineHeight: 16, color: '#8e8e93' },
  controls: { flexDirection: 'row', gap: 2, backgroundColor: 'rgba(118,118,128,0.11)', padding: 2, borderRadius: 99 },
  touch: { minWidth: 26, minHeight: 26, alignItems: 'center', justifyContent: 'center', borderRadius: 99 },
  reset: { paddingHorizontal: 9 },
  resetText: { fontSize: 12, fontWeight: '500', lineHeight: 16, color: '#3a3a3c' },
  activeMonth: { backgroundColor: '#fff' },
  chips: { gap: 6, alignItems: 'center', paddingTop: 1, paddingBottom: 2 },
  chip: { flexDirection: 'row', minHeight: 28, alignItems: 'center', paddingHorizontal: 9.5, gap: 4.5, borderRadius: 99, backgroundColor: '#fff' },
  activeChip: { backgroundColor: '#1d1d1f' },
  activeChipText: { color: '#fff', fontWeight: '600' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  calendar: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 4 },
  cell: { width: '14.2857%', alignItems: 'center', justifyContent: 'center' },
  weekday: { fontSize: 11.5, color: '#8e8e93', fontWeight: '500', lineHeight: 14, paddingTop: 4, paddingBottom: 6 },
  day: { width: 42, height: 42, maxWidth: '100%', alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  compactDay: { width: 40, height: 40 },
  selectedDay: { backgroundColor: '#fff', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(60,60,67,0.08)' },
  marker: { position:'absolute', width: 30, height: 30 },
  number: { fontSize: 13.5, lineHeight: 18, fontWeight: '500', fontVariant: ['tabular-nums'] },
  today: { fontSize: 13, fontWeight: '700' },
  future: { color: '#c7c7cc' },
  bold: { fontWeight: '700' },
  filled: { color: '#fff', fontWeight: '700' },
  selectedRecords: { gap: 6, paddingTop: 2 },
  drawerHeading: { fontSize: 12.5, lineHeight: 16, fontWeight: '600', color: '#6e6e73' },
  record: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, backgroundColor: '#fff', borderRadius: 12 },
});
