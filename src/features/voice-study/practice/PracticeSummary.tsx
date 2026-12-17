import { View, StyleSheet } from 'react-native';
import type { PracticeReport } from '@icao/contracts/voice-practice';
import { AppText, Button } from '@/components/ui';
import { AiGeneratedContentLabel } from '@/features/ai/AiGeneratedContentLabel';
import { colors } from '@/theme';
import { PracticeDimensions } from './PracticeDimensions';
import { practiceDuration } from './duration';

export function PracticeSummary({ report, analyzing, summarizing, onSummarize, readOnly = false }: {
  report: PracticeReport; analyzing: string[]; summarizing: boolean; onSummarize?: () => void; readOnly?: boolean;
}) {
  const questions = report.questions.filter(q => !q.removed && q.kind === 'practice');
  const answered = questions.filter(q => report.attempts.some(a => a.questionId === q.id));
  const duration = practiceDuration(report.duration);
  const completed = report.attempts.filter(item => item.analysis).length;
  const stats = [[`${answered.length}/${questions.length}`, '完成题目']];
  if (duration) stats.push([duration.value, duration.label]);
  return <View style={s.root}>
    <AppText style={s.meta}>
      {new Date(report.createdAt).toLocaleString()} · {report.mode === 'exam' ? 'OPI 模拟考试' : 'AI 口语对练'}
    </AppText>
    <View style={s.stats}>
      {stats.map(([value, label], index) =>
        <View key={label} style={s.stat}>
          {index > 0 && <View style={s.divider} />}
          <AppText style={s.value} numberOfLines={1} adjustsFontSizeToFit>{value}</AppText>
          <AppText style={s.caption}>{label}</AppText>
        </View>)}
    </View>
    <AppText style={s.heading}>本轮总评</AppText>
    {report.overall ? <>
      <View style={s.card}>
        <View style={s.metaRow}>
          <AiGeneratedContentLabel />
          {report.overall.version === 4 || report.overall.basis === 'text' ? <AppText variant="caption" color={colors.mutedForeground}>基于文字</AppText> : null}
        </View>
        <AppText style={s.overview}>{report.overall.overview}</AppText>
      </View>
      <AppText style={s.heading}>分项建议</AppText>
      <PracticeDimensions dimensions={report.overall.dimensions} />
      {!readOnly && (report.overall.version ?? 0) < 4 ? <Button style={{ alignSelf: 'flex-start' }} variant="outline" size="sm" disabled={summarizing || !!analyzing.length} onPress={onSummarize}>{summarizing ? '正在更新总评' : '更新本轮总评'}</Button> : null}
    </> : <View style={s.card}>
      {report.endedAt && report.attempts.length > 0 ? (
        <AppText style={s.meta} accessibilityLiveRegion="polite">
          已完成 {completed} / {report.attempts.length} 条点评
        </AppText>
      ) : null}
      {!readOnly && report.attempts.length > 0 && !analyzing.length && !summarizing
        ? <Button variant="outline" onPress={onSummarize}>生成本轮总评</Button>
        : <AppText style={s.overview} color={colors.mutedForeground}>{!report.attempts.length ? '本轮尚未作答。' : analyzing.length ? '正在分析各题回答，可稍后在历史报告查看。' : summarizing ? '正在整理总评，可稍后在历史报告查看。' : '暂无总评'}</AppText>}
    </View>}
  </View>;
}
const s = StyleSheet.create({
  root: { gap: 16 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  meta: { fontSize: 13, lineHeight: 18, color: colors.mutedForeground, paddingHorizontal: 2, fontVariant: ['tabular-nums'] },
  stats: { flexDirection: 'row', paddingHorizontal: 12, paddingVertical: 18, borderRadius: 22, backgroundColor: '#F5F5F7' },
  stat: { flex: 1, alignItems: 'center', gap: 4 },
  divider: { position: 'absolute', top: '14%', bottom: '14%', left: 0, width: 0.5, backgroundColor: 'rgba(60,60,67,0.14)' },
  value: { fontSize: 23, fontWeight: '700', letterSpacing: -0.55, fontVariant: ['tabular-nums'], lineHeight: 28 },
  caption: { fontSize: 12.5, lineHeight: 17, color: colors.mutedForeground },
  heading: { fontSize: 13, fontWeight: '500', lineHeight: 18, color: colors.mutedForeground, paddingLeft: 4, paddingTop: 4, marginBottom: -8 },
  card: { paddingVertical: 16, paddingHorizontal: 18, gap: 12, borderRadius: 20, backgroundColor: '#F5F5F7' },
  overview: { fontSize: 15, lineHeight: 23 },
});
