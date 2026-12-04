import { teachingHomeworkStatus } from '@icao/contracts/learning-collaboration';
import { TeachingStatus, homeworkStatusLabels } from './TeachingStatus';
import type { TeachingDashboard, TeachingItem, TeachingMessage, TeachingTask } from '@icao/contracts/learning-collaboration';
import { randomUUID } from 'expo-crypto';
import { useRef, useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen, TextField } from '@/components/ui';
import { ChevronDown, ChevronRight, ClipboardList, History, MessageCircle, Pencil, Plus, Users } from '@/components/ui/icons';
import { colors, radii, spacing } from '@/theme';
import { AudioMessageComposer } from './AudioMessageComposer';
import { MediaAttachment } from './MediaAttachment';
import { StudentPicker, localDate } from './TeachingLessons';
import { TeachingEmptyState } from './TeachingEmptyState';
import { TeachingHomeworkTemplates } from './TeachingHomeworkTemplates';

export type HomeworkDraft = { dueAt?:string; id: string; studentIds: string[]; title: string; tasks: string[] };
export type HomeworkMessageDraft = { id: string; text: string; mediaIds: string[] };
export function homeworkCompleted(item: TeachingItem) { return Boolean(item.data.tasks?.length && item.data.tasks.every(task => task.submissions.length > 0)); }
const dateLabel = (date: string) => new Date(date).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
type EditMessage = (text: string) => Promise<void>;
export function TeachingHomework({ dashboard, onBack, onCreate, onEdit, onSubmitTask, onFeedback, onStudentSpace, onSync, initialMode = 'list', initialItemId }: {
  dashboard: TeachingDashboard; onBack: () => void; onCreate: (value: HomeworkDraft) => Promise<void>;
  onSubmitTask: (itemId: string, taskId: string, value: HomeworkMessageDraft) => Promise<void>;
  onFeedback: (itemId: string, value: HomeworkMessageDraft) => Promise<void>;
  onStudentSpace: (studentId: string, homeworkId: string) => void; onSync: (teacherId: string) => Promise<void>;
  onEdit?: (id: string, body: unknown) => Promise<void>; initialMode?: 'list' | 'create'; initialItemId?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [view, setView] = useState(initialMode === 'create' ? 'create' : initialItemId ?? 'list');
  const [statusFilter, setStatusFilter] = useState('');
  const [filter, setFilter] = useState(''); const [syncing, setSyncing] = useState(false);
  const teacher = dashboard.profile?.role === 'teacher';
  const assignments = dashboard.items.filter(item => item.kind === 'homework' && item.status !== 'void' && (!filter || item.studentId === filter) && (!statusFilter || teachingHomeworkStatus(item) === statusFilter));
  const item = dashboard.items.find(record => record.kind === 'homework' && record.id === view);
  const syncLock = useRef(false); const pendingIds = useRef(new Map<string, { fingerprint: string; id: string }>());
  const message = (key: string, text: string, mediaIds: string[]) => {
    const fingerprint = JSON.stringify([text, mediaIds]); const previous = pendingIds.current.get(key);
    const value = previous?.fingerprint === fingerprint ? previous : { fingerprint, id: randomUUID() }; pendingIds.current.set(key, value);
    return { id: value.id, text, mediaIds };
  };
  if (editing && item && onEdit) return <HomeworkForm dashboard={dashboard} initial={item} onBack={() => setEditing(false)} onSubmit={async draft => { await onEdit(item.id, { kind: 'requirements', title: draft.title, dueAt:draft.dueAt??'', tasks: draft.tasks.map((text, i) => ({ id: item.data.tasks?.[i]?.id ?? randomUUID(), text })) }); setEditing(false); }} />;
  if (view === 'create') return <HomeworkForm dashboard={dashboard} onBack={() => setView('list')} onSubmit={async draft => { await onCreate(draft); setView('list'); }} />;
  const active = item?.status !== 'void';
  return <Screen scroll keyboard header={<TopBar title={item ? '作业详情' : teacher ? '作业管理' : '我的作业'} onBack={() => view === 'list' ? onBack() : setView('list')} actionWidth={!item && teacher ? 104 : undefined} right={!item && teacher ? <Button size="sm" onPress={() => setView('create')}>布置作业</Button> : undefined} />} contentStyle={styles.page}>
    {item ? <>
      <View style={styles.section}>
        <AppText variant="sectionTitle">{item.title}</AppText>{item.data.dueAt?<AppText variant="caption">截止：{new Date(item.data.dueAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}（北京时间）</AppText>:null}
        <View style={styles.row}><AppText color={colors.mutedForeground}>{teacher ? dashboard.relations.find(relation => relation.studentId === item.studentId)?.name : dashboard.relations.find(relation => relation.teacherId === item.teacherId)?.name}</AppText><HomeworkStatus item={item} /></View>
        <View style={styles.actions}>
          {teacher ? <Button variant="outline" onPress={() => onStudentSpace(item.studentId, item.id)}>学习空间</Button> : dashboard.relations.some(relation => relation.teacherId === item.teacherId) ? <Button variant="outline" disabled={syncing} onPress={() => {
            const relation = dashboard.relations.find(value => value.teacherId === item.teacherId)!;
            const run = async () => { if (syncLock.current) return; syncLock.current = true; setSyncing(true); try { await onSync(item.teacherId); } catch (error) { Alert.alert('未能同步', error instanceof Error ? error.message : '请稍后重试'); } finally { syncLock.current = false; setSyncing(false); } };
            if (!relation.sharedAt) Alert.alert('共享学习记录？', `将学习记录和已保存的录音分享给${relation.name}。同步不会代替提交作业。`, [{ text: '取消', style: 'cancel' }, { text: '共享并同步', onPress: () => void run() }]); else void run();
          }}>{syncing ? '正在同步' : '同步学习'}</Button> : null}
          {teacher && onEdit && active ? <Button variant="outline" leading={<Pencil size={16} color={colors.mutedForeground} />} onPress={() => setEditing(true)}>修改要求</Button> : null}
        </View>
      </View>
      {item.data.tasks?.map((task, index) => <TaskBlock key={`${item.id}:${task.id}`} task={task} status={teachingHomeworkStatus({...item, data: {...item.data, tasks: [task]}})} number={index + 1} canSubmit={!teacher && active} onEdit={!teacher && onEdit && active ? submission => text => onEdit(item.id, { kind: 'submission', taskId: task.id, message: { id: submission.id, text, mediaIds: submission.mediaIds } }) : undefined} onSubmit={async (text, ids) => { await onSubmitTask(item.id, task.id, message(task.id, text, ids)); pendingIds.current.delete(task.id); }} />)}
      <FeedbackBlock key={`feedback:${item.id}`} messages={item.data.messages ?? []} canWrite={teacher && active} onEdit={teacher && onEdit && active ? entry => text => onEdit(item.id, { kind: 'feedback', message: { id: entry.id, text, mediaIds: entry.mediaIds } }) : undefined} onSubmit={async (text, ids) => { await onFeedback(item.id, message(item.id, text, ids)); pendingIds.current.delete(item.id); }} />
      {item.data.history?.length ? <Card style={styles.section}><Disclosure label={`修改记录（${item.data.history.length}）`} icon><View style={styles.section}>{[...item.data.history].reverse().map((h, n) => <Revision key={`${h.at}:${n}`} number={item.data.history!.length - n} at={h.at} data={h.data} />)}</View></Disclosure></Card> : null}
    </> : <>
      {teacher ? <View style={styles.section}><StudentPicker relations={dashboard.relations} value={filter} onChange={setFilter} allowAll /></View> : null}
      {teacher ? <View style={styles.actions}>{[['', '全部作业'], ['pending', '待提交'], ['submitted', '待批阅'], ['completed', '已完成']].map(([value, label]) => <Button key={value} size="sm" variant={statusFilter === value ? 'primary' : 'outline'} onPress={() => setStatusFilter(value)}>{label}</Button>)}</View> : null}
      {assignments.length ? assignments.map(value => <Pressable accessibilityRole="button" key={value.id} onPress={() => setView(value.id)}><Card style={styles.row}><View style={styles.copy}><AppText variant="cardTitle">{value.title}</AppText><AppText variant="caption">{teacher ? `${dashboard.relations.find(relation => relation.studentId === value.studentId)?.name ?? '学生'} · ` : ''}{value.data.tasks?.filter(task => task.submissions.length).length ?? 0} / {value.data.tasks?.length ?? 0} 项已提交</AppText></View><HomeworkStatus item={value} /><ChevronRight size={18} color={colors.mutedForeground} /></Card></Pressable>) : <TeachingEmptyState title="暂无作业" icon={ClipboardList} />}
    </>}
  </Screen>;
}
function HomeworkStatus({ item }: { item: TeachingItem }) {
  const status = teachingHomeworkStatus(item);
  return <TeachingStatus label={homeworkStatusLabels[status]} tone={status === 'completed' ? 'completed' : status === 'submitted' ? 'pending' : 'neutral'} />;
}
function Disclosure({ label, children, icon = false }: { label: string; children: ReactNode; icon?: boolean }) {
  const [open, setOpen] = useState(false);
  return <View style={styles.section}><Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} onPress={() => setOpen(value => !value)} style={styles.disclosure}>{icon ? <History size={18} color={colors.mutedForeground} /> : null}<AppText variant="button" style={styles.copy}>{label}</AppText>{open ? <ChevronDown size={18} color={colors.mutedForeground} /> : <ChevronRight size={18} color={colors.mutedForeground} />}</Pressable>{open ? children : null}</View>;
}
function TaskBlock({ task, status, number, canSubmit, onEdit, onSubmit }: { task: TeachingTask; status: ReturnType<typeof teachingHomeworkStatus>; number: number; canSubmit: boolean; onEdit?: (message: TeachingMessage) => EditMessage; onSubmit: (text: string, ids: string[]) => Promise<void> }) {
  const [composing, setComposing] = useState(false);
  const latest = task.submissions.at(-1); const earlier = task.submissions.slice(0, -1);
  return <Card style={styles.task}>
    <View style={styles.row}><AppText variant="cardTitle">任务 {number}</AppText><TeachingStatus label={homeworkStatusLabels[status]} tone={status === 'completed' ? 'completed' : status === 'submitted' ? 'pending' : 'neutral'} /></View>
    <AppText style={styles.requirement}>{task.text}</AppText>
    {latest ? <View style={styles.submission}><AppText variant="caption" color={colors.mutedForeground}>最新提交</AppText><Message value={latest} onEdit={onEdit?.(latest)} /></View> : null}
    {earlier.length ? <Disclosure label={`此前提交（${earlier.length}）`}><View style={styles.section}>{[...earlier].reverse().map(entry => <Message key={entry.id} value={entry} onEdit={onEdit?.(entry)} />)}</View></Disclosure> : null}
    {canSubmit ? composing ? <View style={styles.editor}><View style={styles.row}><AppText variant="button">{latest ? '补交作业' : '提交作业'}</AppText><Button variant="outline" onPress={() => setComposing(false)}>收起</Button></View><AudioMessageComposer allowFiles placeholder="填写作业内容…" label="提交" onSubmit={async (text, ids) => { await onSubmit(text, ids); setComposing(false); }} /></View> : <Button style={styles.action} variant={latest ? 'outline' : 'primary'} onPress={() => setComposing(true)}>{latest ? '补交作业' : '提交作业'}</Button> : null}
  </Card>;
}
function FeedbackBlock({ messages, canWrite, onEdit, onSubmit }: { messages: TeachingMessage[]; canWrite: boolean; onEdit?: (message: TeachingMessage) => EditMessage; onSubmit: (text: string, ids: string[]) => Promise<void> }) {
  const [composing, setComposing] = useState(false); const latest = messages.at(-1); const earlier = messages.slice(0, -1);
  return <Card style={styles.task}><View style={styles.row}><AppText variant="cardTitle">老师评语</AppText>{canWrite ? <Button variant="outline" leading={<Plus size={16} color={colors.foreground} />} onPress={() => setComposing(value => !value)}>{composing ? '收起' : '写评语'}</Button> : null}</View>
    {latest ? <Message value={latest} onEdit={onEdit?.(latest)} /> : !composing ? <TeachingEmptyState embedded title="暂无评语" icon={MessageCircle} /> : null}
    {earlier.length ? <Disclosure label={`此前评语（${earlier.length}）`}><View style={styles.section}>{[...earlier].reverse().map(entry => <Message key={entry.id} value={entry} onEdit={onEdit?.(entry)} />)}</View></Disclosure> : null}
    {canWrite && composing ? <AudioMessageComposer placeholder="写下评语…" label="发布评语" onSubmit={async (text, ids) => { await onSubmit(text, ids); setComposing(false); }} /> : null}
  </Card>;
}
function Message({ value, onEdit }: { value: TeachingMessage; onEdit?: EditMessage }) {
  const [editing, setEditing] = useState(false); const [text, setText] = useState(value.text); const [busy, setBusy] = useState(false);
  return <View style={styles.message}>
    <View style={styles.row}><AppText variant="caption" color={colors.mutedForeground}>{dateLabel(value.createdAt)}</AppText>{onEdit && !editing ? <Button variant="outline" leading={<Pencil size={14} color={colors.mutedForeground} />} onPress={() => { setText(value.text); setEditing(true); }}>修改</Button> : null}</View>
    {editing ? <><TextField label="修改文字" accessibilityLabel="修改文字" value={text} onChangeText={setText} multiline /><View style={styles.actions}><Button disabled={busy} onPress={async () => { setBusy(true); try { await onEdit?.(text); setEditing(false); } catch (e) { Alert.alert('修改失败', e instanceof Error ? e.message : '请重试'); } finally { setBusy(false); } }}>保存修改</Button><Button disabled={busy} variant="outline" onPress={() => setEditing(false)}>取消</Button></View></> : value.text ? <AppText>{value.text}</AppText> : null}
    {value.mediaIds.map(id => <MediaAttachment key={id} id={id} compact />)}
  </View>;
}
function Revision({ number, at, data }: { number: number; at: string; data: Record<string, unknown> }) {
  const old = data as TeachingItem['data'] & { title?: string };
  return <View style={styles.revision}><Disclosure label={`修订 ${number} · ${dateLabel(at)}`}><View style={styles.section}>{old.title ? <AppText variant="cardTitle">{old.title}</AppText> : null}{old.tasks?.map((task, i) => <View key={task.id} style={styles.revisionTask}><AppText variant="button">任务 {i + 1}</AppText><AppText>{task.text}</AppText>{task.submissions.map(entry => <Message key={entry.id} value={entry} />)}</View>)}{old.messages?.length ? <View style={styles.section}><AppText variant="button">老师评语</AppText>{old.messages.map(entry => <Message key={entry.id} value={entry} />)}</View> : null}</View></Disclosure></View>;
}
function HomeworkForm({ dashboard, onBack, onSubmit, initial }: { initial?: TeachingItem; dashboard: TeachingDashboard; onBack: () => void; onSubmit: (draft: HomeworkDraft) => Promise<void> }) {
  const [id] = useState(() => initial?.id ?? randomUUID()); const [studentIds, setStudentIds] = useState<string[]>(initial ? [initial.studentId] : dashboard.relations[0] ? [dashboard.relations[0].studentId] : []); const [selectingTemplate, setSelectingTemplate] = useState(false);
  const [title, setTitle] = useState(initial?.title ?? `${localDate().slice(5).replace('-', ' 月 ')} 日作业`); const [tasks, setTasks] = useState(initial?.data.tasks?.map(t => t.text) ?? ['']); const [busy, setBusy] = useState(false); const lock = useRef(false);
  const [deadline,setDeadline]=useState(initial?.data.dueAt?new Date(Date.parse(initial.data.dueAt)+8*3600000).toISOString().slice(0,16).replace('T',' '):'');
  const submit = async () => {
    if (lock.current) return; if (!studentIds.length || !title.trim() || tasks.some(task => !task.trim())) { Alert.alert('请补全作业', '请选择学生，填写作业标题及每条任务。'); return; }
    const raw=deadline.trim().replace('T',' '), parsed=raw?new Date(raw.replace(' ','T')+':00+08:00'):undefined;
    if(raw&&(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(raw)||!Number.isFinite(parsed!.getTime())||new Date(parsed!.getTime()+8*3600000).toISOString().slice(0,16).replace('T',' ')!==raw)){Alert.alert('请核对截止时间','请填写 YYYY-MM-DD HH:MM，或留空。');return;}
    lock.current = true; setBusy(true);
    try { await onSubmit({ id, dueAt:parsed?.toISOString(), studentIds, title: title.trim(), tasks: tasks.map(task => task.trim()) }); }
    catch (error) { Alert.alert('作业未发布', error instanceof Error ? error.message : '请稍后重试，已填写内容会保留。'); }
    finally { lock.current = false; setBusy(false); }
  };
  if (selectingTemplate) return <TeachingHomeworkTemplates onBack={() => setSelectingTemplate(false)} onSelect={template => { setTitle(template.title); setTasks([...template.tasks]); setSelectingTemplate(false); }} />;
  return <Screen scroll keyboard header={<TopBar title={initial ? '修改作业要求' : '布置作业'} onBack={onBack} />} contentStyle={styles.page}>
    {!dashboard.relations.length ? <TeachingEmptyState title="暂无学生" icon={Users} /> : <>
      <Card style={styles.section}><View style={styles.row}><AppText variant="cardTitle">学生{initial ? '' : ` · 已选 ${studentIds.length} 人`}</AppText>{!initial ? <Button variant="outline" disabled={busy} onPress={() => setStudentIds(studentIds.length === dashboard.relations.length ? [] : dashboard.relations.map(relation => relation.studentId))}>{studentIds.length === dashboard.relations.length ? '取消全选' : '全选'}</Button> : null}</View><View style={styles.actions}>{dashboard.relations.filter(relation => !initial || relation.studentId === initial.studentId).map(relation => <Button key={relation.studentId} accessibilityState={{ selected: studentIds.includes(relation.studentId) }} variant={studentIds.includes(relation.studentId) ? 'primary' : 'outline'} disabled={busy || Boolean(initial)} onPress={() => setStudentIds(values => values.includes(relation.studentId) ? values.filter(id => id !== relation.studentId) : [...values, relation.studentId])}>{relation.name}</Button>)}</View></Card>{!initial ? <Button style={styles.action} variant="outline" onPress={() => setSelectingTemplate(true)}>我的模板</Button> : null}
      <TextField label="作业标题" accessibilityLabel="作业标题" value={title} onChangeText={setTitle} maxLength={200} editable={!busy} />
      <TextField label="截止时间（选填，北京时间）" accessibilityLabel="截止时间" value={deadline} onChangeText={setDeadline} placeholder="YYYY-MM-DD HH:MM" editable={!busy}/>
      {tasks.map((task, index) => <Card key={index} style={styles.section}><TextField label={`任务 ${index + 1}`} accessibilityLabel={`任务 ${index + 1}`} value={task} multiline maxLength={20000} editable={!busy} placeholder="填写练习内容与提交要求" onChangeText={text => setTasks(values => values.map((value, position) => position === index ? text : value))} />{tasks.length > (initial?.data.tasks?.length ?? 0) && index >= (initial?.data.tasks?.length ?? 0) && tasks.length > 1 ? <Button style={styles.action} variant="outline" disabled={busy} onPress={() => setTasks(values => values.filter((_, position) => position !== index))}>移除任务 {index + 1}</Button> : null}</Card>)}
      {tasks.length < 30 ? <Button style={styles.action} variant="outline" disabled={busy} leading={<Plus size={16} color={colors.foreground} />} onPress={() => setTasks(values => [...values, ''])}>添加任务</Button> : null}
      <Button style={styles.action} disabled={busy} onPress={() => void submit()}>{busy ? '正在发布' : initial ? '保存修改' : '发布作业'}</Button>
    </>}
  </Screen>;
}
const styles = StyleSheet.create({
  page: { gap: spacing[5], paddingVertical: spacing[5] }, section: { gap: spacing[3] }, task: { gap: spacing[4] },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] }, actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing[2] },
  action: { alignSelf: 'flex-start', minWidth: 112 }, copy: { flex: 1, gap: spacing[1] }, requirement: { lineHeight: 25 },
  status: { alignSelf: 'center', backgroundColor: colors.muted, paddingHorizontal: spacing[2], paddingVertical: spacing[1], borderRadius: radii.full }, completed: { backgroundColor: colors.answerCorrectBackground },
  submission: { backgroundColor: colors.background, borderRadius: radii.md, padding: spacing[3], gap: spacing[2] }, message: { gap: spacing[2] },
  editor: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing[3], gap: spacing[3] }, disclosure: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: spacing[2] },
  revision: { borderTopColor: colors.border, borderTopWidth: 1, paddingTop: spacing[2] }, revisionTask: { gap: spacing[2], paddingVertical: spacing[2] },
});
