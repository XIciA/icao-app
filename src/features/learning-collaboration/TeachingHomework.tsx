import type { TeachingDashboard, TeachingItem, TeachingMessage } from '@icao/contracts/learning-collaboration';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen, TextField } from '@/components/ui';
import { ChevronRight, ClipboardList, MessageCircle, Users } from '@/components/ui/icons';
import { colors, spacing } from '@/theme';
import { AudioMessageComposer } from './AudioMessageComposer';
import { MediaAttachment } from './MediaAttachment';
import { StudentPicker, localDate } from './TeachingLessons';
import { TeachingEmptyState } from './TeachingEmptyState';

export type HomeworkDraft = { id: string; studentId: string; title: string; tasks: string[] };
export type HomeworkMessageDraft = { id: string; text: string; mediaIds: string[] };
export function homeworkCompleted(item: TeachingItem) { return Boolean(item.data.tasks?.length && item.data.tasks.every(task => task.submissions.length > 0)); }
export function TeachingHomework({ dashboard, onBack, onCreate, onEdit, onSubmitTask, onFeedback, onStudentSpace, onSync, initialMode = 'list', initialItemId }: {
  dashboard: TeachingDashboard; onBack: () => void; onCreate: (value: HomeworkDraft) => Promise<void>;
  onSubmitTask: (itemId: string, taskId: string, value: HomeworkMessageDraft) => Promise<void>;
  onFeedback: (itemId: string, value: HomeworkMessageDraft) => Promise<void>;
  onStudentSpace: (studentId: string, homeworkId: string) => void; onSync: (teacherId: string) => Promise<void>;
  onEdit?:(id:string,body:unknown)=>Promise<void>; initialMode?: 'list' | 'create'; initialItemId?: string;
}) {
  const [editing,setEditing]=useState(false);
  const [view, setView] = useState(initialMode === 'create' ? 'create' : initialItemId ?? 'list'); const [filter, setFilter] = useState(''); const [syncing, setSyncing] = useState(false);
  const teacher = dashboard.profile?.role === 'teacher'; const assignments = dashboard.items.filter(item => item.kind === 'homework' && item.status!=='void' && (!filter || item.studentId === filter));
  const item = dashboard.items.find(record => record.kind === 'homework' && record.id === view);
  const syncLock = useRef(false);
  const pendingIds = useRef(new Map<string, { fingerprint: string; id: string }>());
  const message = (key: string, text: string, mediaIds: string[]) => {
    const fingerprint = JSON.stringify([text, mediaIds]); const previous = pendingIds.current.get(key);
    const value = previous?.fingerprint === fingerprint ? previous : { fingerprint, id: randomUUID() }; pendingIds.current.set(key, value);
    return { id: value.id, text, mediaIds };
  };
  if(editing&&item&&onEdit)return <HomeworkForm dashboard={dashboard} initial={item} onBack={()=>setEditing(false)} onSubmit={async draft=>{await onEdit(item.id,{kind:'requirements',title:draft.title,tasks:draft.tasks.map((text,i)=>({id:item.data.tasks?.[i]?.id??randomUUID(),text}))});setEditing(false);}}/>;
  if (view === 'create') return <HomeworkForm dashboard={dashboard} onBack={() => setView('list')} onSubmit={async draft => { await onCreate(draft); setView('list'); }} />;
  return <Screen scroll keyboard header={<TopBar title={item ? '作业详情' : teacher ? '作业管理' : '我的作业'} onBack={() => view === 'list' ? onBack() : setView('list')} />} contentStyle={styles.page}>
    {item ? <>
      {teacher ? <Button variant="outline" onPress={() => onStudentSpace(item.studentId, item.id)}>查看该学生学习空间</Button> : dashboard.relations.some(relation => relation.teacherId === item.teacherId) ? <Button variant="outline" disabled={syncing} onPress={() => {
        const relation = dashboard.relations.find(value => value.teacherId === item.teacherId)!;
        const run = async () => { if (syncLock.current) return; syncLock.current = true; setSyncing(true); try { await onSync(item.teacherId); } catch (error) { Alert.alert('未能同步', error instanceof Error ? error.message : '请稍后重试'); } finally { syncLock.current = false; setSyncing(false); } };
        if (!relation.sharedAt) Alert.alert('开启学习共享？', `将本次五大题库的作答、标注、笔记和已保存录音同步给${relation.name}，老师只能查看。同步不会代替提交作业。`, [{ text: '取消', style: 'cancel' }, { text: '开启并同步', onPress: () => void run() }]); else void run();
      }}>{syncing ? '正在同步' : '同步学习状态给老师'}</Button> : null}
      <View style={styles.section}><AppText variant="sectionTitle">{item.title}</AppText><AppText color={colors.mutedForeground}>{teacher ? dashboard.relations.find(relation => relation.studentId === item.studentId)?.name : dashboard.relations.find(relation => relation.teacherId === item.teacherId)?.name} · {homeworkCompleted(item) ? '已全部提交' : '待提交'}</AppText></View>
      {teacher&&onEdit?<Button variant="outline" onPress={()=>setEditing(true)}>修改作业要求</Button>:null}
      {item.data.tasks?.map((task, index) => <Card key={task.id} style={styles.section}>
        <View style={styles.row}><AppText variant="cardTitle">任务 {index + 1}</AppText><AppText color={task.submissions.length ? colors.successForeground : colors.mutedForeground}>{task.submissions.length ? '已提交' : '未提交'}</AppText></View><AppText>{task.text}</AppText>
        {task.submissions.map(submission => <Message key={submission.id} value={submission} onEdit={!teacher&&onEdit?text=>onEdit(item.id,{kind:'submission',taskId:task.id,message:{id:submission.id,text,mediaIds:submission.mediaIds}}):undefined} />)}
        {!teacher ? <AudioMessageComposer allowFiles placeholder="填写本次练习说明，也可以提交录音…" label={task.submissions.length ? '再次提交本条作业' : '提交本条作业'} onSubmit={async (text, ids) => {
          await onSubmitTask(item.id, task.id, message(task.id, text, ids)); pendingIds.current.delete(task.id);
        }} /> : null}
      </Card>)}
      <Card style={styles.section}><AppText variant="cardTitle">老师评语</AppText>{item.data.messages?.length ? item.data.messages.map(entry => <Message key={entry.id} value={entry} onEdit={teacher&&onEdit?text=>onEdit(item.id,{kind:'feedback',message:{id:entry.id,text,mediaIds:entry.mediaIds}}):undefined} />) : <TeachingEmptyState embedded title="暂无评语" icon={MessageCircle} />}
        {teacher ? <AudioMessageComposer placeholder="写下对这份作业的反馈…" label="发布反馈" onSubmit={async (text, ids) => { await onFeedback(item.id, message(item.id, text, ids)); pendingIds.current.delete(item.id); }} /> : null}
      </Card>
      {item.data.history?.length?<Card style={styles.section}><AppText variant="cardTitle">修改历史</AppText>{[...item.data.history].reverse().map((h,n)=>{const old=h.data as TeachingItem['data']&{title?:string};return <View key={n} style={styles.message}><AppText variant="caption">修改前 · {new Date(h.at).toLocaleString('zh-CN')}</AppText><AppText>{old.title}</AppText>{old.tasks?.map((t,i)=><View key={t.id}><AppText>任务 {i+1}：{t.text}</AppText>{t.submissions.map(m=><Message key={m.id} value={m}/>)}</View>)}{old.messages?.map(m=><Message key={m.id} value={m}/>)}</View>;})}</Card>:null}
    </> : <>
      {teacher ? <><StudentPicker relations={dashboard.relations} value={filter} onChange={setFilter} allowAll /><Button onPress={() => setView('create')}>布置作业</Button></> : null}
      {assignments.length ? assignments.map(value => <Pressable accessibilityRole="button" key={value.id} onPress={() => setView(value.id)}><Card style={styles.row}><View style={styles.copy}><AppText variant="cardTitle">{value.title}</AppText><AppText variant="caption">{teacher ? `${dashboard.relations.find(relation => relation.studentId === value.studentId)?.name ?? '学生'} · ` : ''}{value.data.tasks?.filter(task => task.submissions.length).length ?? 0} / {value.data.tasks?.length ?? 0} 项已提交</AppText></View><AppText variant="caption" color={homeworkCompleted(value) ? colors.successForeground : colors.mutedForeground}>{homeworkCompleted(value) ? '已提交' : '待提交'}</AppText><ChevronRight size={18} color={colors.mutedForeground} /></Card></Pressable>) : <TeachingEmptyState title="暂无作业" icon={ClipboardList} />}
    </>}
  </Screen>;
}
function Message({ value,onEdit }: { value: TeachingMessage;onEdit?:(text:string)=>Promise<void> }) {
  const [editing,setEditing]=useState(false),[text,setText]=useState(value.text),[busy,setBusy]=useState(false);
  if(editing)return <View style={styles.message}><TextField label="修改文字" value={text} onChangeText={setText} multiline/><Button disabled={busy} onPress={async()=>{setBusy(true);try{await onEdit?.(text);setEditing(false);}catch(e){Alert.alert('修改失败',e instanceof Error?e.message:'请重试');}finally{setBusy(false);}}}>保存修改</Button><Button variant="ghost" onPress={()=>setEditing(false)}>取消</Button></View>;
  return <View style={styles.message}>{value.text ? <AppText>{value.text}</AppText> : null}{value.mediaIds.map(id => <MediaAttachment key={id} id={id} />)}<AppText variant="caption" color={colors.mutedForeground}>{value.role === 'teacher' ? '老师' : '学生'} · {new Date(value.createdAt).toLocaleString('zh-CN')}</AppText>{onEdit?<Button size="sm" variant="ghost" onPress={()=>{setText(value.text);setEditing(true);}}>修改文字</Button>:null}</View>;
}
function HomeworkForm({ dashboard, onBack, onSubmit, initial }: { initial?:TeachingItem;dashboard: TeachingDashboard; onBack: () => void; onSubmit: (draft: HomeworkDraft) => Promise<void> }) {
  const [id] = useState(()=>initial?.id??randomUUID()); const [studentId, setStudentId] = useState(initial?.studentId??dashboard.relations[0]?.studentId ?? '');
  const [title, setTitle] = useState(initial?.title??`${localDate().slice(5).replace('-', ' 月 ')} 日作业`); const [tasks, setTasks] = useState(initial?.data.tasks?.map(t=>t.text)??['']); const [busy, setBusy] = useState(false); const lock = useRef(false);
  const submit = async () => {
    if (lock.current) return; if (!studentId || !title.trim() || tasks.some(task => !task.trim())) { Alert.alert('请补全作业', '请选择学生，填写作业标题及每条任务。'); return; }
    lock.current = true; setBusy(true);
    try { await onSubmit({ id, studentId, title: title.trim(), tasks: tasks.map(task => task.trim()) }); }
    catch (error) { Alert.alert('作业未发布', error instanceof Error ? error.message : '请稍后重试，已填写内容会保留。'); }
    finally { lock.current = false; setBusy(false); }
  };
  return <Screen scroll keyboard header={<TopBar title={initial?'修改作业要求':'布置作业'} onBack={onBack} />} contentStyle={styles.page}>
    {!dashboard.relations.length ? <TeachingEmptyState title="暂无学生" icon={Users} /> : <>
      <AppText variant="cardTitle">选择学生</AppText><StudentPicker relations={initial?dashboard.relations.filter(r=>r.studentId===studentId):dashboard.relations} value={studentId} onChange={setStudentId} />
      <TextField label="作业标题" accessibilityLabel="作业标题" value={title} onChangeText={setTitle} maxLength={200} />
      {tasks.map((task, index) => <View key={index} style={styles.section}><TextField label={`任务 ${index + 1}`} accessibilityLabel={`任务 ${index + 1}`} value={task} multiline maxLength={20000} placeholder="填写练习内容与提交要求" onChangeText={text => setTasks(values => values.map((value, position) => position === index ? text : value))} />{tasks.length > (initial?.data.tasks?.length??0) && index >= (initial?.data.tasks?.length??0) && tasks.length>1 ? <Button size="sm" variant="ghost" onPress={() => setTasks(values => values.filter((_, position) => position !== index))}>移除任务 {index + 1}</Button> : null}</View>)}
      {tasks.length < 30 ? <Button variant="outline" onPress={() => setTasks(values => [...values, ''])}>添加任务</Button> : null}
      <Button disabled={busy} onPress={() => void submit()}>{busy ? '正在发布' : initial?'保存修改':'发布作业'}</Button>
    </>}
  </Screen>;
}
const styles = StyleSheet.create({ page: { gap: spacing[4], paddingVertical: spacing[5] }, section: { gap: spacing[3] }, row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] }, copy: { flex: 1, gap: spacing[1] }, message: { gap: spacing[2], borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: spacing[3], paddingVertical: spacing[2] } });
