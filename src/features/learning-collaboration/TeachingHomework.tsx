import { useLocalBack } from '@/components/navigation/useLocalBack';
import { teachingTrainingCounts, type TeachingTrainingGoal , TeachingDashboard, TeachingItem, TeachingMessage, TeachingTask } from '@icao/contracts/learning-collaboration';
import { TrainingGoalPicker, TrainingTask } from './TrainingTask';
import { topicLabels } from './training-labels';
import { TeachingGroup, TeachingRow, TeachingSegments, teachingStyles } from './TeachingControls';
import { teachingTimeLabel, teachingHomeworkStatus } from '@icao/contracts/learning-collaboration';
import { TeachingStatus, homeworkStatusLabels } from './TeachingStatus';
import { randomUUID } from 'expo-crypto';
import { useRef, useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen, TextField } from '@/components/ui';
import { ChevronDown, ChevronRight, ClipboardList, History, MessageCircle, Pencil, Plus, Users } from '@/components/ui/icons';
import { colors, radii, spacing } from '@/theme';
import { AudioMessageComposer } from './AudioMessageComposer';
import { TeachingMessageEntry as Message } from './TeachingMessageEntry';
import { useTeachingRead } from './TeachingUnread';
import { StudentPicker, localDate } from './TeachingLessons';
import { TeachingEmptyState } from './TeachingEmptyState';
import { TeachingHomeworkTemplates } from './TeachingHomeworkTemplates';

export type HomeworkDraft = { id: string; studentIds: string[]; title: string; tasks: string[]; trainings?: (TeachingTrainingGoal|null)[] };
export type HomeworkMessageDraft = { id: string; text: string; mediaIds: string[] };
export function homeworkCompleted(item: TeachingItem) { return Boolean(item.data.tasks?.length && item.data.tasks.every(task => task.submissions.length > 0)); }
const dateLabel = teachingTimeLabel;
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
  const pool = dashboard.items.filter(item => item.kind === 'homework' && item.status !== 'void' && (!filter || item.studentId === filter));
  const assignments = pool.filter(item => !statusFilter || teachingHomeworkStatus(item) === statusFilter);
  const filters = ['', 'pending', 'submitted', 'completed'].map((value, index) => ({
    value, label: ['全部', '待提交', '待批阅', '已完成'][index],
    count: value ? pool.filter(item => teachingHomeworkStatus(item) === value).length : pool.length,
  }));
  const item = dashboard.items.find(record => record.kind === 'homework' && record.id === view);
  useTeachingRead(!editing ? item : undefined);
  const personName = (id: string) => dashboard.profile?.userId === id ? dashboard.profile.name : dashboard.relations.find(r => teacher ? r.studentId === id : r.teacherId === id)?.name;
  const syncLock = useRef(false); const pendingIds = useRef(new Map<string, { fingerprint: string; id: string }>());
  const message = (key: string, text: string, mediaIds: string[]) => {
    const fingerprint = JSON.stringify([text, mediaIds]); const previous = pendingIds.current.get(key);
    const value = previous?.fingerprint === fingerprint ? previous : { fingerprint, id: randomUUID() }; pendingIds.current.set(key, value);
    return { id: value.id, text, mediaIds };
  };
  const back = useLocalBack(!editing && view !== 'list' && view !== 'create', () => {
    if (view === 'list') onBack();
    else setView('list');
  }, view);
  if (editing && item && onEdit) return <HomeworkForm dashboard={dashboard} initial={item} onBack={() => setEditing(false)} onSubmit={async draft => { await onEdit(item.id, { kind: 'requirements', title: draft.title, tasks: draft.tasks.map((text, i) => ({ id: item.data.tasks?.[i]?.id ?? randomUUID(), text })) }); setEditing(false); }} />;
  if (view === 'create') return <HomeworkForm dashboard={dashboard} onBack={() => setView('list')} onSubmit={async draft => { await onCreate(draft); setView('list'); }} />;
  const active = item?.status !== 'void';
  return <Screen scroll keyboard header={<TopBar title={item ? '作业详情' : teacher ? '作业管理' : '我的作业'} onBack={back} actionWidth={!item && teacher ? 104 : undefined} right={!item && teacher ? <Button size="sm" onPress={() => setView('create')}>布置作业</Button> : undefined} />} contentStyle={styles.page}>
    {item ? <>
      <View style={styles.section}>
        <AppText variant="sectionTitle">{item.title}</AppText>
        <View style={styles.row}><AppText color={colors.mutedForeground}>{teacher ? dashboard.relations.find(relation => relation.studentId === item.studentId)?.name : dashboard.relations.find(relation => relation.teacherId === item.teacherId)?.name}</AppText><HomeworkStatus item={item} /></View>
        <View style={styles.actions}>
          {teacher ? <Button size="sm" variant="outline" onPress={() => onStudentSpace(item.studentId, item.id)}>学习空间</Button> : dashboard.relations.some(relation => relation.teacherId === item.teacherId) ? <Button size="sm" variant="outline" disabled={syncing} onPress={() => {
            const relation = dashboard.relations.find(value => value.teacherId === item.teacherId)!;
            const run = async () => { if (syncLock.current) return; syncLock.current = true; setSyncing(true); try { await onSync(item.teacherId); } catch (error) { Alert.alert('未能同步', error instanceof Error ? error.message : '请稍后重试'); } finally { syncLock.current = false; setSyncing(false); } };
            if (!relation.sharedAt) Alert.alert('共享学习记录？', `将学习记录和已保存的录音分享给${relation.name}。同步不会代替提交作业。`, [{ text: '取消', style: 'cancel' }, { text: '共享并同步', onPress: () => void run() }]); else void run();
          }}>{syncing ? '正在同步' : '同步学习'}</Button> : null}
          {teacher && onEdit && active ? <Button size="sm" variant="outline" leading={<Pencil size={16} color={colors.mutedForeground} />} onPress={() => setEditing(true)}>修改要求</Button> : null}
        </View>
      </View>
      {item.data.requirementsUpdatedAt && <AppText color={colors.mutedForeground}>要求已更新 · {dateLabel(item.data.requirementsUpdatedAt)}，此前提交已保留</AppText>}
      {item.data.tasks?.map((task, index) => <TaskBlock key={`${item.id}:${task.id}`} task={task} author={personName(item.studentId)} status={teachingHomeworkStatus({...item, data: {...item.data, tasks: [task]}})} number={index + 1} canSubmit={!teacher && active} onEdit={!teacher && onEdit && active && !task.training ? submission => text => onEdit(item.id, { kind: 'submission', taskId: task.id, message: { id: submission.id, text, mediaIds: submission.mediaIds } }) : undefined} onSubmit={async (text, ids) => { await onSubmitTask(item.id, task.id, message(task.id, text, ids)); pendingIds.current.delete(task.id); }} />)}
      <FeedbackBlock key={`feedback:${item.id}`} messages={item.data.messages ?? []} author={personName(item.teacherId)} canWrite={teacher && active} onEdit={teacher && onEdit && active ? entry => text => onEdit(item.id, { kind: 'feedback', message: { id: entry.id, text, mediaIds: entry.mediaIds } }) : undefined} onSubmit={async (text, ids) => { await onFeedback(item.id, message(item.id, text, ids)); pendingIds.current.delete(item.id); }} />
      {item.data.history?.length ? <Card style={styles.section}><Disclosure label={`修改记录（${item.data.history.length}）`} icon><View style={styles.section}>{[...item.data.history].reverse().map((h, n) => <Revision key={`${h.at}:${n}`} number={item.data.history!.length - n} at={h.at} data={h.data} />)}</View></Disclosure></Card> : null}
    </> : <>
      {teacher ? <View style={styles.section}><StudentPicker relations={dashboard.relations} value={filter} onChange={setFilter} allowAll /></View> : null}
      <TeachingSegments choices={filters} selected={statusFilter} onSelect={setStatusFilter}/>
      <TeachingGroup heading={statusFilter ? filters.find(f => f.value === statusFilter)!.label + '作业' : '全部作业'} summary={`${assignments.length} 份`}>
        {assignments.length ? assignments.map((value, index) => <TeachingRow key={value.id} first={!index} title={value.title} unread={value.unread}
          detail={`${teacher ? `${personName(value.studentId) || '学生'} · ` : ''}${value.data.tasks?.filter(task => task.submissions.length).length ?? 0} / ${value.data.tasks?.length ?? 0} 项已提交`}
          onPress={() => setView(value.id)} status={<HomeworkStatus item={value} />}/>) : <TeachingEmptyState embedded title="暂无作业" icon={ClipboardList} />}
      </TeachingGroup>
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
function TaskBlock({ task, author, status, number, canSubmit, onEdit, onSubmit }: { task: TeachingTask; author?: string; status: ReturnType<typeof teachingHomeworkStatus>; number: number; canSubmit: boolean; onEdit?: (message: TeachingMessage) => EditMessage; onSubmit: (text: string, ids: string[]) => Promise<void> }) {
  const [composing, setComposing] = useState(false);
  const latest = task.submissions.at(-1); const earlier = task.submissions.slice(0, -1);
  return <Card style={styles.task}>
    <View style={styles.row}><AppText variant="cardTitle">任务 {number}</AppText><TeachingStatus label={homeworkStatusLabels[status]} tone={status === 'completed' ? 'completed' : status === 'submitted' ? 'pending' : 'neutral'} /></View>
    <AppText style={styles.requirement}>{task.text}</AppText>
    {latest ? <View style={styles.submission}><AppText variant="button">最新提交</AppText><Message value={latest} author={author} onEdit={onEdit?.(latest)} /></View> : null}
    {earlier.length ? <Disclosure label={`此前提交（${earlier.length}）`}><View style={styles.section}>{[...earlier].reverse().map(entry => <View key={entry.id} style={styles.revision}><Message value={entry} author={author} onEdit={onEdit?.(entry)} /></View>)}</View></Disclosure> : null}
    {task.training ? <TrainingTask task={task} canPractice={canSubmit}/> : canSubmit ? composing ? <View style={styles.editor}><View style={styles.row}><AppText variant="button">{latest ? '补交作业' : '提交作业'}</AppText><Button size="sm" variant="outline" onPress={() => setComposing(false)}>收起</Button></View><AudioMessageComposer allowFiles placeholder="填写作业内容…" label="提交" onSubmit={async (text, ids) => { await onSubmit(text, ids); setComposing(false); }} /></View> : <Button style={styles.action} variant={latest ? 'outline' : 'primary'} onPress={() => setComposing(true)}>{latest ? '补交作业' : '提交作业'}</Button> : null}
  </Card>;
}
function FeedbackBlock({ messages, author, canWrite, onEdit, onSubmit }: { messages: TeachingMessage[]; author?: string; canWrite: boolean; onEdit?: (message: TeachingMessage) => EditMessage; onSubmit: (text: string, ids: string[]) => Promise<void> }) {
  const [composing, setComposing] = useState(false); const latest = messages.at(-1); const earlier = messages.slice(0, -1);
  return <Card style={styles.task}><View style={styles.row}><AppText variant="cardTitle">老师评语</AppText>{canWrite ? <Button size="sm" variant="outline" leading={<Plus size={16} color={colors.foreground} />} onPress={() => setComposing(value => !value)}>{composing ? '收起' : '写评语'}</Button> : null}</View>
    {latest ? <Message value={latest} author={author} onEdit={onEdit?.(latest)} /> : !composing ? <TeachingEmptyState embedded title="暂无评语" icon={MessageCircle} /> : null}
    {earlier.length ? <Disclosure label={`此前评语（${earlier.length}）`}><View style={styles.section}>{[...earlier].reverse().map(entry => <View key={entry.id} style={styles.revision}><Message value={entry} author={author} onEdit={onEdit?.(entry)} /></View>)}</View></Disclosure> : null}
    {canWrite && composing ? <AudioMessageComposer placeholder="写下评语…" label="发布评语" onSubmit={async (text, ids) => { await onSubmit(text, ids); setComposing(false); }} /> : null}
  </Card>;
}
function Revision({ number, at, data }: { number: number; at: string; data: Record<string, unknown> }) {
  const old = data as TeachingItem['data'] & { title?: string };
  return <View style={styles.revision}><Disclosure label={`修订 ${number} · ${dateLabel(at)}`}><View style={styles.section}>{old.title ? <AppText variant="cardTitle">{old.title}</AppText> : null}{old.tasks?.map((task, i) => <View key={task.id} style={styles.revisionTask}><AppText variant="button">任务 {i + 1}</AppText><AppText>{task.text}</AppText>{task.submissions.map(entry => <Message key={entry.id} value={entry} />)}</View>)}{old.messages?.length ? <View style={styles.section}><AppText variant="button">老师评语</AppText>{old.messages.map(entry => <Message key={entry.id} value={entry} />)}</View> : null}</View></Disclosure></View>;
}
function HomeworkForm({ dashboard, onBack, onSubmit, initial }: { initial?: TeachingItem; dashboard: TeachingDashboard; onBack: () => void; onSubmit: (draft: HomeworkDraft) => Promise<void> }) {
  const [id] = useState(() => initial?.id ?? randomUUID()); const [studentIds, setStudentIds] = useState<string[]>(initial ? [initial.studentId] : dashboard.relations[0] ? [dashboard.relations[0].studentId] : []); const [selectingTemplate, setSelectingTemplate] = useState(false);
  const [title, setTitle] = useState(initial?.title ?? `${localDate().slice(5).replace('-', ' 月 ')} 日作业`); const [tasks, setTasks] = useState(initial?.data.tasks?.map(t => t.text) ?? ['']); const [busy, setBusy] = useState(false); const lock = useRef(false);
  const [goals,setGoals] = useState<(TeachingTrainingGoal|null)[]>([]);
  const submit = async () => {
    if (goals.some(goal => goal && (!Number.isInteger(goal.count) || goal.count < 1 || goal.count > teachingTrainingCounts[goal.topicId]))) {
      Alert.alert('请核对练习条数','练习条数需要在所选专项的范围内。'); return;
    }
    const requirements = tasks.map((text,i) => text.trim() || (goals[i] ? topicLabels[goals[i]!.topicId] : ''));
    if (lock.current) return; if (!studentIds.length || !title.trim() || requirements.some(task => !task.trim())) { Alert.alert('请补全作业', '请选择学生，填写作业标题及每条任务。'); return; }
    lock.current = true; setBusy(true);
    try { await onSubmit({ id, studentIds, title: title.trim(), tasks: requirements, ...(!initial && goals.some(Boolean) ? { trainings: tasks.map((_,i)=>goals[i] ?? null) } : {}) }); }
    catch (error) { Alert.alert('作业未发布', error instanceof Error ? error.message : '请稍后重试，已填写内容会保留。'); }
    finally { lock.current = false; setBusy(false); }
  };
  useLocalBack(!selectingTemplate, () => { if (!busy) onBack(); });
  if (selectingTemplate) return <TeachingHomeworkTemplates onBack={() => setSelectingTemplate(false)} onSelect={template => { setTitle(template.title); setTasks([...template.tasks]); setGoals([]); setSelectingTemplate(false); }} />;
  return <Screen scroll keyboard header={<TopBar title={initial ? '修改作业要求' : '布置作业'} onBack={onBack} />} contentStyle={styles.page}>
    {!dashboard.relations.length ? <TeachingEmptyState title="暂无学生" icon={Users} /> : <>
      <Card style={styles.section}><View style={styles.row}><AppText variant="cardTitle">学生{initial ? '' : ` · 已选 ${studentIds.length} 人`}</AppText>{!initial ? <Button size="sm" variant="outline" disabled={busy} onPress={() => setStudentIds(studentIds.length === dashboard.relations.length ? [] : dashboard.relations.map(relation => relation.studentId))}>{studentIds.length === dashboard.relations.length ? '取消全选' : '全选'}</Button> : null}</View><View style={styles.actions}>{dashboard.relations.filter(relation => !initial || relation.studentId === initial.studentId).map(relation => <Button key={relation.studentId} accessibilityState={{ selected: studentIds.includes(relation.studentId) }} variant={studentIds.includes(relation.studentId) ? 'primary' : 'outline'} disabled={busy || Boolean(initial)} onPress={() => setStudentIds(values => values.includes(relation.studentId) ? values.filter(id => id !== relation.studentId) : [...values, relation.studentId])}>{relation.name}</Button>)}</View></Card>{!initial ? <Button style={styles.action} variant="outline" onPress={() => setSelectingTemplate(true)}>我的模板</Button> : null}
      <TextField label="作业标题" accessibilityLabel="作业标题" value={title} onChangeText={setTitle} maxLength={200} editable={!busy} />
      {tasks.map((task, index) => <Card key={index} style={styles.section}>{!initial && <TrainingGoalPicker index={index} goal={goals[index]} busy={busy} set={goal=>setGoals(old=>tasks.map((_,i)=>i===index?goal:old[i]??null))}/>}
      {initial?.data.tasks?.[index]?.training && <TrainingTask task={initial.data.tasks[index]!} canPractice={false}/>}
      <TextField label={`任务 ${index + 1}`} accessibilityLabel={`任务 ${index + 1}`} value={task} multiline maxLength={20000} editable={!busy} placeholder={goals[index]?"补充练习要求（选填）":"填写练习内容与提交要求"} onChangeText={text => setTasks(values => values.map((value, position) => position === index ? text : value))} />{tasks.length > (initial?.data.tasks?.length ?? 0) && index >= (initial?.data.tasks?.length ?? 0) && tasks.length > 1 ? <Button style={styles.action} variant="outline" disabled={busy} onPress={() => {setTasks(values => values.filter((_, position) => position !== index));setGoals(old=>old.filter((_,i)=>i!==index));}}>移除任务 {index + 1}</Button> : null}</Card>)}
      {tasks.length < 30 ? <Button style={styles.action} variant="outline" disabled={busy} leading={<Plus size={16} color={colors.foreground} />} onPress={() => setTasks(values => [...values, ''])}>添加任务</Button> : null}
      <Button style={styles.action} disabled={busy} onPress={() => void submit()}>{busy ? '正在发布' : initial ? '保存修改' : '发布作业'}</Button>
    </>}
  </Screen>;
}
const styles = StyleSheet.create({
  page: teachingStyles.page, section: { gap: 12 }, task: { gap: spacing[4] },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] }, actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing[2] },
  action: { alignSelf: 'flex-start', minWidth: 112 }, copy: { flex: 1, gap: spacing[1] }, requirement: { lineHeight: 25 },
  status: { alignSelf: 'center', backgroundColor: colors.muted, paddingHorizontal: spacing[2], paddingVertical: spacing[1], borderRadius: radii.full }, completed: { backgroundColor: colors.answerCorrectBackground },
  submission: { backgroundColor: colors.background, borderRadius: radii.md, padding: spacing[3], gap: spacing[2] }, message: { gap: spacing[2] },
  editor: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing[3], gap: spacing[3] }, disclosure: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: spacing[2] },
  revision: { borderTopColor: colors.border, borderTopWidth: 1, paddingTop: spacing[2] }, revisionTask: { gap: spacing[2], paddingVertical: spacing[2] },
});
