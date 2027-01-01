import { isTeachingContact } from '@icao/contracts/learning-collaboration';
import type { TeachingDashboard, TeachingRole } from '@icao/contracts/learning-collaboration';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { InlineLoadingState } from '@/components/states/EmptyState';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen, TextField } from '@/components/ui';
import { FeizhuIcon } from '@/components/ui/FeizhuIcon';
import { RefreshCw } from '@/components/ui/icons';
import { useAuth } from '@/features/auth/AuthProvider';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { classifyRequestError, formatInlineRequestError, requestErrorActionLabel } from '@/platform/request-error';
import { colors, spacing } from '@/theme';
import { collaborationRequest, syncStudentLearning, useTeachingDashboard, refreshTeachingDashboardStrict } from './client';
import { TeachingLanding, TeachingRoster } from './TeachingLanding';
import { TeachingLessons } from './TeachingLessons';
import { TeachingLessonNotes } from './TeachingLessonNotes';
import { TeachingHomework } from './TeachingHomework';
import { StudentSharingOverview } from './StudentSharingOverview';
import { TeachingStudentSpace } from './TeachingStudentSpace';
import { TeachingQuestions } from './TeachingQuestions';
import { TeachingDossierScreen } from './TeachingDossierScreen';
import { TeachingEmptyState } from './TeachingEmptyState';
import { teachingStyles } from './TeachingControls';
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

type ViewName = 'account' | 'home' | 'schedule' | 'homework' | 'lesson' | 'notes' | 'students' | 'questions' | 'space' | 'new-homework' | 'dossier';
const views: ViewName[] = ['account', 'home', 'schedule', 'homework', 'lesson', 'notes', 'students', 'questions', 'space', 'new-homework', 'dossier'];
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
  const back = () => router.canGoBack() ? router.back() : router.replace(view === 'home' || dashboard?.profile?.status !== 'approved' || dashboard.profile.accessSuspended ? '/(tabs)' : '/teaching');
  const mutate = async (path: string, body: unknown) => { await collaborationRequest(path, { method: 'POST', body }); await refresh(); };
  if (!dashboard) {
    if (loading) {
      return <Screen header={<TopBar title="飞猪 ICAO" onBack={back} />} contentStyle={styles.page}><InlineLoadingState label="正在读取飞猪账号" /></Screen>;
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
  const approved = dashboard.profile?.status === 'approved' && !dashboard.profile.accessSuspended;
  const teacher = dashboard.profile?.role === 'teacher';
  const scopedDashboard = studentId && teacher ? { ...dashboard, relations: dashboard.relations.filter(r => r.studentId === studentId), items: dashboard.items.filter(i => i.studentId === studentId) } : dashboard;
  if (!approved || view === 'account') return <AccountView key={dashboard.profile?.userId ?? 'application'} dashboard={dashboard} onBack={back} onApply={body => mutate('/apply', body)} onOpen={() => router.replace('/teaching')} />;
  if (view === 'dossier') return <TeachingDossierScreen key={studentId || dashboard.profile!.userId} dashboard={dashboard} studentId={studentId || dashboard.profile!.userId} onBack={back} onRefresh={refresh} onSpace={() => open('space', studentId)} />;
  if (view === 'schedule' || (view === 'lesson' && teacher)) return <TeachingLessons key={`${view}:${studentId}:${params.itemId ?? ''}`} dashboard={dashboard} initialStudentId={studentId} onBack={back} initialMode={view === 'lesson' ? 'create' : 'calendar'} initialItemId={params.itemId} onCreate={body => mutate('/lessons', body)} onEdit={(id, body) => mutate(`/items/${id}/edit`, body)} />;
  if (view === 'notes' && !teacher) return <TeachingLessonNotes dashboard={dashboard} onBack={back} onOpenLesson={item => open('schedule', '', { itemId: item.id })} onOpenSchedule={() => open('schedule')} />;
  if (view === 'homework' || (view === 'new-homework' && teacher)) return <TeachingHomework key={`${view}:${studentId}:${params.itemId ?? ''}`} dashboard={scopedDashboard} onBack={back} initialMode={view === 'new-homework' ? 'create' : 'list'} initialItemId={params.itemId} onCreate={draft => mutate('/homework', draft)} onEdit={(id, body) => mutate(`/items/${id}/edit`, body)} onSubmitTask={(id, task, body) => mutate(`/homework/${id}/tasks/${task}`, body)} onFeedback={(id, body) => mutate(`/items/${id}/messages`, body)} onStudentSpace={(id, homeworkId) => {
    // Preserve the originating detail and scope in its own history entry.
    router.setParams({ itemId: homeworkId });
    open('space', id);
  }} onSync={async id => { await syncStudentLearning(id); await refresh(); }} />;
  if (view === 'space' && !teacher) return <StudentSharingOverview dashboard={dashboard} onBack={back}
    onSync={async id => {
      try { await syncStudentLearning(id); await refresh(); Alert.alert('同步完成'); }
      catch (error) { Alert.alert('未能同步', teachingUserMessage(error, '请稍后重试。')); }
    }}/>;
  if (view === 'space') return <TeachingStudentSpace dashboard={dashboard} onRefresh={() => refresh().catch(error => { Alert.alert('未能刷新', teachingUserMessage(error, '请稍后重试。')); })} studentId={studentId} onBack={back} />;
  if (view === 'questions') return <TeachingQuestions dashboard={dashboard} onRefresh={refresh} onBack={back} />;
  if (view === 'students' && teacher) return <TeachingRoster dashboard={dashboard} open={open} onBack={back}
    showPassed={params.section === 'passed'} onFilter={passed => router.setParams({ section: passed ? 'passed' : 'active' })}/>;
  return <TeachingLanding dashboard={dashboard} loading={loading} open={open} onBack={back}
    onTraining={() => router.push('/content/training')}
    onRefresh={() => void refresh().catch(error => Alert.alert('未能刷新', teachingUserMessage(error, '请稍后重试。')))}/>;
}
function AccountView({ dashboard, onBack, onApply, onOpen }: { dashboard: TeachingDashboard; onBack: () => void; onApply: (body: { role: TeachingRole; name: string; phone: string; applicationNote: string }) => Promise<void>; onOpen: () => void }) {
  const { account } = useAuth(); const profile = dashboard.profile;
  const [editing, setEditing] = useState(false); const [role, setRole] = useState<TeachingRole>(profile?.role ?? 'student'); const [name, setName] = useState(profile?.name ?? ''); const [phone, setPhone] = useState(profile?.phone ?? account?.phone ?? ''); const [note, setNote] = useState(profile?.applicationNote ?? ''); const [busy, setBusy] = useState(false);
  async function submit() {
    if (!name.trim() || !isTeachingContact(phone.trim())) { Alert.alert('请补全申请', '请填写姓名和有效联系手机号。'); return; }
    setBusy(true);
    try { await onApply({ role, name: name.trim(), phone: phone.trim(), applicationNote: note.trim() }); setEditing(false); }
    catch (e) { Alert.alert('未能提交', teachingUserMessage(e, '请重试')); }
    finally { setBusy(false); }
  }
  return <Screen scroll keyboard header={<TopBar title={!profile || editing ? '申请飞猪教学身份' : '飞猪 ICAO'} onBack={onBack} />} contentStyle={styles.accountPage}>
    {!profile || editing ? <>
      <TeachingRoleField value={role} onChange={setRole} disabled={Boolean(profile) || busy} />
      <Card style={styles.formCard}>
        <AppText style={styles.sectionTitle}>申请资料</AppText>
        <TextField label="姓名" accessibilityLabel="姓名" placeholder="请输入真实姓名" value={name} onChangeText={setName} editable={!busy} />
        <TextField label="联系手机号" accessibilityLabel="联系手机号" placeholder="用于联系上课与审核通知" value={phone} onChangeText={setPhone} editable={!busy} keyboardType="phone-pad" />
        <TextField label="申请备注（选填）" accessibilityLabel="申请备注" placeholder="可补充备考目标、考试时间或其他说明" multiline value={note} onChangeText={setNote} editable={!busy} />
      </Card>
      <Button disabled={busy} loading={busy} size="lg" onPress={() => void submit()}>{busy ? '正在提交' : '提交申请'}</Button>
    </> : <Card style={styles.account}>
      <FeizhuIcon size={40} /><AppText variant="sectionTitle">{profile.name}</AppText><AppText color={colors.mutedForeground}>{profile.role === 'teacher' ? '飞猪教师' : '飞猪学员'} · {profile.status === 'approved' ? '已开通' : profile.status === 'rejected' ? '申请未通过' : '审核中'}</AppText><AppText color={colors.mutedForeground}>{profile.phone}</AppText>
      {profile.reviewReply && profile.status === 'rejected' ? <AppText color={colors.destructive} variant="caption">审核回复：{profile.reviewReply}</AppText> : null}
      {profile.accessSuspended ? <AppText color={colors.mutedForeground} variant="caption">教学权限已暂停，请联系管理员恢复。已有学习记录会保留。</AppText> : profile.status === 'approved' ? <Button size="lg" onPress={onOpen}>进入{profile.role === 'teacher' ? '我的教学' : '我的课程'}</Button> : profile.status === 'rejected' ? <>{!profile.reviewReply ? <AppText color={colors.destructive} variant="caption">{profile.rejectionReason}</AppText> : null}<Button size="lg" onPress={() => setEditing(true)}>修改申请</Button></> : <Button variant="secondary" surface="grouped" onPress={() => void refreshTeachingDashboardStrict().catch((error) => Alert.alert('刷新未完成', teachingUserMessage(error, '请稍后重试')))}>刷新审核状态</Button>}
    </Card>}
  </Screen>;
}
const styles = StyleSheet.create({
  page: teachingStyles.page,
  accountPage: { ...teachingStyles.page, paddingTop: 12, paddingBottom: 56 },
  formCard: { backgroundColor: colors.secondary, borderRadius: 20, gap: 14, padding: 18 },
  sectionTitle: { fontSize: 13, lineHeight: 18, color: colors.mutedForeground, fontWeight: '500' },
  account: { backgroundColor: colors.secondary, borderRadius: 20, gap: spacing[3.5], padding: 20 },
});
