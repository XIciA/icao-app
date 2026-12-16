import { TrainingSharing } from './TrainingSharing';
import { teachingStyles } from './TeachingControls';
import { FeedbackDateField } from '@/features/feedback/FeedbackDateField';
import { TeachingSelectField } from './TeachingSelectField';
import {
  examOptions, examDraft, changeExamDate, examError, examPayload, teachingExam, teachingTimeLabel,
  teachingLearningHistory, type TeachingExamDraft, type TeachingDashboard, type TeachingDossier,
} from '@icao/contracts/learning-collaboration';
import { useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { AppText, Button, Card, Screen, TextField } from '@/components/ui';
import { BookOpen, FileText, History } from '@/components/ui/icons';
import { TopBar } from '@/components/navigation/TopBar';
import { colors, spacing } from '@/theme';
import { collaborationRequest } from './client';
import { TeachingEmptyState } from './TeachingEmptyState';
import { TeachingStatus } from './TeachingStatus';

type Props = {
  dashboard: TeachingDashboard; studentId: string; onBack: () => void;
  onRefresh: () => Promise<void>; onSpace: () => void;
};
export function TeachingDossierScreen({ dashboard, studentId, onBack, onRefresh, onSpace }: Props) {
  const profile = dashboard.profile;
  const allowed = profile?.status === 'approved' && !profile.accessSuspended && (profile.role === 'teacher' || profile.userId === studentId);
  const dossier = allowed && dashboard.dossiers?.find(d => d.studentId === studentId);
  return <Screen scroll keyboard header={<TopBar title={dashboard.profile?.role === 'teacher' ? '学生档案' : '我的档案'} onBack={onBack} />} contentStyle={styles.page}>
    {dossier ? <DossierContent key={studentId} dossier={dossier} teacher={dashboard.profile?.role === 'teacher'} onRefresh={onRefresh} onSpace={onSpace} /> : <TeachingEmptyState title="档案尚未建立" />}
  </Screen>;
}
function DossierContent({ dossier: d, teacher, onRefresh, onSpace }: {
  dossier: TeachingDossier; teacher: boolean; onRefresh: () => Promise<void>; onSpace: () => void;
}) {
  const [editing, setEditing] = useState(false), [expanded, setExpanded] = useState(false), [history, setHistory] = useState(false);
  const [summary, setSummary] = useState(''), [previous, setPrevious] = useState('');
  const [draft, setDraft] = useState<TeachingExamDraft>();
  const [showResults, setShowResults] = useState(false);
  const exam = teachingExam(d);
  const error = draft && (draft.revision !== (d.examRevision || '') ? '考试信息已更新，请取消后重新编辑' : examError(examPayload(draft)));
  const [busy, setBusy] = useState(false); const lock = useRef(false);
  const revisions = teachingLearningHistory(d);
  async function save(body: unknown, done: () => void) {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try { await collaborationRequest(`/dossiers/${d.studentId}/learning`, { method: 'POST', body }); await onRefresh(); done(); }
    catch (e) { Alert.alert('未能保存', e instanceof Error ? e.message : '请重试'); }
    finally { lock.current = false; setBusy(false); }
  }
  return <>
    <AppText variant="sectionTitle">{d.name}{d.graduated ? ' · 已结课' : ''}</AppText>
    <Card style={styles.section}>
      <AppText variant="cardTitle">基本信息</AppText>
      {[
        ['学号', d.studentNumber], ['姓名', d.name], ['联系手机号', d.phone], ['课程', d.course],
        ['报名日期', d.enrolledAt], ['授课教师', d.teacherName],
        ...(teacher ? [['监管教师', d.supervisorName === '资料字段：无额外权限' ? '' : d.supervisorName]] : []),
      ].map(([label, value]) => <Field key={label} label={label!} value={value || '未填写'} />)}
    </Card>
    <Card style={styles.section}>
      <View style={styles.row}><AppText variant="cardTitle">学习情况</AppText>{!draft && !editing ? <Button size="sm" variant="outline" accessibilityLabel="编辑考试信息" disabled={busy} onPress={() => setDraft(examDraft(d))}>编辑考试</Button> : null}</View>
      <Field label="已上课时" value={`${d.historicalLessons + d.completedLessons} 课时${d.historicalLessonsPending?'（历史课时待补）':''}`} />
      {draft ? <>
        <TeachingSelectField label="考试状态" value={draft.choice} options={examOptions(draft)} disabled={busy}
          onChange={choice => setDraft({ ...draft, choice })} />
        {draft.choice !== 'planned' ? <FeedbackDateField value={draft.date} disabled={busy} onChange={date => setDraft(changeExamDate(draft, date))} /> : null}
        {draft.choice === 'passed' ? <FeedbackDateField label="通过日期" value={draft.passDate} disabled={busy} onChange={passDate => setDraft({ ...draft, passDate })} /> : null}
        {draft.choice === 'failed' ? <AppText variant="caption">本次结果将保存在考试记录中，首页将回到待报名。</AppText> : null}
        {draft.choice === 'scheduled' && draft.date ? <AppText variant="caption">考试日后将自动显示待出成绩。</AppText> : null}
        {error ? <AppText color={colors.destructive} accessibilityRole="alert">{error}</AppText> : null}
        <View style={[styles.actions, styles.end]}>
          <Button size="sm" variant="outline" disabled={busy} onPress={() => setDraft(undefined)}>取消</Button>
          <Button size="sm" disabled={busy || !!error} onPress={() => void save(examPayload(draft), () => setDraft(undefined))}>保存考试信息</Button>
        </View>
      </> : <>
        <View style={[styles.field, styles.between]}>
          <AppText color={colors.mutedForeground} style={styles.label}>考试状态</AppText>
          <TeachingStatus label={exam.label} tone={d.examPassed ? 'completed' : exam.date ? 'pending' : 'neutral'}/>
        </View>
        {exam.date ? <Field label="考试时间" value={exam.date} /> : null}
        {d.examTime && d.examTime !== exam.date ? <Field label="原考试安排" value={d.examTime}/> : null}
        {teacher && d.legacyExamTime ? <Field label="历史考试安排" value={d.legacyExamTime}/> : null}
        {d.examPassed ? <Field label="通过日期" value={d.passDate || '待补充'} /> : null}
        {d.examResults?.length ? <>
          <Button size="sm" variant="ghost" onPress={() => setShowResults(value => !value)}>{showResults ? '收起考试记录' : '考试记录'}</Button>
          {showResults ? d.examResults.slice().reverse().map((item, i) => <Field key={i} label={item.result} value={[item.date, item.passDate && '通过于 ' + item.passDate].filter(Boolean).join(' · ')} />) : null}
        </> : null}
      </>}
    </Card>
    {teacher ? <Card style={styles.section}>
      <View style={styles.row}><AppText variant="cardTitle">学情状态跟进</AppText>{!editing && !draft ? <Button size="sm" variant="outline" accessibilityLabel="编辑学情状态跟进" onPress={() => {setSummary(d.learningSummary);setPrevious(d.learningSummary);setEditing(true);}}>编辑</Button> : null}</View>
      {editing ? <TextField style={styles.note} textAlignVertical="top" accessibilityLabel="学情状态跟进" placeholder="填写学情，仅教师和管理员可见" placeholderTextColor={colors.mutedForeground} multiline maxLength={20000} value={summary} onChangeText={setSummary} editable={!busy} /> : d.learningSummary ? <AppText numberOfLines={expanded ? undefined : 3}>{d.learningSummary}</AppText> : <TeachingEmptyState embedded title="暂无学情记录" icon={FileText} />}
      <View style={[styles.actions,styles.between]}>{d.learningSummary && !editing ? <Button size="sm" variant="outline" onPress={() => setExpanded(v=>!v)}>{expanded ? '收起' : '展开'}</Button> : null}<Button size="sm" variant="outline" onPress={() => setHistory(v=>!v)}>{history ? '收起历史' : '修改历史'}</Button>
        {editing ? <View style={styles.actions}>
          <Button size="sm" variant="outline" disabled={busy} onPress={() => setEditing(false)}>取消</Button>
          <Button size="sm" disabled={busy} onPress={() => void save({kind:'summary',text:summary,previous},()=>setEditing(false))}>保存</Button>
        </View> : null}
      </View>
      {history ? revisions.length ? revisions.map(h => <View key={h.id} style={[styles.history,h.color?{borderLeftColor:h.color,borderLeftWidth:3,paddingLeft:12}:undefined]}>
        <AppText variant="button">{h.label}</AppText><AppText variant="caption" color={colors.mutedForeground}>{h.author} · {teachingTimeLabel(h.at)}</AppText>
        {h.before !== undefined ? <><AppText variant="caption">修改前</AppText><AppText>{h.before}</AppText><AppText variant="caption">修改后</AppText></> : null}<AppText>{h.text || '已清空'}</AppText>
      </View>) : <TeachingEmptyState embedded title="暂无修改记录" icon={History} /> : null}
    </Card> : null}
    {teacher ? <TrainingSharing key={d.studentId} studentId={d.studentId} /> : null}
    {teacher ? <Button variant="outline" leading={<BookOpen size={20} color={colors.primary}/>} onPress={onSpace}>查看学习空间</Button> : null}
  </>;
}
function Field({label,value}:{label:string;value:string}) { return <View style={styles.field}><AppText color={colors.mutedForeground} style={styles.label}>{label}</AppText><AppText selectable style={styles.value}>{value}</AppText></View>; }
const styles = StyleSheet.create({
  page: teachingStyles.page, section: teachingStyles.section,
  row: { flexDirection:'row', alignItems:'center', justifyContent:'space-between', gap:spacing[2] }, actions: { flexDirection:'row',flexWrap:'wrap',gap:spacing[2] },
  field: { flexDirection:'row',flexWrap:'wrap',alignItems:'center', gap:12, paddingVertical:4, minHeight:32 },
  label: {width:96, fontSize:14, color:'#6e6e73'}, value:{flex:1,minWidth:120, textAlign:'right', fontSize:15, fontWeight:'500'},
  history: {gap:spacing[2],borderTopWidth:1,borderTopColor:colors.border,paddingTop:spacing[3]},
  between:{justifyContent:'space-between'}, end:{justifyContent:'flex-end'},
  note:{minHeight:112},
});
