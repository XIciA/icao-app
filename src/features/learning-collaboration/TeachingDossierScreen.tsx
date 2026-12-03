import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import type { TeachingDashboard, TeachingDossier } from '@icao/contracts/learning-collaboration';
import { AppText, Button, Card, Screen, TextField } from '@/components/ui';
import { BookOpen, CalendarDays, ClipboardList, FileText, History, MessageCircle, type LucideIcon } from '@/components/ui/icons';
import { TopBar } from '@/components/navigation/TopBar';
import { colors, spacing } from '@/theme';
import { collaborationRequest } from './client';
import { TeachingEmptyState } from './TeachingEmptyState';

type Props = {
  dashboard: TeachingDashboard;
  studentId: string;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onLessons: () => void;
  onHomework: () => void;
  onSpace: () => void;
  initialSection?: string;
};
export function TeachingDossierScreen({ dashboard, studentId, onBack, onRefresh, onLessons, onHomework, onSpace, initialSection = '基本信息' }: Props) {
  const dossier = dashboard.dossiers?.find(d => d.studentId === studentId);
  return <Screen scroll keyboard header={<TopBar title={dashboard.profile?.role === 'teacher' ? '学生档案' : '我的档案'} onBack={onBack} />} contentStyle={styles.page}>
    {dossier ? <DossierContent key={studentId} dossier={dossier} teacher={dashboard.profile?.role === 'teacher'} owner={dashboard.profile?.userId ?? ''} onRefresh={onRefresh} onLessons={onLessons} onHomework={onHomework} onSpace={onSpace} initialSection={initialSection} /> : <TeachingEmptyState title="档案尚未建立" />}
  </Screen>;
}
function DossierContent({ dossier: d, teacher, owner, onRefresh, onLessons, onHomework, onSpace, initialSection }: {
  dossier: TeachingDossier; teacher: boolean; owner: string; onRefresh: () => Promise<void>;
  onLessons: () => void; onHomework: () => void; onSpace: () => void; initialSection: string;
}) {
  const [section, setSection] = useState(initialSection === '学习情况' ? '学习情况' : '基本信息');
  const [editing, setEditing] = useState(false);
  const [summary, setSummary] = useState(d.learningSummary);
  const [followup, setFollowup] = useState('');
  const [publicNote, setPublicNote] = useState(false);
  const [editId, setEditId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  async function save(body: unknown) {
    setBusy(true);
    try {
      await collaborationRequest(`/dossiers/${d.studentId}/learning`, { method: 'POST', body });
      await onRefresh(); setEditing(false); setFollowup(''); setEditId(undefined);
    } catch (e) { Alert.alert('未能保存', e instanceof Error ? e.message : '请重试'); }
    finally { setBusy(false); }
  }
  return <>
    <AppText variant="sectionTitle">{d.name}{d.graduated ? ' · 已结课' : ''}</AppText>
    <View style={styles.tabs}>{['基本信息', '学习情况'].map(label => <Button key={label} size="sm" variant={section === label ? 'primary' : 'outline'} onPress={() => setSection(label)}>{label}</Button>)}</View>
    {section === '基本信息' ? <Card style={styles.section}>
      {[
        ['学号', d.studentNumber], ['姓名', d.name], ['联系手机号', d.phone], ['课程', d.course],
        ['报名日期', d.enrolledAt], ['授课教师', d.teacherName], ['监管教师', d.supervisorName],
        ['累计课时', `${d.historicalLessons + d.completedLessons} 课时`],
      ].map(([label, value]) => <View key={label} style={styles.field}><AppText color={colors.mutedForeground} style={styles.label}>{label}</AppText><AppText selectable style={styles.value}>{value || '未填写'}</AppText></View>)}
    </Card> : <>
      <Card style={styles.section}>
        <AppText variant="cardTitle">学情说明</AppText>
        {editing ? <><TextField label="学情说明" multiline value={summary} onChangeText={setSummary} /><Button disabled={busy} onPress={() => void save({ kind: 'summary', text: summary })}>保存</Button></> : d.learningSummary ? <AppText>{d.learningSummary}</AppText> : <TeachingEmptyState embedded title="暂无学情说明" icon={FileText} />}
        {teacher ? <>
          <View style={styles.tabs}><Button size="sm" variant="ghost" onPress={() => { setSummary(d.learningSummary); setEditing(v => !v); }}>{editing ? '取消' : '编辑'}</Button><Button size="sm" variant="ghost" onPress={() => setHistory(v => !v)}>{history ? '收起历史' : '修改历史'}</Button></View>
          {history ? d.summaryHistory?.length ? d.summaryHistory.map((h, i) => <View key={i} style={styles.history}><AppText>{h.text || '空白'}</AppText><AppText variant="caption" color={colors.mutedForeground}>{new Date(h.at).toLocaleString('zh-CN')}</AppText></View>) : <TeachingEmptyState embedded title="暂无修改记录" icon={History} /> : null}
        </> : null}
      </Card>
      <Card style={styles.section}>
        <AppText variant="cardTitle">考试信息</AppText>
        {d.examinations.length ? d.examinations.map(e => <View key={e.id} style={styles.section}>
          <AppText>{e.time || '时间未确定'} · {e.status}</AppText>{e.result ? <AppText>{e.result}</AppText> : null}{e.note ? <AppText>{e.note}</AppText> : null}
        </View>) : <TeachingEmptyState embedded title="暂无考试安排" icon={CalendarDays} />}
      </Card>
      <AppText variant="sectionTitle">状态跟进</AppText>
      {[...d.followups].reverse().map(f => <Card key={f.id} style={styles.section}>
        <AppText>{f.text}</AppText><AppText variant="caption" color={colors.mutedForeground}>{f.author} · {new Date(f.at).toLocaleString('zh-CN')}{teacher ? ` · ${f.visibility === 'internal' ? '内部记录' : '学生可见'}` : ''}</AppText>
        {teacher && f.by === owner ? <Button variant="ghost" onPress={() => { setEditId(f.id); setFollowup(f.text); setPublicNote(f.visibility === 'student'); }}>修改</Button> : null}
        {teacher && history ? f.history?.map((h, i) => <View key={i} style={styles.history}><AppText>{h.text}</AppText><AppText variant="caption" color={colors.mutedForeground}>{new Date(h.at).toLocaleString('zh-CN')}</AppText></View>) : null}
      </Card>)}
      {!d.followups.length ? <TeachingEmptyState title="暂无跟进记录" icon={MessageCircle} /> : null}
      {teacher ? <Card style={styles.section}>
        <TextField label={editId ? '修改跟进' : '新增跟进'} multiline value={followup} onChangeText={setFollowup} />
        <Button variant="outline" onPress={() => setPublicNote(v => !v)}>{publicNote ? '学生可见' : '仅教师与管理员可见'}</Button>
        <Button disabled={busy || !followup.trim()} onPress={() => void save({ kind: 'followup', id: editId, text: followup, visibility: publicNote ? 'student' : 'internal' })}>保存跟进</Button>
        {editId ? <Button variant="ghost" onPress={() => { setEditId(undefined); setFollowup(''); }}>取消</Button> : null}
      </Card> : null}
    </>}
    <Card style={styles.shortcuts}>
      <RecordShortcut label="课程记录" icon={CalendarDays} onPress={onLessons} />
      <RecordShortcut label="作业记录" icon={ClipboardList} onPress={onHomework} />
      {teacher ? <RecordShortcut label="学习空间" icon={BookOpen} onPress={onSpace} /> : null}
    </Card>
  </>;
}
function RecordShortcut({ label, icon: Icon, onPress }: { label: string; icon: LucideIcon; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.shortcut}><Icon size={24} color={colors.primary} /><AppText variant="caption">{label}</AppText></Pressable>;
}
const styles = StyleSheet.create({
  page: { gap: spacing[4], paddingVertical: spacing[4] },
  section: { gap: spacing[3] },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  field: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: spacing[3], paddingVertical: spacing[2] },
  label: { width: 100 }, value: { flex: 1, minWidth: 120 },
  history: { gap: spacing[2], borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: spacing[3] },
  shortcuts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] },
  shortcut: { flex: 1, minWidth: 80, minHeight: 80, alignItems: 'center', justifyContent: 'center', gap: spacing[2] },
});
