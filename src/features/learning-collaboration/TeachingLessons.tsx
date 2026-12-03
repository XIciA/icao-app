import type { TeachingDashboard, TeachingItem, TeachingRelation } from '@icao/contracts/learning-collaboration';
import { ANNOTATION_PALETTE } from '@icao/contracts/annotation-management';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen, TextField } from '@/components/ui';
import { ChevronLeft, ChevronRight } from '@/components/ui/icons';
import { colors, radii, spacing } from '@/theme';

export type LessonDraft = { id: string; studentId: string; date: string; start: string; end: string; number: number; score: number; comment: string; note: string };
const palette = [colors.primary, ANNOTATION_PALETTE.purple, ANNOTATION_PALETTE.teal, colors.accent, ANNOTATION_PALETTE.pink, ANNOTATION_PALETTE.indigo];
export function studentColor(id: string) { return palette[Array.from(id).reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 0) % palette.length]; }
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
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
    {allowAll ? <Button size="sm" variant={!value ? 'primary' : 'outline'} onPress={() => onChange('')}>全部学生</Button> : null}
    {relations.map(item => <Button key={item.studentId} size="sm" variant={value === item.studentId ? 'primary' : 'outline'} onPress={() => onChange(item.studentId)}>{item.name}</Button>)}
  </ScrollView>;
}

export function TeachingLessons({ dashboard, onBack, onCreate, onEdit, initialMode = 'calendar', initialItemId }: {
  dashboard: TeachingDashboard; onBack: () => void; onCreate: (draft: LessonDraft) => Promise<void>; onEdit?:(id:string,draft:LessonDraft)=>Promise<void>; initialMode?: 'calendar' | 'create'; initialItemId?: string;
}) {
  const [view, setView] = useState<'calendar' | 'create' | TeachingItem>(() => initialMode === 'create' ? 'create' : dashboard.items.find(item => item.id === initialItemId && item.kind === 'lesson') ?? 'calendar');
  const [editing,setEditing]=useState(false);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selectedDate, setSelectedDate] = useState('');
  const [student, setStudent] = useState('');
  const teacher = dashboard.profile?.role === 'teacher';
  const lessons = dashboard.items.filter(item => item.kind === 'lesson' && item.status==='completed' && (!teacher || !student || item.studentId === student));
  const prefix = localDate(month).slice(0, 7);
  const records = lessons.filter(item => item.data.date?.startsWith(prefix) && (!selectedDate || item.data.date === selectedDate)).sort((a, b) => `${b.data.date} ${b.data.start}`.localeCompare(`${a.data.date} ${a.data.start}`));
  const navigateMonth = (offset: number) => { setSelectedDate(''); setMonth(current => new Date(current.getFullYear(), current.getMonth() + offset, 1)); };
  const back = () => typeof view === 'object' || view === 'create' ? setView('calendar') : onBack();
  if(editing&&typeof view==='object')return <LessonForm dashboard={dashboard} initial={view} onBack={()=>setEditing(false)} onSubmit={async draft=>{await onEdit?.(view.id,draft);setEditing(false);setView('calendar');}}/>;
  if (view === 'create') return <LessonForm dashboard={dashboard} onBack={back} onSubmit={async value => { await onCreate(value); setView('calendar'); }} />;
  return <Screen scroll header={<TopBar title={typeof view === 'object' ? '课程记录' : '课表'} onBack={back} />} contentStyle={styles.page}>
    {typeof view === 'object' ? <Card style={styles.section}>
      <AppText variant="sectionTitle">{view.title}</AppText><AppText>{dashboard.relations.find(item => item.studentId === view.studentId)?.name ?? dashboard.profile?.name}</AppText>
      <AppText>{view.data.date}　{view.data.start}—{view.data.end}{view.data.end! < view.data.start! ? '（次日）' : ''}</AppText>
      {teacher ? <><AppText variant="cardTitle">综合评分</AppText><AppText>{view.data.score} / 5</AppText></> : null}
      <AppText variant="cardTitle">课后评语</AppText><AppText>{view.data.comment || '未填写评语'}</AppText>
      {teacher ? <><AppText variant="cardTitle">内部备注</AppText><AppText>{view.data.note || '未填写备注'}</AppText></> : null}
      {teacher&&onEdit?<Button variant="outline" onPress={()=>setEditing(true)}>修改课程单</Button>:null}
      {teacher?view.data.history?.map((h,i)=><AppText key={i} variant="caption">修改前：{h.at} · {String(h.data.date)} {String(h.data.start)}—{String(h.data.end)}，评分 {String(h.data.score)}，评语：{String(h.data.comment||'无')}，备注：{String(h.data.note||'无')}</AppText>):null}
    </Card> : <>
      {teacher ? <StudentPicker relations={dashboard.relations} value={student} onChange={setStudent} allowAll /> : null}
      <Card style={styles.section}>
        <View style={styles.row}><AppText variant="cardTitle">{month.getFullYear()} 年 {month.getMonth() + 1} 月</AppText><View style={styles.row}>
          <Pressable accessibilityRole="button" accessibilityLabel="上个月" style={styles.touch} onPress={() => navigateMonth(-1)}><ChevronLeft size={20} color={colors.foreground} /></Pressable>
          <Pressable accessibilityRole="button" style={styles.touch} onPress={() => { setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1)); setSelectedDate(''); }}><AppText>本月</AppText></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="下个月" style={styles.touch} onPress={() => navigateMonth(1)}><ChevronRight size={20} color={colors.foreground} /></Pressable>
        </View></View>
        <View style={styles.calendar}>{['一', '二', '三', '四', '五', '六', '日'].map(day => <View key={day} style={styles.day}><AppText color={colors.mutedForeground}>{day}</AppText></View>)}
          {Array.from({ length: Math.ceil(((month.getDay() + 6) % 7 + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7) * 7 }, (_, index) => {
            const day = index - (month.getDay() + 6) % 7 + 1;
            if (day < 1 || day > new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) return <View key={`empty-${index}`} style={styles.day} />;
            const date = `${prefix}-${String(day).padStart(2, '0')}`;
            const ids = [...new Set(lessons.filter(item => item.data.date === date).map(item => item.studentId))];
            return <Pressable key={date} accessibilityRole="button" accessibilityLabel={`${date}，${lessons.filter(item => item.data.date === date).length} 节已上课程`} accessibilityState={{ selected: selectedDate === date }} onPress={() => setSelectedDate(date)} style={[styles.day, selectedDate === date && styles.selectedDay]}>
              <AppText color={selectedDate === date ? colors.primary : colors.foreground}>{day}</AppText><View style={styles.dots}>{ids.map(id => <View key={id} style={[styles.dot, { backgroundColor: teacher ? studentColor(id) : colors.primary }]} />)}</View>
            </Pressable>;
          })}
        </View>
      </Card>
      {teacher ? <View style={styles.legend}>{dashboard.relations.filter(item => !student || item.studentId === student).map(item => <View key={item.studentId} style={styles.row}><View style={[styles.dot, { backgroundColor: studentColor(item.studentId) }]} /><AppText variant="caption">{item.name}</AppText></View>)}</View> : null}
      <View style={styles.row}><AppText variant="sectionTitle">{selectedDate ? `${selectedDate.slice(5)} · 已上课程` : '本月已上课程'}</AppText>{selectedDate ? <Button size="sm" variant="ghost" onPress={() => setSelectedDate('')}>显示整月</Button> : <AppText>{records.length} 节</AppText>}</View>
      {records.length ? records.map(item => <Pressable accessibilityRole="button" key={item.id} onPress={() => setView(item)}><Card style={styles.lesson}><View style={[styles.date, { borderLeftColor: teacher ? studentColor(item.studentId) : colors.primary }]}><AppText variant="sectionTitle">{item.data.date?.slice(8)}</AppText><AppText variant="caption">{Number(item.data.date?.slice(5, 7))} 月</AppText></View><View style={styles.flex}><AppText variant="cardTitle">{teacher ? `${dashboard.relations.find(relation => relation.studentId === item.studentId)?.name ?? '学生'} · ` : ''}{item.title}</AppText><AppText variant="caption">{item.data.start}—{item.data.end}{item.data.end! < item.data.start! ? '（次日）' : ''}</AppText></View><AppText variant="caption">已上课</AppText><ChevronRight size={16} color={colors.mutedForeground} /></Card></Pressable>) : <Card><AppText color={colors.mutedForeground}>这段时间没有已上课程</AppText></Card>}
      {teacher ? <Button onPress={() => setView('create')}>填写课程单</Button> : null}
    </>}
  </Screen>;
}

function LessonForm({ dashboard, onBack, onSubmit, initial }: { dashboard: TeachingDashboard; onBack: () => void; onSubmit: (draft: LessonDraft) => Promise<void>; initial?:TeachingItem }) {
  const [id] = useState(()=>initial?.id??randomUUID()); const [studentId, setStudentId] = useState(initial?.studentId??dashboard.relations[0]?.studentId ?? '');
  const [date, setDate] = useState(() => initial?.data.date ?? localDate(new Date(Date.now() - 3600000)));
  const [start, setStart] = useState(() => initial?.data.start ?? time(new Date(Date.now() - 3600000))); const [end, setEnd] = useState(() => initial?.data.end ?? time(new Date()));
  const nextNumber=(student:string)=>(dashboard.dossiers?.find(d=>d.studentId===student)?.historicalLessons??0)+(dashboard.dossiers?.find(d=>d.studentId===student)?.completedLessons??dashboard.items.filter(item=>item.kind==='lesson'&&item.status==='completed'&&item.studentId===student).length)+1;
  const [number, setNumber] = useState(String(initial?.data.number??nextNumber(studentId)));
  const [score, setScore] = useState(initial?String(initial.data.score):''); const [comment, setComment] = useState(initial?.data.comment??''); const [note, setNote] = useState(initial?.data.note??'');
  const [busy, setBusy] = useState(false); const lock = useRef(false);
  const save = async () => {
    if (lock.current) return;
    const draft = { id, studentId, date, start, end, number: Number(number), score: score.trim() ? Number(score) : NaN, comment, note };
    const error = validateLesson(draft); if (error) { Alert.alert('请核对课程单', error); return; }
    lock.current = true; setBusy(true);
    try { await onSubmit(draft); } catch (error) { Alert.alert('课程单未提交', error instanceof Error ? error.message : '请稍后重试，已填写的内容会保留。'); }
    finally { lock.current = false; setBusy(false); }
  };
  return <Screen scroll keyboard header={<TopBar title="填写课程单" onBack={onBack} />} contentStyle={styles.page}>
    {!dashboard.relations.length ? <Card><AppText>暂无学生，请联系管理员分配。</AppText></Card> : <>
      <AppText variant="cardTitle">学生</AppText>{initial?<AppText>{dashboard.relations.find(r=>r.studentId===studentId)?.name}</AppText>:<StudentPicker relations={dashboard.relations} value={studentId} onChange={value => { setStudentId(value); setNumber(String(nextNumber(value))); }} />}
      <TextField label="上课日期" accessibilityLabel="上课日期" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" />
      <TextField label="第几课时" accessibilityLabel="第几课时" value={number} onChangeText={setNumber} keyboardType="number-pad" />
      <View style={styles.row}><View style={styles.flex}><TextField label="开始时间" accessibilityLabel="开始时间" value={start} onChangeText={setStart} placeholder="HH:MM" /></View><View style={styles.flex}><TextField label="结束时间" accessibilityLabel="结束时间" value={end} onChangeText={setEnd} placeholder="HH:MM" /></View></View>
      <AppText variant="caption">结束时间早于开始时间时，按次日结束记录。时间按北京时间填写。</AppText>
      <TextField label="综合评分 · 必填" accessibilityLabel="综合评分" value={score} onChangeText={setScore} keyboardType="decimal-pad" placeholder="0—5 分，可填写小数" />
      <TextField label="评语 · 学生可见，选填" accessibilityLabel="评语" value={comment} onChangeText={setComment} multiline maxLength={20000} />
      <TextField label="内部备注 · 选填" accessibilityLabel="内部备注" value={note} onChangeText={setNote} multiline maxLength={20000} />
      <Button disabled={busy} onPress={() => void save()}>{busy ? '正在提交' : '提交课程单'}</Button>
    </>}
  </Screen>;
}
const styles = StyleSheet.create({
  page: { gap: spacing[4], paddingVertical: spacing[5] }, section: { gap: spacing[4] }, row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[2] },
  chips: { gap: spacing[2] }, calendar: { flexDirection: 'row', flexWrap: 'wrap' }, day: { width: `${100 / 7}%`, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radii.md },
  selectedDay: { backgroundColor: colors.primary08 }, touch: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, dots: { flexDirection: 'row', flexWrap: 'wrap', gap: 2, height: 8, overflow: 'hidden' },
  dot: { width: 6, height: 6, borderRadius: radii.full }, legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] }, flex: { flex: 1 },
  lesson: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] }, date: { borderLeftWidth: 3, paddingLeft: spacing[2], alignItems: 'center' },
});

export function LessonCalendarPreview({items,onOpen}:{items:TeachingItem[];onOpen:(id:string)=>void}){
 const [month,setMonth]=useState(()=>new Date(new Date().getFullYear(),new Date().getMonth(),1));const [day,setDay]=useState('');const prefix=localDate(month).slice(0,7);const records=items.filter(i=>i.data.date?.startsWith(prefix)&&(!day||i.data.date===day));
 return <Card style={styles.section}><View style={styles.row}><AppText variant="cardTitle">{month.getFullYear()} 年 {month.getMonth()+1} 月 · 已上课程</AppText><Button size="sm" variant="ghost" onPress={()=>{setMonth(m=>new Date(m.getFullYear(),m.getMonth()-1,1));setDay('');}}>上月</Button><Button size="sm" variant="ghost" onPress={()=>{setMonth(m=>new Date(m.getFullYear(),m.getMonth()+1,1));setDay('');}}>下月</Button></View><View style={styles.calendar}>{['一','二','三','四','五','六','日'].map(d=><View key={d} style={styles.day}><AppText>{d}</AppText></View>)}{Array.from({length:(month.getDay()+6)%7},(_,i)=><View key={`pad-${i}`} style={styles.day}/>)}{Array.from({length:new Date(month.getFullYear(),month.getMonth()+1,0).getDate()},(_,i)=>{const date=`${prefix}-${String(i+1).padStart(2,'0')}`;const count=items.filter(item=>item.data.date===date).length;return <Pressable key={date} accessibilityRole="button" accessibilityLabel={`${date}，${count} 节已上课程`} onPress={()=>setDay(day===date?'':date)} style={[styles.day,day===date&&styles.selectedDay]}><AppText>{i+1}</AppText>{count?<AppText variant="caption" color={colors.primary}>{count} 节</AppText>:null}</Pressable>;})}</View>{records.map(item=><Button key={item.id} variant="ghost" onPress={()=>onOpen(item.id)}>{item.data.date} · {item.title} · {item.data.start}—{item.data.end}</Button>)}{!records.length?<AppText>暂无课程记录</AppText>:null}</Card>;
}
