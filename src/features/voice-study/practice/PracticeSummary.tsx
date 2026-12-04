import { View, StyleSheet } from 'react-native';
import type { PracticeReport } from '@icao/contracts/voice-practice';
import { AppText } from '@/components/ui';
import { colors, spacing } from '@/theme';

/** Finished-session overview derived from the saved report, never an invented score. */
export function PracticeSummary({ report, analyzing }: { report: PracticeReport; analyzing: string[] }) {
  const questions = report.questions.filter(q => !q.removed && q.kind === 'practice');
  const answered = questions.filter(q => report.attempts.some(a => a.questionId === q.id));
  const topics = [...new Set(answered.map(q => q.topic || q.category))];
  const reviews = answered.flatMap(q => {
    const attempt = report.attempts.filter(a => a.questionId === q.id).at(-1);
    return attempt?.analysis ? [{ question: q.text, attempt }] : [];
  });
  return <View style={s.root}>
    <AppText variant="caption" color={colors.mutedForeground}>
      {new Date(report.createdAt).toLocaleString()} · {report.mode === 'exam' ? 'OPI 模拟考试' : '口语对练'}
    </AppText>
    <AppText variant="pageTitle">本轮练习已结束</AppText>
    <View style={s.stats}>
      {[['完成题目', `${answered.length}/${questions.length}`], ['保留回答', `${report.attempts.length} 次`]].map(([label, value]) =>
        <View key={label} style={s.stat}><AppText variant="sectionTitle">{value}</AppText><AppText color={colors.mutedForeground}>{label}</AppText></View>)}
    </View>
    <AppText>{answered.length ? `本轮练习了${topics.join('、')}。${questions.length > answered.length ? `还有 ${questions.length - answered.length} 道题未回答。` : '已完成本轮全部题目。'}` : '本轮没有完成作答。已添加的题目保留在下方。'}</AppText>
    {reviews.length ? <View style={s.root}>
      <AppText variant="sectionTitle">表达回顾</AppText>
      {reviews.slice(0, 3).map(({ question, attempt }) => <View key={attempt.id} style={s.example}>
        <AppText variant="button">{question}</AppText>
        <AppText variant="caption" color={colors.mutedForeground}>原回答</AppText>
        <AppText color={colors.mutedForeground}>{attempt.transcript}</AppText>
        <AppText variant="caption" color={colors.mutedForeground}>保留原意的修正</AppText>
        <AppText>{attempt.analysis!.corrected}</AppText>
        <AppText color={colors.mutedForeground}>{attempt.analysis!.language}</AppText>
      </View>)}
    </View> : <AppText color={colors.mutedForeground}>{analyzing.length ? '正在整理本轮回答建议…' : report.attempts.length ? '原始回答已保存，可在下方逐题生成或重试建议。' : '开始新的对练后，你的回答和修改建议会保存在报告中。'}</AppText>}
  </View>;
}
const s = StyleSheet.create({
  root: { gap: spacing[4] },
  stats: { flexDirection: 'row', gap: spacing[8] },
  stat: { gap: spacing[1] },
  example: { gap: spacing[2], paddingVertical: spacing[3], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
});
