import type { TeachingDashboard, TeachingRole } from '@icao/contracts/learning-collaboration';
import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen, TextField } from '@/components/ui';
import { FeizhuIcon } from '@/components/ui/FeizhuIcon';
import { ChevronRight, ClipboardList, FileText, FolderOpen, MessageCircle, RefreshCw, Route, Users, type LucideIcon } from '@/components/ui/icons';
import { useAuth } from '@/features/auth/AuthProvider';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { classifyRequestError, formatInlineRequestError, requestErrorActionLabel } from '@/platform/request-error';
import { colors, radii, spacing } from '@/theme';
import { collaborationRequest, syncStudentLearning, useTeachingDashboard, refreshTeachingDashboardStrict } from './client';
import { TeachingCalendar } from './TeachingCalendar';
import { TeachingLessons, studentColor } from './TeachingLessons';
import { TeachingHomework } from './TeachingHomework';
import { TeachingStudentSpace } from './TeachingStudentSpace';
import { TeachingQuestions } from './TeachingQuestions';
import { TeachingDossierScreen } from './TeachingDossierScreen';
import { TeachingEmptyState } from './TeachingEmptyState';
import { TeachingUnreadDot } from './TeachingUnread';
import { TeachingRoleField } from './TeachingRoleField';

function TeachingLoginState({ title, actionLabel }: { title: string; actionLabel?: string }) {
  const login = useLoginEntry();
  return <TeachingEmptyState title={title} icon={RefreshCw} actionLabel={actionLabel ?? '重新登录'} onAction={() => login('/teaching')} />;
}

function teachingUserMessage(error: unknown, fallback: string) {
  const classified = classifyRequestError(error);
  if (classified.category !== 'unknown') return formatInlineRequestError(error, fallback) || fallback;
  if (error instanceof Error && /[\u4e00-\u9fff]/u.test(error.message)) return error.message;
  return fallback;
}

type ViewName = 'account' | 'home' | 'schedule' | 'homework' | 'lesson' | 'students' | 'questions' | 'space' | 'new-homework' | 'dossier';
const views: ViewName[] = ['account', 'home', 'schedule', 'homework', 'lesson', 'students', 'questions', 'space', 'new-homework', 'dossier'];
export function TeachingScreen() {
  const { account } = useAuth();
  return <TeachingWorkspace key={account?.accountId ?? 'guest'} />;
}
function TeachingWorkspace() {
  const router = useAppRouter();
  const params = useLocalSearchParams<{ view?: string; studentId?: string; section?: string; itemId?: string }>();
  const view = views.includes(params.view as ViewName) ? params.view as ViewName : 'home';
  const studentId = params.studentId ?? '';
  const { dashboard, loading, error: dashboardError, errorCause: dashboardErrorCause, refresh } = useTeachingDashboard();
  const open = (next: ViewName, student = '', extra: { section?: string; itemId?: string } = {}) => {
    router.push({ pathname: '/teaching', params: { view: next, studentId: student, ...extra } });
  };
  const back = () => router.canGoBack() ? router.back() : router.replace(view === 'home' || dashboard?.profile?.status !== 'approved' ? '/(tabs)' : '/teaching');
  const mutate = async (path: string, body: unknown) => { await collaborationRequest(path, { method: 'POST', body }); await refresh(); };
  if (!dashboard) {
    if (loading) {
      return <Screen header={<TopBar title="飞猪 ICAO" onBack={back} />} contentStyle={styles.page}><ActivityIndicator color={colors.primary} accessibilityLabel="正在读取飞猪账号" /></Screen>;
    }
    const classified = classifyRequestError(dashboardErrorCause ?? (dashboardError ? new Error(dashboardError) : undefined));
    const actionLabel = requestErrorActionLabel(classified.action, '重试');
    const title = classified.category === 'unknown' ? '暂时无法加载' : classified.title;
    return (
      <Screen header={<TopBar title="飞猪 ICAO" onBack={back} />} contentStyle={styles.page}>
        {classified.action === 'login'
          ? <TeachingLoginState title={title} actionLabel={actionLabel} />
          : <TeachingEmptyState
            title={title}
            icon={RefreshCw}
            actionLabel={classified.action === 'none' ? undefined : actionLabel}
            onAction={classified.action === 'none' ? undefined : () => void refresh().catch(() => undefined)}
          />}
      </Screen>
    );
  }
  const approved = dashboard.profile?.status === 'approved';
  const teacher = dashboard.profile?.role === 'teacher';
  const scopedDashboard = studentId && teacher ? { ...dashboard, relations: dashboard.relations.filter(r => r.studentId === studentId), items: dashboard.items.filter(i => i.studentId === studentId) } : dashboard;
  if (!approved || view === 'account') return <AccountView key={dashboard.profile?.userId ?? 'application'} dashboard={dashboard} onBack={back} onApply={body => mutate('/apply', body)} onOpen={() => router.replace('/teaching')} />;
  if (view === 'dossier') return <TeachingDossierScreen key={studentId || dashboard.profile!.userId} dashboard={dashboard} studentId={studentId || dashboard.profile!.userId} onBack={back} onRefresh={refresh} onSpace={() => open('space', studentId)} />;
  if (view === 'schedule' || (view === 'lesson' && teacher)) return <TeachingLessons key={`${view}:${studentId}:${params.itemId ?? ''}`} dashboard={dashboard} initialStudentId={studentId} onBack={back} initialMode={view === 'lesson' ? 'create' : 'calendar'} initialItemId={params.itemId} onCreate={body => mutate('/lessons', body)} onEdit={(id, body) => mutate(`/items/${id}/edit`, body)} />;
  if (view === 'homework' || (view === 'new-homework' && teacher)) return <TeachingHomework key={`${view}:${studentId}:${params.itemId ?? ''}`} dashboard={scopedDashboard} onBack={back} initialMode={view === 'new-homework' ? 'create' : 'list'} initialItemId={params.itemId} onCreate={({ id, studentIds, title, tasks }) => mutate('/homework', { id, studentIds, title, tasks })} onEdit={(id, body) => mutate(`/items/${id}/edit`, body)} onSubmitTask={(id, task, body) => mutate(`/homework/${id}/tasks/${task}`, body)} onFeedback={(id, body) => mutate(`/items/${id}/messages`, body)} onStudentSpace={(id, homeworkId) => {
    // Preserve the originating detail and scope in its own history entry.
    router.setParams({ itemId: homeworkId });
    open('space', id);
  }} onSync={async id => { await syncStudentLearning(id); await refresh(); }} />;
  if (view === 'space') return <TeachingStudentSpace dashboard={dashboard} onRefresh={() => refresh().catch(error => { Alert.alert('未能刷新', teachingUserMessage(error, '请稍后重试。')); })} studentId={studentId} onBack={back} />;
  if (view === 'questions') return <TeachingQuestions dashboard={dashboard} onRefresh={refresh} onBack={back} />;
  if (view === 'students' && teacher) return <Screen scroll header={<TopBar title="我的学生" onBack={back} />} contentStyle={styles.page}>
    {dashboard.relations.length ? [...dashboard.relations].sort((a, b) => a.studentId.localeCompare(b.studentId)).map(relation => <Pressable accessibilityRole="button" key={relation.studentId} onPress={() => open('dossier', relation.studentId)}><Card style={styles.row}><View style={[styles.avatar, { borderColor: studentColor(relation.studentId, dashboard.relations.map(r => r.studentId)) }]}><AppText variant="cardTitle">{relation.name.slice(0, 1)}</AppText></View><View style={styles.flex}><AppText variant="cardTitle">{relation.name}</AppText><AppText color={colors.mutedForeground}>已上 {(dashboard.dossiers?.find(d => d.studentId === relation.studentId)?.historicalLessons ?? 0) + (dashboard.dossiers?.find(d => d.studentId === relation.studentId)?.completedLessons ?? 0)} 课时</AppText></View><ChevronRight color={colors.mutedForeground} size={18} /></Card></Pressable>) : <TeachingEmptyState title="暂无学生" icon={Users} />}
  </Screen>;
  const dossier = dashboard.dossiers?.find(d => d.studentId === dashboard.profile!.userId);
  return <Screen scroll header={<TopBar title="飞猪 ICAO" onBack={back} right={<Pressable accessibilityRole="button" accessibilityLabel="刷新课程" disabled={loading} style={styles.refresh} onPress={() => void refresh().catch((error) => Alert.alert('未能刷新', teachingUserMessage(error, '请稍后重试。')))}>{loading ? <ActivityIndicator color={colors.primary} size="small" /> : <RefreshCw size={19} color={colors.mutedForeground} />}</Pressable>} />} contentStyle={styles.page}>
    <View style={styles.summary}><AppText variant="sectionTitle">{teacher ? dashboard.profile!.name : dossier?.course || '飞猪课程'}</AppText><AppText color={colors.mutedForeground}>{teacher ? `${dashboard.relations.length} 位学生` : `${dossier?.teacherName || dashboard.relations[0]?.name || '待分配教师'} · 已上 ${(dossier?.historicalLessons ?? 0) + (dossier?.completedLessons ?? 0)} 课时${dossier?.historicalLessonsPending?'（历史待补）':''}${dossier?.graduated ? ' · 已结课' : ''}`}</AppText></View>
    {dashboard.profile?.reviewReply ? <Button size="sm" variant="outline" onPress={() => open('account')}>查看审核回复</Button> : null}
    <TeachingCalendar dashboard={dashboard} compact onOpen={() => open('schedule')} onLesson={item => open('schedule', '', { itemId: item.id })} />
    <Card style={styles.shortcuts}>
      {teacher ? <>
        <Shortcut icon={FileText} label="填写课程单" onPress={() => open('lesson')} />
        <Shortcut icon={ClipboardList} label="作业管理" unread={dashboard.items.some(item => item.kind === 'homework' && item.status !== 'void' && item.unread)} onPress={() => open('homework')} />
        <Shortcut icon={MessageCircle} label="答疑待办" unread={dashboard.items.some(item => item.kind === 'question' && item.status !== 'void' && item.unread)} onPress={() => open('questions')} />
        <Shortcut icon={Users} label="我的学生" onPress={() => open('students')} />
      </> : <>
        <Shortcut icon={FolderOpen} label="我的档案" onPress={() => open('dossier')} />
        <Shortcut icon={MessageCircle} label="我的提问" unread={dashboard.items.some(item => item.kind === 'question' && item.status !== 'void' && item.unread)} onPress={() => open('questions')} />
        <LearningSyncShortcut dashboard={dashboard} onSync={async id => { await syncStudentLearning(id); await refresh(); }} />
        <Shortcut icon={ClipboardList} label="提交作业" unread={dashboard.items.some(item => item.kind === 'homework' && item.status !== 'void' && item.unread)} onPress={() => open('homework')} />
      </>}
      <Shortcut icon={Route} label="专项训练" onPress={() => router.push('/content/training')} />
    </Card>
    {teacher ? <Card style={styles.students}><AppText variant="cardTitle">我的学生</AppText>
      {dashboard.relations.length ? [...dashboard.relations].sort((a,b) => a.studentId.localeCompare(b.studentId)).map(relation => {
        const d = dashboard.dossiers?.find(item => item.studentId === relation.studentId);
        return <Pressable accessibilityRole="button" accessibilityLabel={`${relation.name}的档案`} key={relation.studentId} onPress={() => open('dossier', relation.studentId)} style={({pressed}) => [styles.student, pressed && styles.pressed]}>
          <View style={[styles.studentColor, {backgroundColor:studentColor(relation.studentId,dashboard.relations.map(r=>r.studentId))}]} />
          <AppText variant="button" style={styles.flex}>{relation.name}</AppText><AppText variant="caption">已上 {(d?.historicalLessons??0)+(d?.completedLessons??0)} 课时{d?.historicalLessonsPending?'（历史待补）':''}</AppText><ChevronRight size={16} color={colors.mutedForeground}/>
        </Pressable>;
      }) : <TeachingEmptyState embedded title="暂无学生" icon={Users} />}
    </Card> : null}
  </Screen>;
}
function Shortcut({ icon: Icon, label, onPress, disabled = false, compact = false, unread = false }: { unread?: boolean; compact?: boolean; icon: LucideIcon; label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`${label}${unread ? '，有新内容' : ''}`} accessibilityState={{ disabled }} disabled={disabled} style={({ pressed }) => [styles.shortcut, compact && styles.compactShortcut, pressed && styles.pressed, disabled && styles.disabled]} onPress={onPress}><View style={styles.icon}><Icon color={colors.primary} size={26} strokeWidth={1.8} /><TeachingUnreadDot unread={unread} floating /></View><AppText variant="button">{label}</AppText></Pressable>;
}
function LearningSyncShortcut({ dashboard, onSync }: { dashboard: TeachingDashboard; onSync: (id: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false); const lock = useRef(false);
  const sync = () => {
    const relation = dashboard.relations[0];
    if (!relation) { Alert.alert('尚未分配教师', '请联系管理员。'); return; }
    const run = async () => {
      if (lock.current) return;
      lock.current = true; setBusy(true);
      try { await onSync(relation.teacherId); Alert.alert('同步完成'); }
      catch (error) { Alert.alert('未能同步', teachingUserMessage(error, '请稍后重试。')); }
      finally { lock.current = false; setBusy(false); }
    };
    if (!relation.sharedAt) Alert.alert('共享学习记录？', `将学习记录和已保存的录音分享给${relation.name}。`, [{ text: '取消', style: 'cancel' }, { text: '共享并同步', onPress: () => void run() }]); else void run();
  };
  return <Shortcut icon={RefreshCw} label={busy ? '正在同步' : '同步学习'} disabled={busy} onPress={sync} />;
}
function AccountView({ dashboard, onBack, onApply, onOpen }: { dashboard: TeachingDashboard; onBack: () => void; onApply: (body: { role: TeachingRole; name: string; phone: string; applicationNote: string }) => Promise<void>; onOpen: () => void }) {
  const { account } = useAuth(); const profile = dashboard.profile;
  const [editing, setEditing] = useState(false); const [role, setRole] = useState<TeachingRole>(profile?.role ?? 'student'); const [name, setName] = useState(profile?.name ?? ''); const [phone, setPhone] = useState(profile?.phone ?? account?.phone ?? ''); const [note, setNote] = useState(profile?.applicationNote ?? ''); const [busy, setBusy] = useState(false);
  async function submit() {
    if (!name.trim() || !/^\+?[0-9 -]{7,20}$/.test(phone.trim())) { Alert.alert('请补全申请', '请填写姓名和有效联系手机号。'); return; }
    setBusy(true);
    try { await onApply({ role, name: name.trim(), phone: phone.trim(), applicationNote: note.trim() }); setEditing(false); }
    catch (e) { Alert.alert('未能提交', teachingUserMessage(e, '请重试')); }
    finally { setBusy(false); }
  }
  return <Screen scroll keyboard header={<TopBar title={!profile || editing ? '申请飞猪身份' : '飞猪 ICAO'} onBack={onBack} />} contentStyle={styles.page}>
    {!profile || editing ? <>
      <TeachingRoleField value={role} onChange={setRole} disabled={Boolean(profile) || busy} />
      <TextField label="姓名" accessibilityLabel="姓名" value={name} onChangeText={setName} editable={!busy} />
      <TextField label="联系手机号" accessibilityLabel="联系手机号" value={phone} onChangeText={setPhone} editable={!busy} keyboardType="phone-pad" />
      <TextField label="申请备注（选填）" accessibilityLabel="申请备注" multiline value={note} onChangeText={setNote} editable={!busy} />
      <Button disabled={busy} onPress={() => void submit()}>{busy ? '正在提交' : '提交申请'}</Button>
    </> : <Card style={styles.account}>
      <FeizhuIcon size={40} /><AppText variant="sectionTitle">{profile.name}</AppText><AppText>{profile.role === 'teacher' ? '飞猪教师' : '飞猪学员'} · {profile.status === 'approved' ? '已开通' : profile.status === 'rejected' ? '申请未通过' : '审核中'}</AppText><AppText color={colors.mutedForeground}>{profile.phone}</AppText>
      {profile.reviewReply && profile.status !== 'pending' ? <AppText>审核回复：{profile.reviewReply}</AppText> : null}
      {profile.accessSuspended ? <AppText>教学权限已暂停，请联系管理员恢复。已有学习记录会保留。</AppText> : profile.status === 'approved' ? <Button onPress={onOpen}>进入{profile.role === 'teacher' ? '我的教学' : '我的课程'}</Button> : profile.status === 'rejected' ? <>{!profile.reviewReply ? <AppText>{profile.rejectionReason}</AppText> : null}<Button onPress={() => setEditing(true)}>修改申请</Button></> : <Button variant="outline" onPress={() => void refreshTeachingDashboardStrict().catch((error) => Alert.alert('刷新未完成', teachingUserMessage(error, '请稍后重试')))}>刷新审核状态</Button>}
    </Card>}
  </Screen>;
}
const styles = StyleSheet.create({
  page: { gap: spacing[5], paddingVertical: spacing[5] }, summary: { gap: spacing[2], paddingHorizontal: spacing[2], paddingVertical: spacing[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] }, flex: { flex: 1 },
  shortcuts: { flexDirection: 'row', flexWrap: 'wrap', padding: spacing[2] },
  shortcut: { width: '50%', minHeight: 116, alignItems: 'center', justifyContent: 'center', gap: spacing[3], padding: spacing[3], borderRadius: radii.lg },
  compactShortcut: { width: '33.333333%', minHeight: 96, paddingHorizontal: spacing[1] },
  students: { gap: spacing[3] }, student: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing[3], padding: spacing[3], borderWidth: 1, borderColor: colors.border, borderRadius: radii.md }, studentColor: { width: 10, height: 10, borderRadius: radii.full },
  icon: { alignItems: 'center', justifyContent: 'center', width: 48, height: 48, borderRadius: radii.lg, backgroundColor: colors.primary10 },
  pressed: { backgroundColor: colors.secondary, transform: [{ scale: 0.98 }] }, disabled: { opacity: 0.6 },
  refresh: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 48, height: 48, borderWidth: 2, borderRadius: radii.full, alignItems: 'center', justifyContent: 'center' },
  account: { gap: spacing[4] },
});
