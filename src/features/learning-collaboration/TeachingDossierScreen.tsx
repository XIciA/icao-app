import { isWideLayout } from '@/components/platform/adaptive-layout';
import { teachingStyles } from './TeachingControls';
import { studentColor } from './TeachingCalendarMarker';
import { FeedbackDateField } from '@/features/feedback/FeedbackDateField';
import { TeachingSelectField } from './TeachingSelectField';
import {
  examOptions, examDraft, changeExamDate, examError, examPayload, teachingExam, teachingTimeLabel,
  teachingLearningHistory, type TeachingExamDraft, type TeachingDashboard, type TeachingDossier,
} from '@icao/contracts/learning-collaboration';
import { useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText, Button, Card, Screen, TextField } from '@/components/ui';
import { ChevronRight, FileText, History, RefreshCw } from '@/components/ui/icons';
import { TopBar } from '@/components/navigation/TopBar';
import { ServiceIcon } from '@/components/visual/ServiceIcon';
import { colors, spacing } from '@/theme';
import { collaborationRequest } from './client';
import { TeachingEmptyState } from './TeachingEmptyState';
import { TeachingStatus } from './TeachingStatus';

function formatSharedAt(value: string | null | undefined) {
  if (!value) return undefined;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return value;
  return parsed.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

type Props = {
  dashboard: TeachingDashboard; studentId: string; onBack: () => void;
  onRefresh: () => Promise<void>; onSpace: () => void;
};
export function TeachingDossierScreen({ dashboard, studentId, onBack, onRefresh, onSpace }: Props) {
  const wide = isWideLayout(useAppViewportDimensions().width);
  const profile = dashboard.profile;
  const teacher = profile?.role === 'teacher';
  const allowed = profile?.status === 'approved' && !profile.accessSuspended && (teacher || profile.userId === studentId);
  const dossier = allowed && dashboard.dossiers?.find(d => d.studentId === studentId);
  const relation = dashboard.relations.find(r => r.studentId === studentId);
  const rosterIds = dashboard.relations.map(r => r.studentId);
  return <Screen scroll keyboard header={<TopBar title={teacher ? '学生档案' : '我的档案'} onBack={onBack} />} contentStyle={wide ? styles.widePage : styles.page}>
    {dossier
      ? <DossierContent key={studentId} dossier={dossier} teacher={teacher} wide={wide} sharedAt={relation?.sharedAt}
          accent={studentColor(dossier.studentId, rosterIds.length ? rosterIds : [dossier.studentId])}
          onRefresh={onRefresh} onSpace={onSpace} />
      : <TeachingEmptyState title="档案尚未建立" />}
  </Screen>;
}
function DossierContent({ dossier: d, teacher, wide, sharedAt, accent, onRefresh, onSpace }: {
  dossier: TeachingDossier; teacher: boolean; wide: boolean; sharedAt?: string | null; accent: string;
  onRefresh: () => Promise<void>; onSpace: () => void;
}) {
  const [editing, setEditing] = useState(false), [expanded, setExpanded] = useState(false), [history, setHistory] = useState(false);
  const [summary, setSummary] = useState(''), [previous, setPrevious] = useState('');
  const [draft, setDraft] = useState<TeachingExamDraft>();
  const [showResults, setShowResults] = useState(false);
  const exam = teachingExam(d);
  const error = draft && (draft.revision !== (d.examRevision || '') ? '考试信息已更新，请取消后重新编辑' : examError(examPayload(draft)));
  const [busy, setBusy] = useState(false); const lock = useRef(false);
  const revisions = teachingLearningHistory(d);
  const sharedAtLabel = formatSharedAt(sharedAt);
  const heroSubtitle = d.studentNumber
    ? [d.course, `学号 ${d.studentNumber}`].filter(Boolean).join(' · ')
    : d.course ? `课程 · ${d.course}` : '';
  async function save(body: unknown, done: () => void) {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try { await collaborationRequest(`/dossiers/${d.studentId}/learning`, { method: 'POST', body }); await onRefresh(); done(); }
    catch (e) { Alert.alert('未能保存', e instanceof Error ? e.message : '请重试'); }
    finally { lock.current = false; setBusy(false); }
  }
  const heroCard = <Card style={styles.heroCard}>
    <View style={styles.heroTop}>
      <View style={[styles.avatar, { backgroundColor: `${accent}24` }]}>
        <AppText style={[styles.avatarText, { color: accent }]}>{Array.from(d.name)[0] ?? '学'}</AppText>
      </View>
      <View style={styles.heroCopy}>
        <View style={styles.heroNameRow}>
          <AppText style={styles.heroName} numberOfLines={1}>{d.name}</AppText>
          {d.graduated
            ? <TeachingStatus label="已结课" tone="completed" />
            : <View style={styles.activePill}><AppText style={styles.activePillText}>在读</AppText></View>}
        </View>
        {heroSubtitle ? <AppText style={styles.heroSub} numberOfLines={1}>{heroSubtitle}</AppText> : null}
      </View>
    </View>
    {teacher ? <>
      <View style={styles.divider} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="查看学习空间"
        onPress={onSpace}
        style={({ pressed }) => [styles.spaceEntry, pressed && styles.spaceEntryPressed]}
      >
        <ServiceIcon icon={RefreshCw} color={colors.primary} size={32} />
        <View style={styles.spaceCopy}>
          <AppText style={styles.spaceTitle}>学生学习空间</AppText>
          <AppText numberOfLines={1} style={styles.spaceMeta}>
            {sharedAtLabel ? `最近同步 ${sharedAtLabel}` : '暂未开启共享 · 点击查看'}
          </AppText>
        </View>
        <View style={styles.spaceCta}>
          <AppText style={styles.spaceCtaText}>查看学习空间</AppText>
          <ChevronRight size={14} color={colors.primary} strokeWidth={2.2} />
        </View>
      </Pressable>
    </> : null}
  </Card>;

  const basicCard = <Card style={styles.section}>
    <AppText variant="cardTitle">基本信息</AppText>
    {[
      ['学号', d.studentNumber], ['姓名', d.name], ['联系手机号', d.phone], ['课程', d.course],
      ['报名日期', d.enrolledAt], ['授课教师', d.teacherName],
      ...(teacher ? [['监管教师', d.supervisorName === '资料字段：无额外权限' ? '' : d.supervisorName]] : []),
    ].map(([label, value]) => <Field key={label} label={label!} value={value || '未填写'} />)}
  </Card>;

  const learningCard = <Card style={styles.section}>
    <View style={styles.row}><AppText variant="cardTitle">学习情况</AppText>{!draft && !editing ? <Button size="sm" variant="outline" accessibilityLabel="编辑考试信息" disabled={busy} onPress={() => setDraft(examDraft(d))}>编辑考试</Button> : null}</View>
    <Field label="已上课时" value={`${d.historicalLessons + d.completedLessons} 课时${d.historicalLessonsPending ? '（历史课时待补）' : ''}`} />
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
        <TeachingStatus label={exam.label} tone={d.examPassed ? 'completed' : exam.date ? 'pending' : 'neutral'} />
      </View>
      {exam.date ? <Field label="考试时间" value={exam.date} /> : null}
      {d.examTime && d.examTime !== exam.date ? <Field label="原考试安排" value={d.examTime} /> : null}
      {teacher && d.legacyExamTime ? <Field label="历史考试安排" value={d.legacyExamTime} /> : null}
      {d.examPassed ? <Field label="通过日期" value={d.passDate || '待补充'} /> : null}
      {d.examResults?.length ? <>
        <Button size="sm" variant="ghost" onPress={() => setShowResults(value => !value)}>{showResults ? '收起考试记录' : '考试记录'}</Button>
        {showResults ? d.examResults.slice().reverse().map((item, i) => <Field key={i} label={item.result} value={[item.date, item.passDate && '通过于 ' + item.passDate].filter(Boolean).join(' · ')} />) : null}
      </> : null}
    </>}
  </Card>;

  const followupCard = teacher ? <Card style={styles.section}>
    <View style={styles.row}><AppText variant="cardTitle">学情状态跟进</AppText>{!editing && !draft ? <Button size="sm" variant="outline" accessibilityLabel="编辑学情状态跟进" onPress={() => { setSummary(d.learningSummary); setPrevious(d.learningSummary); setEditing(true); }}>编辑</Button> : null}</View>
    {editing ? <TextField style={styles.note} textAlignVertical="top" accessibilityLabel="学情状态跟进" placeholder="填写学情，仅教师和管理员可见" placeholderTextColor={colors.mutedForeground} multiline maxLength={20000} value={summary} onChangeText={setSummary} editable={!busy} /> : d.learningSummary ? <AppText numberOfLines={expanded ? undefined : 3}>{d.learningSummary}</AppText> : <TeachingEmptyState embedded title="暂无学情记录" icon={FileText} />}
    <View style={[styles.actions, styles.between]}>{d.learningSummary && !editing ? <Button size="sm" variant="outline" onPress={() => setExpanded(v => !v)}>{expanded ? '收起' : '展开'}</Button> : null}<Button size="sm" variant="outline" onPress={() => setHistory(v => !v)}>{history ? '收起历史' : '修改历史'}</Button>
      {editing ? <View style={styles.actions}>
        <Button size="sm" variant="outline" disabled={busy} onPress={() => setEditing(false)}>取消</Button>
        <Button size="sm" disabled={busy} onPress={() => void save({ kind: 'summary', text: summary, previous }, () => setEditing(false))}>保存</Button>
      </View> : null}
    </View>
    {history ? revisions.length ? revisions.map(h => <View key={h.id} style={[styles.history, h.color ? { borderLeftColor: h.color, borderLeftWidth: 3, paddingLeft: 12 } : undefined]}>
      <AppText variant="button">{h.label}</AppText><AppText variant="caption" color={colors.mutedForeground}>{h.author} · {teachingTimeLabel(h.at)}</AppText>
      {h.before !== undefined ? <><AppText variant="caption">修改前</AppText><AppText>{h.before}</AppText><AppText variant="caption">修改后</AppText></> : null}<AppText>{h.text || '已清空'}</AppText>
    </View>) : <TeachingEmptyState embedded title="暂无修改记录" icon={History} /> : null}
  </Card> : null;

  if (wide) {
    return <View style={styles.split}>
      <View style={styles.col}>{heroCard}{basicCard}</View>
      <View style={styles.col}>{learningCard}{followupCard}</View>
    </View>;
  }
  return <>{heroCard}{basicCard}{learningCard}{followupCard}</>;
}
function Field({ label, value }: { label: string; value: string }) { return <View style={styles.field}><AppText color={colors.mutedForeground} style={styles.label}>{label}</AppText><AppText selectable style={styles.value}>{value}</AppText></View>; }
const styles = StyleSheet.create({
  page: teachingStyles.page,
  widePage: teachingStyles.widePage,
  split: { flexDirection: 'row', gap: 20, alignItems: 'flex-start' },
  col: { flex: 1, minWidth: 0, gap: 16 },
  section: teachingStyles.section,
  heroCard: { ...teachingStyles.section, gap: 14 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 19, fontWeight: '700' },
  heroCopy: { flex: 1, minWidth: 0, gap: 3 },
  heroNameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  heroName: { fontSize: 21, lineHeight: 26, fontWeight: '700', letterSpacing: -0.44, color: colors.foreground, flexShrink: 1 },
  heroSub: { fontSize: 13.5, lineHeight: 18, color: colors.mutedForeground, fontVariant: ['tabular-nums'] },
  activePill: { paddingHorizontal: 9, minHeight: 24, borderRadius: 99, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0, 122, 255, 0.10)' },
  activePillText: { fontSize: 12, lineHeight: 16, fontWeight: '500', color: colors.primary },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(60, 60, 67, 0.12)' },
  spaceEntry: { flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 48, paddingVertical: 4, paddingHorizontal: 4, marginHorizontal: -4, borderRadius: 14 },
  spaceEntryPressed: { backgroundColor: 'rgba(60, 60, 67, 0.06)' },
  spaceCopy: { flex: 1, minWidth: 0, gap: 2 },
  spaceTitle: { fontSize: 15, lineHeight: 20, fontWeight: '600', letterSpacing: -0.18, color: colors.foreground },
  spaceMeta: { fontSize: 12.5, lineHeight: 17, color: colors.mutedForeground, fontVariant: ['tabular-nums'] },
  spaceCta: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 99, backgroundColor: 'rgba(0, 122, 255, 0.11)', flexShrink: 0 },
  spaceCtaText: { fontSize: 13, lineHeight: 17, fontWeight: '600', color: colors.primary },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[2] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  field: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, paddingVertical: 4, minHeight: 32 },
  label: { width: 96, fontSize: 14, color: '#6e6e73' },
  value: { flex: 1, minWidth: 120, textAlign: 'right', fontSize: 15, fontWeight: '500', fontVariant: ['tabular-nums'] },
  history: { gap: spacing[2], borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing[3] },
  between: { justifyContent: 'space-between' },
  end: { justifyContent: 'flex-end' },
  note: { minHeight: 112 },
});
