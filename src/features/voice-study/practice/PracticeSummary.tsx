import { View, StyleSheet } from 'react-native';
import type { PracticeReport } from '@icao/contracts/voice-practice';
import { AppText, Button } from '@/components/ui';
import { colors, spacing } from '@/theme';
import { PracticeDimensions } from './PracticeDimensions';

export function PracticeSummary({ report, analyzing, summarizing, onSummarize }: {
  report: PracticeReport; analyzing: string[]; summarizing: boolean; onSummarize: () => void;
}) {
  const questions = report.questions.filter(q => !q.removed && q.kind === 'practice');
  const answered = questions.filter(q => report.attempts.some(a => a.questionId === q.id));
  const duration = Math.max(0, Math.floor((Date.parse(report.endedAt ?? report.updatedAt) - Date.parse(report.createdAt)) / 1000));
  return <View style={s.root}>
    <AppText variant="caption" color={colors.mutedForeground}>
      {new Date(report.createdAt).toLocaleString()} · {report.mode === 'exam' ? 'OPI 模拟考试' : '口语对练'}
    </AppText>
    <View style={s.stats}>
      {[[`${answered.length}/${questions.length}`, '完成题目'], [`${Math.floor(duration / 60)} 分 ${duration % 60} 秒`, '本轮时长']].map(([value, label]) =>
        <View key={label} style={s.stat}><AppText variant="cardTitle">{value}</AppText><AppText variant="caption" color={colors.mutedForeground}>{label}</AppText></View>)}
    </View>
    <AppText variant="sectionTitle">本轮总评</AppText>
    {report.overall ? <>
      <AppText color={colors.foreground}>{report.overall.overview}</AppText>
      <PracticeDimensions dimensions={report.overall.dimensions} />
      {report.overall.version !== 4 ? <Button style={{alignSelf:"flex-start"}} variant="outline" size="sm" disabled={summarizing || !!analyzing.length} onPress={onSummarize}>{summarizing ? "正在更新总评" : "更新为文字初评"}</Button> : null}
    </> : <>
      <AppText color={colors.mutedForeground}>{!report.attempts.length ? '本轮尚无有效回答，暂无总评。' : analyzing.length ? '正在分析各题回答…' : summarizing ? '正在整理本轮总评…' : '各题原始回答已保存在下方，可生成本轮总评。'}</AppText>
      {report.attempts.length && !analyzing.length && !summarizing ? <Button variant="outline" onPress={onSummarize}>生成本轮总评</Button> : null}
    </>}
  </View>;
}
const s = StyleSheet.create({
  root: { gap: spacing[5] },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[8], paddingBottom: spacing[5], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  stat: { gap: spacing[1] },
});
