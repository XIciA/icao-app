import { teachingTimeLabel } from '@icao/contracts/learning-collaboration';
import {teachingLessonTypes, countsAsRegularLesson, type TeachingLessonType, type TeachingDashboard, type TeachingItem, type TeachingRelation} from '@icao/contracts/learning-collaboration';
import {TeachingSelectField} from './TeachingSelectField';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen, TextField } from '@/components/ui';
import { CalendarDays, ChevronRight } from '@/components/ui/icons';
import { studentColor } from './TeachingCalendarMarker';
import { TeachingCalendar, useTeachingCalendarState } from './TeachingCalendar';
import { TeachingEmptyState } from './TeachingEmptyState';
import { colors, radii, spacing } from '@/theme';

export { studentColor } from './TeachingCalendarMarker';

export type LessonDraft = { lessonType?:TeachingLessonType; id: string; studentId: string; date: string; start: string; end: string; number: number; score: number; comment: string; note: string };
export function localDate(date = new Date()) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
const time = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
export function validateLesson(draft: LessonDraft, now = new Date()) {
  if (!draft.studentId) return '请选择学生。';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.end)) return '请填写有效的日期和时间。';
  const date = new Date(`${draft.date}T00:00:00+08:00`);
  if (!Number.isFinite(date.getTime()) || new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 10) !== draft.date) return '请填写有效的上课日期。';
  if (draft.start === draft.end) return '开始与结束时间不能相同。';
  let ended = new Date(`${draft.date}T${draft.end}:00+08:00`).getTime();
  if (draft.end < draft.start) ended += 86400000;
  if (ended > now.getTime()) return '课程单只记录已经结束的课程，请核对时间。';
  if (!Number.isInteger(draft.number) || draft.number < 1) return '课时序号应为正整数。';
  if (!Number.isFinite(draft.score) || draft.score < 0 || draft.score > 5) return '综合评分须在 0—5 分之间。';
  return undefined;
}

export function StudentPicker({ relations, value, onChange, allowAll = false }: { relations: TeachingRelation[]; value: string; onChange: (id: string) => void; allowAll?: boolean }) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.picker} contentContainerStyle={styles.chips}>
    {allowAll ? <Button size="sm" variant={!value ? 'primary' : 'outline'} onPress={() => onChange('')}>全部学生</Button> : null}
    {relations.map(item => <Button key={item.studentId} size="sm" variant={value === item.studentId ? 'primary' : 'outline'} onPress={() => onChange(item.studentId)}>{item.name}</Button>)}
  </ScrollView>;
}

export function TeachingLessons({ dashboard, onBack, onCreate, onEdit, initialMode = 'calendar', initialItemId, initialStudentId = '' }: {
  dashboard: TeachingDashboard; onBack: () => void; onCreate: (draft: LessonDraft) => Promise<void>; onEdit?:(id:string,draft:LessonDraft)=>Promise<void>; initialMode?: 'calendar' | 'create'; initialItemId?: string; initialStudentId?: string;
}) {
  const [selection, setView] = useState<'calendar' | 'create' | TeachingItem>(() => initialMode === 'create' ? 'create' : dashboard.items.find(item => item.id === initialItemId && item.kind === 'lesson') ?? 'calendar');
  const view = typeof selection === 'object' ? dashboard.items.find(item => item.id === selection.id) ?? 'calendar' : selection;
  const [editing,setEditing]=useState(false); const [historyOpen,setHistoryOpen]=useState(false);
  const calendarState = useTeachingCalendarState();
  const [createReturnsHome, setCreateReturnsHome] = useState(initialMode === 'create');
  const [visibleCount, setVisibleCount] = useState(20);
  const [student, setStudent] = useState(initialStudentId);
  const teacher = dashboard.profile?.role === 'teacher';
  const studentIds = [...new Set([...dashboard.relations.map(relation => relation.studentId), ...dashboard.items.filter(item => item.kind === 'lesson').map(item => item.studentId)])];
  const colorFor = (id: string) => studentColor(id, teacher ? studentIds : [id]);
  const lessons = dashboard.items.filter(item => item.kind === 'lesson' && item.status==='completed' && (!teacher || !student || item.studentId === student));
  const records = [...lessons].sort((a, b) => `${b.data.date} ${b.data.start}`.localeCompare(`${a.data.date} ${a.data.start}`));
  const back = () => (view === 'create' && createReturnsHome) || (typeof view === 'object' && view.id === initialItemId) ? onBack() : typeof view === 'object' || view === 'create' ? setView('calendar') : onBack();
  if(editing&&typeof view==='object'&&view.status==='completed')return <LessonForm dashboard={dashboard} initial={view} onBack={()=>setEditing(false)} onSubmit={async draft=>{await onEdit?.(view.id,draft);setEditing(false);if(initialItemId===view.id)onBack();else setView('calendar');}}/>;
  if (view === 'create') return <LessonForm dashboard={dashboard} defaultStudentId={student || undefined} onBack={back} onSubmit={async value => { await onCreate(value); if (createReturnsHome) onBack(); else setView('calendar'); }} />;
  return <Screen scroll header={<TopBar title="课程记录" onBack={back} actionWidth={teacher && view === 'calendar' ? 112 : undefined} right={teacher && view === 'calendar' ? <Button size="sm" onPress={() => { setCreateReturnsHome(false); setView('create'); }}>填写课程单</Button> : undefined} />} contentStyle={styles.page}>
    {typeof view === 'object' ? <Card style={styles.section}>
      <AppText variant="sectionTitle">{view.title}</AppText>{view.status === 'void' ? <AppText color={colors.mutedForeground}>已作废</AppText> : null}<AppText>{dashboard.relations.find(item => item.studentId === view.studentId)?.name ?? dashboard.profile?.name}</AppText>
      <AppText variant="caption" color={colors.mutedForeground}>{teachingLessonTypes[view.data.lessonType??'regular']}</AppText><AppText variant="caption" color={colors.mutedForeground}>{view.data.date}　{view.data.start}—{view.data.end}{view.data.end! < view.data.start! ? '（次日）' : ''}</AppText>
      {teacher ? <><AppText variant="cardTitle">综合评分</AppText><AppText>{view.data.score} / 5</AppText></> : null}
      <AppText variant="cardTitle">课后评语</AppText><AppText>{view.data.comment || '未填写评语'}</AppText>
      {teacher ? <><AppText variant="cardTitle">备注（学生不可见）</AppText><AppText>{view.data.note || '未填写备注'}</AppText></> : null}
      {teacher&&onEdit&&view.status==='completed'?<Button variant="outline" onPress={()=>setEditing(true)}>修改课程单</Button>:null}
      {teacher&&view.data.history?.length?<><Button size="sm" variant="outline" onPress={()=>setHistoryOpen(v=>!v)}>{historyOpen?'收起修改记录':`修改记录（${view.data.history.length}）`}</Button>{historyOpen?[...view.data.history].reverse().map((h,i)=><View key={`${h.at}:${i}`} style={{gap:spacing[2],paddingVertical:spacing[3],borderTopWidth:1,borderColor:colors.border}}><AppText variant="button">修订 {view.data.history!.length-i}</AppText><AppText variant="caption" color={colors.mutedForeground}>{dashboard.profile?.userId===h.by?dashboard.profile.name:'教师'} · {teachingTimeLabel(h.at)}</AppText><AppText variant="caption" color={colors.mutedForeground}>{String(h.data.date)} · {String(h.data.start)}—{String(h.data.end)}</AppText><AppText>综合评分 {String(h.data.score)} / 5</AppText>{h.data.comment?<AppText>{String(h.data.comment)}</AppText>:null}{h.data.note?<View style={{gap:spacing[1]}}><AppText variant="caption" color={colors.mutedForeground}>备注（学生不可见）</AppText><AppText>{String(h.data.note)}</AppText></View>:null}</View>):null}</>:null}
    </Card> : <>
      {teacher ? <StudentPicker relations={dashboard.relations} value={student} onChange={id => { setStudent(id); setVisibleCount(20); }} allowAll /> : null}
      <TeachingCalendar state={calendarState} dashboard={dashboard} student={student} onLesson={setView} />
      {teacher ? <View style={styles.legend}>{[...dashboard.relations].sort((a, b) => a.studentId.localeCompare(b.studentId)).filter(item => !student || item.studentId === student).map(item => <View key={item.studentId} style={styles.row}><View style={[styles.dot, { backgroundColor: colorFor(item.studentId) }]} /><AppText variant="caption">{item.name}</AppText></View>)}</View> : null}
      <View style={styles.row}><AppText variant="sectionTitle">上课记录</AppText><AppText>{records.length} 节</AppText></View>
      {records.length ? records.slice(0, visibleCount).map(item => <Pressable accessibilityRole="button" key={item.id} onPress={() => setView(item)}><Card style={styles.lesson}><View style={[styles.date, { borderLeftColor: colorFor(item.studentId) }]}><AppText variant="sectionTitle">{item.data.date?.slice(8)}</AppText><AppText variant="caption">{Number(item.data.date?.slice(5, 7))} 月</AppText></View><View style={styles.flex}><AppText variant="cardTitle">{teacher ? `${dashboard.relations.find(relation => relation.studentId === item.studentId)?.name ?? '学生'} · ` : ''}{item.title}</AppText><AppText variant="caption">{teachingLessonTypes[item.data.lessonType??'regular']} · {item.data.date} · {item.data.start}—{item.data.end}{item.data.end! < item.data.start! ? '（次日）' : ''}</AppText></View><AppText variant="caption">已上课</AppText><ChevronRight size={16} color={colors.mutedForeground} /></Card></Pressable>) : <TeachingEmptyState title="暂无课程记录" icon={CalendarDays} />}
      {records.length > visibleCount ? <Button variant="outline" onPress={() => setVisibleCount(n => n + 20)}>加载更多记录</Button> : null}
    </>}
  </Screen>;
}

function LessonForm({ dashboard, onBack, onSubmit, initial, defaultStudentId }: { dashboard: TeachingDashboard; onBack: () => void; onSubmit: (draft: LessonDraft) => Promise<void>; initial?:TeachingItem; defaultStudentId?: string }) {
  const [id] = useState(()=>initial?.id??randomUUID()); const [studentId, setStudentId] = useState(initial?.studentId??defaultStudentId??dashboard.relations[0]?.studentId ?? '');
  const [date, setDate] = useState(() => initial?.data.date ?? localDate(new Date(Date.now() - 3600000)));
  const [start, setStart] = useState(() => initial?.data.start ?? time(new Date(Date.now() - 3600000))); const [end, setEnd] = useState(() => initial?.data.end ?? time(new Date()));
  const nextNumber=(student:string)=>(dashboard.dossiers?.find(d=>d.studentId===student)?.historicalLessons??0)+(dashboard.dossiers?.find(d=>d.studentId===student)?.completedLessons??dashboard.items.filter(item=>countsAsRegularLesson(item)&&item.studentId===student).length)+1;
  const [lessonType,setLessonType]=useState<TeachingLessonType>(initial?.data.lessonType??'regular');
  const [number, setNumber] = useState(String(initial?.data.number??nextNumber(studentId)));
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
  return <Screen scroll keyboard header={<TopBar title="填写课程单" onBack={onBack} />} contentStyle={styles.page}>
    {!dashboard.relations.length ? <TeachingEmptyState title="暂无学生" icon={CalendarDays} /> : <>
      <AppText variant="cardTitle">学生</AppText>{initial?<AppText>{dashboard.relations.find(r=>r.studentId===studentId)?.name}</AppText>:<StudentPicker relations={dashboard.relations} value={studentId} onChange={value => { setStudentId(value); setNumber(String(nextNumber(value))); }} />}
      <TeachingSelectField label="课程类型" value={lessonType} onChange={setLessonType} options={teachingLessonTypes} disabled={busy}/>
      <TextField label="上课日期（北京时间）" accessibilityLabel="上课日期" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" />
      <TextField label="第几课时" accessibilityLabel="第几课时" value={number} onChangeText={setNumber} keyboardType="number-pad" />
      <View style={styles.row}><View style={styles.flex}><TextField label="开始时间" accessibilityLabel="开始时间" value={start} onChangeText={setStart} placeholder="HH:MM" /></View><View style={styles.flex}><TextField label="结束时间" accessibilityLabel="结束时间" value={end} onChangeText={setEnd} placeholder="HH:MM" /></View></View>

      <TextField label="评语（选填，学生可见）" accessibilityLabel="评语" value={comment} onChangeText={setComment} multiline maxLength={20000} />
      <TextField label="综合评分（必填，学生不可见）" accessibilityLabel="综合评分" value={score} onChangeText={setScore} keyboardType="decimal-pad" placeholder="0—5 分，可填写小数" />
      <TextField label="备注（选填，学生不可见）" accessibilityLabel="备注" value={note} onChangeText={setNote} multiline maxLength={20000} />
      <Button disabled={busy} onPress={() => void save()}>{busy ? '正在提交' : '提交课程单'}</Button>
    </>}
  </Screen>;
}
const styles = StyleSheet.create({
  page: { gap: spacing[4], paddingVertical: spacing[5] }, section: { gap: spacing[4] }, row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[2] },
  picker: { flexGrow: 0, flexShrink: 0, minHeight: 44, maxHeight: 52 }, chips: { gap: spacing[2], alignItems: 'center' }, calendar: { flexDirection: 'row', flexWrap: 'wrap' }, day: { width: `${100 / 7}%`, minHeight: 68, alignItems: 'center', justifyContent: 'center', borderRadius: radii.md },
  selectedDay: { backgroundColor: colors.primary08 }, touch: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, marker: { height: 24, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 10, height: 10, borderRadius: radii.full }, legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] }, flex: { flex: 1 },
  lesson: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] }, date: { borderLeftWidth: 3, paddingLeft: spacing[2], alignItems: 'center' },
});
