import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, BottomSheet, Button } from '@/components/ui';
import { CalendarDays, ChevronLeft, ChevronRight } from '@/components/ui/icons';
import { colors, radii, spacing } from '@/theme';

const calendarDate = (year: number, month: number, day = 1) => {
  const result = new Date(0);
  result.setFullYear(year, month, day);
  result.setHours(12, 0, 0, 0);
  return result;
};
const dayString = (year: number, month: number, day: number) => `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

export function FeedbackDateField({ value, onChange, disabled = false, label = '考试时间' }: { label?: string; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [month, setMonth] = useState(() => new Date());
  const now = new Date();
  const today = dayString(now.getFullYear(), now.getMonth(), now.getDate());
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const offset = (calendarDate(year, monthIndex).getDay() + 6) % 7;
  const days = calendarDate(year, monthIndex + 1, 0).getDate();
  function show() {
    setDraft(value);
    const [selectedYear, selectedMonth] = value.split('-').map(Number);
    setMonth(value ? calendarDate(selectedYear!, selectedMonth! - 1) : new Date());
    setOpen(true);
  }
  return <View style={styles.group}>
    <AppText style={styles.label} variant="button">{label}</AppText>
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{ text: value || '未选择' }} disabled={disabled} onPress={show} style={({ pressed }) => [styles.field, disabled && styles.fieldDisabled, pressed && !disabled && styles.pressed]}>
      <AppText style={styles.value} color={value ? colors.foreground : colors.tertiary}>{value || '选择日期'}</AppText>
      <CalendarDays size={18} color={colors.mutedForeground} />
    </Pressable>
    <BottomSheet visible={open} onClose={() => setOpen(false)} accessibilityLabel={`选择${label}`} footer={<View style={styles.actions}>
      <Button size="sm" textColor={colors.mutedForeground} variant="ghost" onPress={() => { onChange(''); setOpen(false); }} disabled={disabled}>清空</Button>
      <View style={styles.actionsRight}>
        <Button size="sm" variant="secondary" onPress={() => setOpen(false)}>取消</Button>
        <Button size="sm" disabled={!draft || disabled} onPress={() => { onChange(draft); setOpen(false); }}>确定</Button>
      </View>
    </View>}>
      <View style={styles.heading}>
        <Pressable accessibilityRole="button" accessibilityLabel="上个月" disabled={year === 1 && monthIndex === 0} hitSlop={6} onPress={() => setMonth(calendarDate(year, monthIndex - 1))} style={({ pressed }) => [styles.monthButton, pressed && styles.pressed]}><ChevronLeft size={18} color={colors.foreground} /></Pressable>
        <AppText style={styles.monthLabel} variant="button">{year}年{monthIndex + 1}月</AppText>
        <Pressable accessibilityRole="button" accessibilityLabel="下个月" disabled={year === 9999 && monthIndex === 11} hitSlop={6} onPress={() => setMonth(calendarDate(year, monthIndex + 1))} style={({ pressed }) => [styles.monthButton, pressed && styles.pressed]}><ChevronRight size={18} color={colors.foreground} /></Pressable>
      </View>
      <View style={styles.grid}>
        {['一', '二', '三', '四', '五', '六', '日'].map(day => <View key={day} style={styles.weekday}><AppText color={colors.mutedForeground} style={styles.weekdayText} variant="caption">{day}</AppText></View>)}
        {Array.from({ length: offset }, (_, index) => <View key={`empty-${index}`} style={styles.day} />)}
        {Array.from({ length: days }, (_, index) => {
          const date = dayString(year, monthIndex, index + 1);
          const selected = draft === date;
          const isToday = !selected && date === today;
          return <Pressable key={date} accessibilityRole="button" accessibilityLabel={date} accessibilityState={{ selected }} onPress={() => setDraft(date)} style={styles.day}><View style={[styles.dayPill, selected && styles.selected]}><AppText style={[styles.dayText, (selected || isToday) && styles.dayTextSelected]} color={selected ? colors.primaryForeground : isToday ? colors.primary : colors.foreground}>{index + 1}</AppText></View></Pressable>;
        })}
      </View>
    </BottomSheet>
  </View>;
}

const styles = StyleSheet.create({
  group: { gap: spacing[1.5] },
  label: { fontSize: 13.5, lineHeight: 18, fontWeight: '600', color: colors.foreground },
  field: { minHeight: 46, paddingHorizontal: spacing[3.5], borderWidth: 1, borderColor: 'rgba(60, 60, 67, 0.16)', borderRadius: radii.md, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fieldDisabled: { backgroundColor: colors.secondary, opacity: 0.72 },
  pressed: { opacity: 0.8 },
  value: { fontSize: 15.5, fontVariant: ['tabular-nums'] },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing[2.5] },
  monthLabel: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  monthButton: { width: 36, height: 36, backgroundColor: colors.secondary, borderRadius: radii.full, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  weekday: { width: '14.285714%', minHeight: 30, alignItems: 'center', justifyContent: 'center' },
  weekdayText: { fontSize: 12.5, fontWeight: '600' },
  day: { width: '14.285714%', minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  dayPill: { width: 36, height: 36, borderRadius: radii.full, alignItems: 'center', justifyContent: 'center' },
  dayText: { fontSize: 15, fontVariant: ['tabular-nums'] },
  dayTextSelected: { fontWeight: '600' },
  selected: { backgroundColor: colors.primary },
  actions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing[2] },
  actionsRight: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
});
