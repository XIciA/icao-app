import { useLocalBack } from '@/components/navigation/useLocalBack';
import { lessonClock } from './lesson-clock';
import { teachingRecordTitle, teachingTimeLabel } from '@icao/contracts/learning-collaboration';
import {teachingLessonTypes, countsAsRegularLesson, type TeachingLessonType, type TeachingDashboard, type TeachingItem, type TeachingRelation} from '@icao/contracts/learning-collaboration';
import {TeachingSelectField} from './TeachingSelectField';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen, TextField } from '@/components/ui';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { teachingStyles, TeachingGroup, TeachingRow } from './TeachingControls';
import { TeachingStatus } from './TeachingStatus';
import { CalendarDays } from '@/components/ui/icons';
import { studentColor } from './TeachingCalendarMarker';
import { TeachingCalendar, useTeachingCalendarState } from './TeachingCalendar';
import { TeachingEmptyState } from './TeachingEmptyState';
import { colors, spacing } from '@/theme';

export { studentColor } from './TeachingCalendarMarker';

export type LessonDraft = { lessonType?:TeachingLessonType; id: string; studentId: string; date: string; start: string; end: string; number: number; score: number; comment: string; note: string };
export function localDate(date = new Date()) { return lessonClock(date).date; }
function lessonSummary(type: TeachingLessonType = 'regular') {
  return type === 'regular' ? '常规课' : '不计入常规课时';
}
export function validateLesson(draft: LessonDraft, now = new Date()) {
  if (!draft.studentId) return '请选择学生。';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.end)) return '请填写有效的日期和时间。';
  const date = new Date(`${draft.date}T00:00:00+08:00`);
  if (!Number.isFinite(date.getTime()) || new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 10) !== draft.date) return '请填写有效的上课日期。';
  if (draft.start === draft.end) return '开始与结束时间不能相同。';
  let ended = new Date(`${draft.date}T${draft.end}:00+08:00`).getTime();
  if (draft.end < draft.start) ended += 86400000;
  if (ended > now.getTime()) return '课程单只记录已经结束的课程，请核对时间。';
  if (!Number.isInteger(draft.number) || draft.number < 1) return draft.lessonType && draft.lessonType !== 'regular' ? '记录序号应为正整数。' : '课时序号应为正整数。';
  if (!Number.isFinite(draft.score) || draft.score < 0 || draft.score > 5) return '综合评分须在 0—5 分之间。';
  return undefined;
}

export function StudentPicker({ relations, value, onChange, allowAll = false }: { relations: TeachingRelation[]; value: string; onChange: (id: string) => void; allowAll?: boolean }) {
  const ids = relations.map(r => r.studentId);
  const items = relations.map(({studentId, name}) => ({studentId, name}));
  if (allowAll) items.unshift({ studentId: '', name: '全部学生' });
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.picker} contentContainerStyle={styles.chips}>
    {items.map(({ studentId, name }) => {
      const selected = value === studentId;
      return <Pressable key={studentId} accessibilityRole="button" accessibilityState={{selected}} accessibilityLabel={name}
        onPress={() => onChange(studentId)} style={[styles.chip, selected && styles.active]}>
        {!!studentId && <View style={[styles.dot, {backgroundColor: studentColor(studentId, ids)}]}/>}
        <AppText style={[styles.chipText, selected && styles.activeText]}>{name}</AppText>
      </Pressable>;
    })}
  </ScrollView>;
}

export function TeachingLessons({ dashboard, onBack, onCreate, onEdit, initialMode = 'calendar', initialItemId, initialStudentId = '' }: {
  dashboard: TeachingDashboard; onBack: () => void; onCreate: (draft: LessonDraft) => Promise<void>; onEdit?:(id:string,draft:LessonDraft)=>Promise<void>; initialMode?: 'calendar' | 'create'; initialItemId?: string; initialStudentId?: string;
}) {
  const [selection, setView] = useState<'calendar' | 'create' | TeachingItem>(() => initialMode === 'create' ? 'create' : dashboard.items.find(item => item.id === initialItemId && item.kind === 'lesson') ?? 'calendar');
  const view = typeof selection === 'object' ? dashboard.items.find(item => item.id === selection.id) ?? 'calendar' : selection;
  const [editing,setEditing]=useState(false); const [historyOpen,setHistoryOpen]=useState(false);
  const calendarState = useTeachingCalendarState();
  const wide = useAppViewportDimensions().width >= 740;
  const [createReturnsHome, setCreateReturnsHome] = useState(initialMode === 'create');
  const [visibleCount, setVisibleCount] = useState(20);
  const [student, setStudent] = useState(initialStudentId);
  const teacher = dashboard.profile?.role === 'teacher';
  const studentIds = [...new Set([...dashboard.relations.map(relation => relation.studentId), ...dashboard.items.filter(item => item.kind === 'lesson').map(item => item.studentId)])];
  const colorFor = (id: string) => studentColor(id, teacher ? studentIds : [id]);
  const lessons = dashboard.items.filter(item => item.kind === 'lesson' && item.status==='completed' && (!teacher || !student || item.studentId === student));
  const records = [...lessons].sort((a, b) => `${b.data.date} ${b.data.start}`.localeCompare(`${a.data.date} ${a.data.start}`));
  const nested = (view === 'create' && !createReturnsHome) || (typeof view === 'object' && view.id !== initialItemId);
  const back = useLocalBack(editing || nested, () => {
    if (editing) setEditing(false);
    else if (nested) setView('calendar');
    else onBack();
  }, editing ? 'edit' : typeof view === 'object' ? view.id : view);
  if(editing&&typeof view==='object'&&view.status==='completed')return <LessonForm dashboard={dashboard} initial={view} onBack={back} onSubmit={async draft=>{await onEdit?.(view.id,draft);setEditing(false);if(initialItemId===view.id)onBack();else setView('calendar');}}/>;
  if (view === 'create') return <LessonForm dashboard={dashboard} defaultStudentId={student || undefined} onBack={back} onSubmit={async value => { await onCreate(value); if (createReturnsHome) onBack(); else setView('calendar'); }} />;
  return <Screen scroll header={<TopBar title="课程记录" onBack={back} actionWidth={teacher && view === 'calendar' ? 112 : undefined} right={teacher && view === 'calendar' ? <Button size="sm" onPress={() => { setCreateReturnsHome(false); setView('create'); }}>填写课程单</Button> : undefined} />} contentStyle={view === 'calendar' ? teachingStyles.widePage : teachingStyles.page}>
    {typeof view === 'object' ? <Card style={styles.section}>
      <AppText variant="sectionTitle">{teachingRecordTitle(view)}</AppText>{view.status === 'void' ? <AppText color={colors.mutedForeground}>已作废</AppText> : null}<AppText>{dashboard.relations.find(item => item.studentId === view.studentId)?.name ?? dashboard.profile?.name}</AppText>
      <AppText variant="caption" color={colors.mutedForeground}>{lessonSummary(view.data.lessonType)}</AppText><AppText variant="caption" color={colors.mutedForeground}>{view.data.date}　{view.data.start}—{view.data.end}{view.data.end! < view.data.start! ? '（次日）' : ''}</AppText>
      {teacher ? <><AppText variant="cardTitle">综合评分</AppText><AppText>{view.data.score} / 5</AppText></> : null}
      <AppText variant="cardTitle">课后评语</AppText><AppText>{view.data.comment || '未填写评语'}</AppText>
      {teacher ? <><AppText variant="cardTitle">备注（学生不可见）</AppText><AppText>{view.data.note || '未填写备注'}</AppText></> : null}
      {teacher&&onEdit&&view.status==='completed'?<Button variant="outline" onPress={()=>setEditing(true)}>修改课程单</Button>:null}
      {teacher&&view.data.history?.length?<><Button size="sm" variant="outline" onPress={()=>setHistoryOpen(v=>!v)}>{historyOpen?'收起修改记录':`修改记录（${view.data.history.length}）`}</Button>{historyOpen?[...view.data.history].reverse().map((h,i)=><View key={`${h.at}:${i}`} style={{gap:spacing[2],paddingVertical:spacing[3],borderTopWidth:1,borderColor:colors.border}}><AppText variant="button">修订 {view.data.history!.length-i}</AppText><AppText variant="caption" color={colors.mutedForeground}>{dashboard.profile?.userId===h.by?dashboard.profile.name:'教师'} · {teachingTimeLabel(h.at)}</AppText><AppText variant="caption" color={colors.mutedForeground}>{String(h.data.date)} · {String(h.data.start)}—{String(h.data.end)}</AppText><AppText>综合评分 {String(h.data.score)} / 5</AppText>{h.data.comment?<AppText>{String(h.data.comment)}</AppText>:null}{h.data.note?<View style={{gap:spacing[1]}}><AppText variant="caption" color={colors.mutedForeground}>备注（学生不可见）</AppText><AppText>{String(h.data.note)}</AppText></View>:null}</View>):null}</>:null}
    </Card> : <>
      <View style={[styles.layout, wide && styles.split]}>
        <View style={[styles.column, wide && styles.flex]}>
          {teacher ? <StudentPicker relations={dashboard.relations} value={student} onChange={id => { setStudent(id); calendarState.setSelectedDate(''); setVisibleCount(20); }} allowAll /> : null}
          <TeachingCalendar state={calendarState} dashboard={dashboard} student={student} onLesson={setView} />
        </View>
        <View style={[styles.column, wide && styles.flex]}>
          <TeachingGroup heading="上课记录" summary={`${records.length} 节`}>
            {records.length ? records.slice(0, visibleCount).map((item, index) => {
              const title = teacher ? `${dashboard.relations.find(relation => relation.studentId === item.studentId)?.name ?? '学生'} · ${teachingRecordTitle(item)}` : teachingRecordTitle(item);
              const time = [item.data.start, item.data.end].filter(Boolean).join('—') + (item.data.end! < item.data.start! ? '（次日）' : '');
              return <TeachingRow key={item.id} first={!index} onPress={() => setView(item)} title={title}
                detail={[lessonSummary(item.data.lessonType), item.data.date, time].filter(Boolean).join(' · ')}
                lead={<View style={[styles.dot, { backgroundColor: colorFor(item.studentId) }]} />}
                status={<TeachingStatus label="已上课" tone="completed"/>}/>;
            }) : <TeachingEmptyState embedded title="暂无课程记录" icon={CalendarDays} />}
          </TeachingGroup>
          {records.length > visibleCount ? <Button variant="outline" onPress={() => setVisibleCount(n => n + 20)}>加载更多记录</Button> : null}
        </View>
      </View>
    </>}
  </Screen>;
}

function LessonForm({ dashboard, onBack, onSubmit, initial, defaultStudentId }: { dashboard: TeachingDashboard; onBack: () => void; onSubmit: (draft: LessonDraft) => Promise<void>; initial?:TeachingItem; defaultStudentId?: string }) {
  const [id] = useState(()=>initial?.id??randomUUID()); const [studentId, setStudentId] = useState(initial?.studentId??defaultStudentId??dashboard.relations[0]?.studentId ?? '');
  const [openedAt] = useState(Date.now);
  const [date, setDate] = useState(() => initial?.data.date ?? localDate(new Date(openedAt - 3600000)));
  const [start, setStart] = useState(() => initial?.data.start ?? lessonClock(new Date(openedAt - 3600000)).time);
  const [end, setEnd] = useState(() => initial?.data.end ?? lessonClock(new Date(openedAt)).time);
  const nextNumber=(student:string)=>(dashboard.dossiers?.find(d=>d.studentId===student)?.historicalLessons??0)+(dashboard.dossiers?.find(d=>d.studentId===student)?.completedLessons??dashboard.items.filter(item=>countsAsRegularLesson(item)&&item.studentId===student).length)+1;
  const [lessonType,setLessonType]=useState<TeachingLessonType>(initial?.data.lessonType??'regular');
  const [manualNumbers, setManualNumbers] = useState<Partial<Record<TeachingLessonType,string>>>({});
  const suggestedNumber = () => {
    if (initial && (initial.data.lessonType ?? 'regular') === lessonType && initial.data.number) return initial.data.number;
    if (lessonType === 'regular') return nextNumber(studentId);
    return dashboard.items.reduce((next, item) =>
      item.kind === 'lesson' && item.studentId === studentId && item.data.lessonType === lessonType
        ? Math.max(next, (item.data.number ?? 0) + 1) : next, 1);
  };
  const number = manualNumbers[lessonType] ?? String(suggestedNumber());
  const numberLabel = lessonType === 'regular' ? '第几课时' : `${teachingLessonTypes[lessonType]}记录序号`;
  const [score, setScore] = useState(initial?String(initial.data.score):''); const [comment, setComment] = useState(initial?.data.comment??''); const [note, setNote] = useState(initial?.data.note??'');
  const [busy, setBusy] = useState(false); const lock = useRef(false);
  const save = async () => {
    if (lock.current) return;
    const draft = { id, lessonType, studentId, date, start, end, number: Number(number), score: score.trim() ? Number(score) : NaN, comment, note };
    const error = validateLesson(draft); if (error) { Alert.alert('请核对课程单', error); return; }
    lock.current = true; setBusy(true);
    try { await onSubmit(draft); } catch (error) { Alert.alert('课程单未提交', error instanceof Error ? error.message : '请稍后重试，已填写的内容会保留。'); }
    finally { lock.current = false; setBusy(false); }
  };
  return <Screen scroll keyboard header={<TopBar title={initial ? "修改课程单" : "填写课程单"} onBack={onBack} />} contentStyle={teachingStyles.page}>
    {!dashboard.relations.length ? <TeachingEmptyState title="暂无学生" icon={CalendarDays} /> : <>
      <AppText variant="cardTitle">学生</AppText>{initial?<AppText>{dashboard.relations.find(r=>r.studentId===studentId)?.name}</AppText>:<StudentPicker relations={dashboard.relations} value={studentId} onChange={value => { if (value !== studentId) { setStudentId(value); setManualNumbers({}); } }} />}
      <TeachingSelectField label="课程类型" value={lessonType} onChange={setLessonType} options={teachingLessonTypes} disabled={busy}/>
      <TextField label="上课日期（北京时间）" accessibilityLabel="上课日期" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" />
      <TextField label={numberLabel} accessibilityLabel={numberLabel} value={number}
        onChangeText={value => setManualNumbers(previous => ({...previous, [lessonType]: value}))} keyboardType="number-pad" />
      <AppText variant="caption" color={colors.mutedForeground}>{lessonType === 'regular' ? '本次计入 1 课时' : '单独记录，不计入常规课时'}</AppText>
      <View style={styles.row}><View style={styles.flex}><TextField label="开始时间" accessibilityLabel="开始时间" value={start} onChangeText={setStart} placeholder="HH:MM" /></View><View style={styles.flex}><TextField label="结束时间" accessibilityLabel="结束时间" value={end} onChangeText={setEnd} placeholder="HH:MM" /></View></View>

      <TextField label="评语（选填，学生可见）" accessibilityLabel="评语" value={comment} onChangeText={setComment} multiline maxLength={20000} />
      <TextField label="综合评分（必填，学生不可见）" accessibilityLabel="综合评分" value={score} onChangeText={setScore} keyboardType="decimal-pad" placeholder="0—5 分，可填写小数" />
      <TextField label="备注（选填，学生不可见）" accessibilityLabel="备注" value={note} onChangeText={setNote} multiline maxLength={20000} />
      <Button disabled={busy} onPress={() => void save()}>{busy ? '正在提交' : initial ? '保存修改' : '提交课程单'}</Button>
    </>}
  </Screen>;
}
const styles = StyleSheet.create({
  section: teachingStyles.section,
  layout: { gap: 16 },
  split: { flexDirection: 'row', alignItems: 'flex-start', gap: 22 },
  column: { gap: 12, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[2] },
  picker: { flexGrow: 0, flexShrink: 0, minHeight: 32, maxHeight: 52 },
  chips: { gap: 6, alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4.5, minHeight: 28, borderRadius: 99, backgroundColor: '#f5f5f7', paddingHorizontal: 9.5 },
  active: { backgroundColor: '#1d1d1f' },
  chipText: { color: '#3a3a3c', fontSize: 12, lineHeight: 16, fontWeight: '500' },
  activeText: { color: '#fff', fontWeight: '600' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  flex: { flex: 1 },
});
