import { TeachingDossierScreen } from './TeachingDossierScreen';
import type { TeachingDashboard, TeachingRole } from '@icao/contracts/learning-collaboration';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen, TextField } from '@/components/ui';
import { FeizhuIcon } from '@/components/ui/FeizhuIcon';
import { CalendarDays, ChevronRight, ClipboardList, FileText, MessageCircle, Users } from '@/components/ui/icons';
import { useAuth } from '@/features/auth/AuthProvider';
import { colors, radii, spacing } from '@/theme';
import { collaborationRequest, syncStudentLearning, useTeachingDashboard, refreshTeachingDashboardStrict } from './client';
import { TeachingLessons, studentColor, LessonCalendarPreview } from './TeachingLessons';
import { TeachingHomework, homeworkCompleted } from './TeachingHomework';
import { TeachingStudentSpace } from './TeachingStudentSpace';
import { TeachingQuestions } from './TeachingQuestions';

type ViewName = 'account' | 'home' | 'schedule' | 'homework' | 'lesson' | 'students' | 'questions' | 'space' | 'new-homework' | 'dossier';
const views: ViewName[] = ['account', 'home', 'schedule', 'homework', 'lesson', 'students', 'questions', 'space', 'new-homework', 'dossier'];
export function TeachingScreen() {
  const { account } = useAuth();
  return <TeachingWorkspace key={account?.accountId ?? 'guest'} />;
}
function TeachingWorkspace() {
  const router = useAppRouter(); const params = useLocalSearchParams<{ view?: string; studentId?: string }>();
  const initialView = views.includes(params.view as ViewName) ? params.view as ViewName : 'home';
  const [view, setView] = useState<ViewName>(initialView); const [studentId, setStudentId] = useState(params.studentId ?? '');
  const [section,setSection]=useState('基本信息');
  const [itemId, setItemId] = useState<string>(); const [lessonId, setLessonId] = useState<string>(); const [spaceOrigin, setSpaceOrigin] = useState<ViewName>('home');
  const { dashboard, loading, error, refresh } = useTeachingDashboard();
  useEffect(() => { if (views.includes(params.view as ViewName)) setView(params.view as ViewName); if (params.studentId) setStudentId(params.studentId); }, [params.view, params.studentId]);
  const back = () => {setStudentId('');setView('home');};
  const openSpace = (id: string) => { setStudentId(id); setSpaceOrigin(view); setView('space'); };
  const mutate = async (path: string, body: unknown) => { await collaborationRequest(path, { method: 'POST', body }); await refresh(); };
  if (!dashboard) return <Screen header={<TopBar title="飞猪课程" onBack={() => router.back()} />} contentStyle={styles.page}>{loading ? <ActivityIndicator color={colors.primary} accessibilityLabel="正在读取飞猪账号" /> : <Card style={styles.group}><AppText>暂时无法读取飞猪账号，请重试。</AppText><Button onPress={() => void refresh().catch(() => undefined)}>重新加载</Button></Card>}</Screen>;
  const approved = dashboard.profile?.status === 'approved';
  const scopedDashboard=studentId&&dashboard.profile?.role==='teacher'?{...dashboard,relations:dashboard.relations.filter(r=>r.studentId===studentId),items:dashboard.items.filter(i=>i.studentId===studentId)}:dashboard;
  if (!approved || view === 'account') return <AccountView dashboard={dashboard} onBack={() => !approved || initialView === 'account' ? router.back() : back()} onApply={body => mutate('/apply', body)} onOpen={() => setView('home')} onLink={code => mutate('/link', { code })} onUnlink={id => mutate(`/unlink/${id}`, {})} />;
  if(view==='dossier')return <TeachingDossierScreen dashboard={dashboard} studentId={studentId||dashboard.profile!.userId} initialSection={section} onBack={back} onRefresh={refresh} onLessons={()=>{setLessonId(undefined);setView('schedule');}} onHomework={()=>{setItemId(undefined);setView('homework');}} onSpace={()=>openSpace(studentId)}/>;
  if (view === 'schedule' || (view === 'lesson' && dashboard.profile?.role === 'teacher')) return <TeachingLessons dashboard={scopedDashboard} onBack={back} initialMode={view === 'lesson' ? 'create' : 'calendar'} initialItemId={view === 'schedule' ? lessonId : undefined} onCreate={body => mutate('/lessons', body)} onEdit={(id,body)=>mutate(`/items/${id}/edit`,body)} />;
  if (view === 'homework' || (view === 'new-homework' && dashboard.profile?.role === 'teacher')) return <TeachingHomework dashboard={scopedDashboard} onBack={back} initialMode={view === 'new-homework' ? 'create' : 'list'} initialItemId={view === 'homework' ? itemId : undefined} onCreate={body => mutate('/homework', body)} onEdit={(id,body)=>mutate(`/items/${id}/edit`,body)} onSubmitTask={(id, task, body) => mutate(`/homework/${id}/tasks/${task}`, body)} onFeedback={(id, body) => mutate(`/items/${id}/messages`, body)} onStudentSpace={(id, homeworkId) => { setItemId(homeworkId); openSpace(id); }} onSync={async id => { await syncStudentLearning(id); await refresh(); }} />;
  if (view === 'space') return <TeachingStudentSpace dashboard={dashboard} onRefresh={() => refresh().catch(error => { Alert.alert('未能刷新', error instanceof Error ? error.message : '请稍后重试。'); })} studentId={studentId} onBack={() => setView(spaceOrigin)} />;
  if (view === 'questions') return <TeachingQuestions dashboard={dashboard} onRefresh={refresh} onBack={back} />;
  if (view === 'students' && dashboard.profile?.role === 'teacher') return <Screen scroll header={<TopBar title="我的学生" onBack={back} />} contentStyle={styles.page}>
    {dashboard.relations.length ? dashboard.relations.map(relation => <Pressable accessibilityRole="button" key={relation.studentId} onPress={() => {setStudentId(relation.studentId);setSection('基本信息');setView('dossier');}}><Card style={styles.row}><View style={[styles.avatar, { borderColor: studentColor(relation.studentId) }]}><AppText variant="cardTitle">{relation.name.slice(0, 1)}</AppText></View><View style={styles.flex}><AppText variant="cardTitle">{relation.name}</AppText><AppText variant="caption">已上 {(dashboard.dossiers?.find(d=>d.studentId===relation.studentId)?.historicalLessons??0)+(dashboard.dossiers?.find(d=>d.studentId===relation.studentId)?.completedLessons??0)} 课时</AppText><AppText variant="caption" color={colors.mutedForeground}>{relation.sharedAt ? `最近同步 ${new Date(relation.sharedAt).toLocaleDateString('zh-CN')}` : '尚未开启学习共享'}</AppText></View><ChevronRight color={colors.mutedForeground} size={18} /></Card></Pressable>) : <Card><AppText>暂无学生，请联系管理员分配。</AppText></Card>}
  </Screen>;
  const ownDossier=dashboard.dossiers?.find(d=>d.studentId===dashboard.profile?.userId);
  const teacher = dashboard.profile!.role === 'teacher'; const homework = dashboard.items.filter(item => item.kind === 'homework' && item.status!=='void'); const pending = homework.filter(item => !homeworkCompleted(item));
  const lessons = dashboard.items.filter(item => item.kind === 'lesson' && item.status!=='void').sort((a, b) => `${b.data.date} ${b.data.start}`.localeCompare(`${a.data.date} ${a.data.start}`)).slice(0, 2);
  return <Screen scroll header={<TopBar title={teacher ? '我的教学' : '我的课程'} onBack={() => router.back()} />} contentStyle={styles.page}>
    <View style={styles.group}><AppText variant="micro">FEIZHU ICAO</AppText><AppText variant="sectionTitle">{teacher ? '教学，跟着每一位学员走。' : `${dashboard.profile!.name}的课程`}</AppText><AppText color={colors.mutedForeground}>{teacher ? `${dashboard.relations.length} 位学员 · ${pending.length} 份作业待提交` : dashboard.relations.length ? dashboard.relations.map(relation => relation.name).join(' · ') : '尚未关联老师'}</AppText></View>
    {!teacher&&ownDossier?<View style={styles.group}><AppText>{ownDossier.course}</AppText><AppText>授课教师：{ownDossier.teacherName} · 累计已上 {ownDossier.historicalLessons+ownDossier.completedLessons} 课时{ownDossier.graduated?' · 已结课':''}</AppText></View>:null}
    <Card style={styles.shortcuts}><Shortcut icon={CalendarDays} label="查看课表" onPress={() => { setLessonId(undefined); setView('schedule'); }} /><Shortcut icon={ClipboardList} label={teacher ? '作业管理' : '提交作业'} onPress={() => { setItemId(undefined); setView('homework'); }} />{teacher ? <Shortcut icon={FileText} label="填写课程单" onPress={() => setView('lesson')} /> : null}</Card>
    {!teacher ? <LearningSync dashboard={dashboard} onSync={async id => { await syncStudentLearning(id); await refresh(); }} onLink={() => setView('account')} /> : null}
    <Pressable accessibilityRole="button" onPress={() => setView('questions')}><Card style={styles.row}><MessageCircle color={colors.primary} size={24} /><View style={styles.flex}><AppText variant="cardTitle">{teacher ? '答疑待办' : '我的提问'}</AppText><AppText variant="caption">{teacher ? `${dashboard.items.filter(item => item.kind === 'question' && item.status === 'pending').length} 个问题等待回复` : '查看回复，也可以继续追问'}</AppText></View><ChevronRight color={colors.mutedForeground} size={18} /></Card></Pressable>
    {teacher ? <View style={styles.row}><Button style={styles.flex} onPress={() => { setItemId(undefined); setView('new-homework'); }}>布置作业</Button><Button style={styles.flex} variant="outline" leading={<Users size={18} color={colors.primary} />} onPress={() => setView('students')}>我的学生</Button></View> : null}
    <LessonCalendarPreview items={dashboard.items.filter(i=>i.kind==='lesson'&&i.status==='completed')} onOpen={id=>{setLessonId(id);setView('schedule');}}/>
    {!teacher?<><AppText variant="sectionTitle">我的档案</AppText><View style={styles.row}>{['基本信息','学习情况','课程记录','作业记录'].map(label=><Button key={label} size="sm" variant="outline" onPress={()=>{setSection(label);setStudentId(dashboard.profile!.userId);setView('dossier');}}>{label}</Button>)}</View></>:null}
    <View style={styles.row}><AppText variant="sectionTitle">{teacher ? '近期作业' : '待完成作业'}</AppText><Button size="sm" variant="ghost" onPress={() => { setItemId(undefined); setView('homework'); }}>全部</Button></View>
    {(teacher ? homework : pending).slice(0, 2).map(item => <Pressable accessibilityRole="button" key={item.id} onPress={() => { setItemId(item.id); setView('homework'); }}><Card style={styles.row}><View style={styles.flex}><AppText variant="cardTitle">{item.title}</AppText><AppText variant="caption">{item.data.tasks?.filter(task => task.submissions.length).length ?? 0} / {item.data.tasks?.length ?? 0} 项已提交</AppText></View><ChevronRight size={18} color={colors.mutedForeground} /></Card></Pressable>)}
    {!(teacher ? homework : pending).length ? <AppText color={colors.mutedForeground}>暂无{teacher ? '作业' : '待完成作业'}</AppText> : null}
    <View style={styles.row}><AppText variant="sectionTitle">最近课程</AppText><Button size="sm" variant="ghost" onPress={() => { setLessonId(undefined); setView('schedule'); }}>课表</Button></View>
    {lessons.length ? lessons.map(item => <Pressable accessibilityRole="button" key={item.id} onPress={() => { setLessonId(item.id); setView('schedule'); }}><Card style={styles.row}><View style={[styles.dateMark, { borderLeftColor: teacher ? studentColor(item.studentId) : colors.primary }]}><AppText variant="cardTitle">{item.data.date?.slice(8)}</AppText><AppText variant="caption">{Number(item.data.date?.slice(5, 7))} 月</AppText></View><View style={styles.flex}><AppText variant="cardTitle">{teacher ? `${dashboard.relations.find(relation => relation.studentId === item.studentId)?.name ?? '学生'} · ` : ''}{item.title}</AppText><AppText variant="caption">{item.data.start}—{item.data.end}</AppText></View><AppText variant="caption">已上课</AppText></Card></Pressable>) : <AppText color={colors.mutedForeground}>暂无课程记录</AppText>}
    <Button variant="ghost" onPress={() => setView('account')}>飞猪账号</Button>
    <Button variant="ghost" disabled={loading} onPress={() => void refresh().catch(() => Alert.alert('未能刷新', '请稍后重试。'))}>{loading ? '正在刷新' : error ? '重新加载' : '刷新课程'}</Button>
  </Screen>;
}
function Shortcut({ icon: Icon, label, onPress }: { icon: typeof CalendarDays; label: string; onPress: () => void }) { return <Pressable accessibilityRole="button" style={styles.shortcut} onPress={onPress}><Icon color={colors.primary} size={24} /><AppText variant="caption">{label}</AppText></Pressable>; }
function AccountView({dashboard,onBack,onApply,onOpen}:{dashboard:TeachingDashboard;onBack:()=>void;onApply:(body:{role:TeachingRole;name:string;phone:string;applicationNote:string})=>Promise<void>;onOpen:()=>void;onLink:(code:string)=>Promise<void>;onUnlink:(id:string)=>Promise<void>}){
 const {account}=useAuth();const profile=dashboard.profile;const [editing,setEditing]=useState(false);const [role,setRole]=useState<TeachingRole>(profile?.role??'student');const [name,setName]=useState(profile?.name??'');const [phone,setPhone]=useState(profile?.phone??account?.phone??'');const [note,setNote]=useState(profile?.applicationNote??'');const [busy,setBusy]=useState(false);
 async function submit(){if(!name.trim()||!/^\+?[0-9 -]{7,20}$/.test(phone.trim())){Alert.alert('请补全申请','请填写报名姓名和有效联系手机号。');return;}setBusy(true);try{await onApply({role,name:name.trim(),phone:phone.trim(),applicationNote:note.trim()});setEditing(false);}catch(e){Alert.alert('未能提交',e instanceof Error?e.message:'请重试');}finally{setBusy(false);}}
 return <Screen scroll keyboard header={<TopBar title="飞猪账号" onBack={onBack}/>} contentStyle={styles.page}>
 {!profile||editing?<><AppText variant="sectionTitle">申请飞猪身份</AppText><View style={styles.row}><Button disabled={Boolean(profile)} variant={role==='student'?'primary':'outline'} onPress={()=>setRole('student')}>飞猪学员</Button><Button disabled={Boolean(profile)} variant={role==='teacher'?'primary':'outline'} onPress={()=>setRole('teacher')}>飞猪教师</Button></View><TextField label="姓名" value={name} onChangeText={setName}/><TextField label="联系手机号" value={phone} onChangeText={setPhone}/><TextField label="申请备注（选填）" multiline value={note} onChangeText={setNote}/><Button disabled={busy} onPress={()=>void submit()}>{busy?'正在提交':'提交申请'}</Button></>:<Card style={styles.group}><FeizhuIcon size={44}/><AppText variant="sectionTitle">{profile.name} · {profile.role==='teacher'?'飞猪教师':'飞猪学员'}</AppText><AppText>{profile.phone}</AppText>{profile.applicationNote?<AppText>{profile.applicationNote}</AppText>:null}<AppText>{profile.status==='approved'?'已开通':profile.status==='rejected'?'申请未通过':'申请审核中'}</AppText>{profile.status==='approved'?<Button onPress={onOpen}>进入{profile.role==='teacher'?'我的教学':'我的课程'}</Button>:profile.status==='rejected'?<><AppText>{profile.rejectionReason}</AppText><Button onPress={()=>setEditing(true)}>修改资料并重新申请</Button></>:<><AppText>审核通过后可使用飞猪课程功能，等待期间可继续使用原有 App 功能。</AppText><Button variant="outline" onPress={()=>void refreshTeachingDashboardStrict().catch(()=>Alert.alert('刷新未完成','请稍后重试'))}>刷新审核状态</Button></>}</Card>}
 </Screen>;
}
function LearningSync({ dashboard, onSync }: { dashboard: TeachingDashboard; onSync: (id: string) => Promise<void>; onLink: () => void }) {
  const [busy, setBusy] = useState<string>(); const lock = useRef(false);
  return <Card style={styles.group}><AppText variant="cardTitle">同步学习给老师</AppText><AppText variant="caption">只同步这一次的五大题库状态；之后的学习变化，需要你再次同步。</AppText>
    {dashboard.relations.length ? dashboard.relations.map(relation => <View key={relation.teacherId} style={styles.group}><View><AppText>{relation.name}</AppText><AppText variant="caption" color={colors.mutedForeground}>{relation.sharedAt ? `最近同步 ${new Date(relation.sharedAt).toLocaleString('zh-CN')}` : '尚未开启学习共享'}</AppText></View><Button disabled={Boolean(busy)} variant="outline" onPress={() => {
      const run = async () => { if (lock.current) return; lock.current = true; setBusy(relation.teacherId); try { await onSync(relation.teacherId); } catch (error) { Alert.alert('未能同步', error instanceof Error ? error.message : '请稍后重试。'); } finally { lock.current = false; setBusy(undefined); } };
      if (!relation.sharedAt) Alert.alert('开启学习共享？', `将本次五大题库的作答、标注、笔记和已保存录音同步给${relation.name}，老师只能查看。`, [{ text: '取消', style: 'cancel' }, { text: '开启并同步', onPress: () => void run() }]); else void run();
    }}>{busy === relation.teacherId ? '正在同步' : relation.sharedAt ? '同步给老师' : '开启并同步'}</Button></View>) : <AppText>授课教师由管理员分配。</AppText>}
  </Card>;
}
const styles = StyleSheet.create({ page: { gap: spacing[4], paddingVertical: spacing[5] }, group: { gap: spacing[3] }, row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] }, flex: { flex: 1 }, shortcuts: { flexDirection: 'row', gap: spacing[2] }, shortcut: { flex: 1, alignItems: 'center', gap: spacing[2], paddingVertical: spacing[3] }, avatar: { width: 48, height: 48, borderWidth: 2, borderRadius: radii.full, alignItems: 'center', justifyContent: 'center' }, dateMark: { borderLeftWidth: 3, paddingLeft: spacing[2], alignItems: 'center' } });
