import { teachingStyles } from './TeachingControls';
import { teachingTimeLabel } from '@icao/contracts/learning-collaboration';
import { useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { teachingLearningHistory, type TeachingDashboard, type TeachingDossier } from '@icao/contracts/learning-collaboration';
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
  const dossier = dashboard.dossiers?.find(d => d.studentId === studentId);
  return <Screen scroll keyboard header={<TopBar title={dashboard.profile?.role === 'teacher' ? '学生档案' : '我的档案'} onBack={onBack} />} contentStyle={styles.page}>
    {dossier ? <DossierContent key={studentId} dossier={dossier} teacher={dashboard.profile?.role === 'teacher'} onRefresh={onRefresh} onSpace={onSpace} /> : <TeachingEmptyState title="档案尚未建立" />}
  </Screen>;
}
function DossierContent({ dossier: d, teacher, onRefresh, onSpace }: {
  dossier: TeachingDossier; teacher: boolean; onRefresh: () => Promise<void>; onSpace: () => void;
}) {
  const [editing, setEditing] = useState(false), [expanded, setExpanded] = useState(false), [history, setHistory] = useState(false);
  const [summary, setSummary] = useState(''), [previous, setPrevious] = useState('');
  const [examEditing, setExamEditing] = useState(false), [examTime, setExamTime] = useState(''), [passed, setPassed] = useState(false), [examDate,setExamDate]=useState('');
  const [busy, setBusy] = useState(false); const lock = useRef(false);
  const revisions = teachingLearningHistory(d);
  async function save(body: unknown, done: () => void) {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try { await collaborationRequest(`/dossiers/${d.studentId}/learning`, { method: 'POST', body }); await onRefresh(); done(); }
    catch (e) { Alert.alert('未能保存', e instanceof Error ? e.message : '请重试'); }
    finally { lock.current = false; setBusy(false); }
  }
  const time = d.examTime ?? d.examinations.at(-1)?.time ?? '';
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
      <View style={styles.row}><AppText variant="cardTitle">学习情况</AppText>{teacher && !examEditing ? <Button size="sm" variant="outline" accessibilityLabel="编辑考试信息" onPress={() => {setExamTime(time);setExamDate(d.examDate??'');setPassed(d.examPassed ?? false);setExamEditing(true);}}>编辑</Button> : null}</View>
      <Field label="已上课时" value={`${d.historicalLessons + d.completedLessons} 课时${d.historicalLessonsPending?'（历史课时待补）':''}`} />
      {examEditing ? <>
        <TextField label="考试时间" accessibilityLabel="考试时间" value={examTime} onChangeText={setExamTime} maxLength={160} placeholder="填写日期或预计时间" editable={!busy} />
        <TextField label="明确考试日期（选填）" accessibilityLabel="明确考试日期" value={examDate} onChangeText={setExamDate} placeholder="YYYY-MM-DD" editable={!busy}/>
        <AppText variant="button">考试状态</AppText><View style={styles.actions}>{[false,true].map(value => <Button key={String(value)} size="sm" variant="outline" accessibilityState={{selected:passed===value}} disabled={busy} style={passed === value ? value ? styles.passed : styles.notPassed : undefined} onPress={() => setPassed(value)}>{value ? '已通过' : '未通过'}</Button>)}</View>
        <View style={styles.actions}><Button size="sm" disabled={busy} onPress={() => void save({kind:'exam',time:examTime,date:examDate,passed},()=>setExamEditing(false))}>保存</Button><Button size="sm" variant="outline" disabled={busy} onPress={() => setExamEditing(false)}>取消</Button></View>
      </> : <><Field label="考试时间" value={time || '未填写'} />{d.examDate?<Field label="明确考试日期" value={d.examDate}/>:null}<View style={styles.field}><AppText color={colors.mutedForeground} style={styles.label}>考试状态</AppText><TeachingStatus label={d.examPassed ? '已通过' : '未通过'} tone={d.examPassed ? 'completed' : 'neutral'} /></View></>}
    </Card>
    {teacher ? <Card style={styles.section}>
      <View style={styles.row}><AppText variant="cardTitle">学情状态跟进</AppText>{!editing ? <Button size="sm" variant="outline" accessibilityLabel="编辑学情状态跟进" onPress={() => {setSummary(d.learningSummary);setPrevious(d.learningSummary);setEditing(true);}}>编辑</Button> : null}</View>
      {editing ? <>
        <TextField label="学情状态跟进" accessibilityLabel="学情状态跟进" multiline maxLength={20000} value={summary} onChangeText={setSummary} editable={!busy} />
        <View style={styles.actions}><Button size="sm" disabled={busy} onPress={() => void save({kind:'summary',text:summary,previous},()=>setEditing(false))}>保存</Button><Button size="sm" variant="outline" disabled={busy} onPress={() => setEditing(false)}>取消</Button></View>
      </> : d.learningSummary ? <AppText numberOfLines={expanded ? undefined : 3}>{d.learningSummary}</AppText> : <TeachingEmptyState embedded title="暂无学情记录" icon={FileText} />}
      <View style={styles.actions}>{d.learningSummary && !editing ? <Button size="sm" variant="outline" onPress={() => setExpanded(v=>!v)}>{expanded ? '收起' : '展开'}</Button> : null}<Button size="sm" variant="outline" onPress={() => setHistory(v=>!v)}>{history ? '收起历史' : '修改历史'}</Button></View>
      {history ? revisions.length ? revisions.map(h => <View key={h.id} style={[styles.history,h.color?{borderLeftColor:h.color,borderLeftWidth:3,paddingLeft:12}:undefined]}>
        <AppText variant="button">{h.label}</AppText><AppText variant="caption" color={colors.mutedForeground}>{h.author} · {teachingTimeLabel(h.at)}</AppText>
        {h.before !== undefined ? <><AppText variant="caption">修改前</AppText><AppText>{h.before}</AppText><AppText variant="caption">修改后</AppText></> : null}<AppText>{h.text || '已清空'}</AppText>
      </View>) : <TeachingEmptyState embedded title="暂无修改记录" icon={History} /> : null}
    </Card> : null}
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
  passed:{backgroundColor:colors.answerCorrectBackground,borderColor:colors.successForeground},notPassed:{backgroundColor:colors.muted,borderColor:colors.mutedForeground},
});
