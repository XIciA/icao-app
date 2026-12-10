import { useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import type {
  PracticeReport,
  PracticeAttempt,
} from '@icao/contracts/voice-practice';
import { AppText, Button } from '@/components/ui';
import { ChevronDown, Check, Trash2 } from '@/components/ui/icons';
import { MediaAttachment } from '@/features/learning-collaboration/MediaAttachment';
import { PracticeDimensions } from './PracticeDimensions';
import { colors, spacing } from '@/theme';
function Attempt({
  attempt,
  index,
  analyzing,
  readOnly = false,
  disableAudioPlayback = false,
  onAnalyze,
}: {
  attempt: PracticeAttempt;
  index: number;
  analyzing: boolean;
  readOnly?: boolean;
  disableAudioPlayback?: boolean;
  onAnalyze?: () => void;
}) {
  const a = attempt.analysis;
  return <View style={s.attempt}>
    <AppText variant="cardTitle">我的回答</AppText>
    <AppText variant="caption" color={colors.mutedForeground}>第 {index + 1} 次回答 · {new Date(attempt.createdAt).toLocaleString()}</AppText>
    {disableAudioPlayback ? (
      <AppText variant="caption" color={colors.mutedForeground}>通话进行中，结束通话后可回放历史录音。</AppText>
    ) : (
      <MediaAttachment id={attempt.mediaId} compact />
    )}
    <AppText color={colors.foreground}>{attempt.transcript || '转写暂不可用，原始录音已保留。'}</AppText>
    {a ? <>
      <AppText variant="cardTitle" style={{ marginTop: spacing[3] }}>本题点评</AppText>
      {a.dimensions ? <PracticeDimensions dimensions={a.dimensions} /> : <View style={{gap:spacing[3]}}>
        <AppText color={colors.mutedForeground}>以下为旧版文字点评，可更新为六项文字初评。</AppText>
        <AppText>{a.content}</AppText><AppText>{a.language}</AppText><AppText>{a.organization}</AppText>
        {!readOnly ? <Button variant="outline" size="sm" disabled={analyzing} onPress={onAnalyze}>{analyzing ? '正在分析回答' : '生成六项点评'}</Button> : null}
      </View>}
      {!readOnly && a.version !== 4 ? <Button style={{alignSelf:"flex-start"}} size="sm" variant="outline" disabled={analyzing} onPress={onAnalyze}>{analyzing ? "正在更新点评" : "更新为文字初评"}</Button> : null}
      <View style={s.improvement}>
        <AppText variant="cardTitle">表达提升</AppText>
        {a.polished ? <AppText color={colors.foreground}>{a.polished}</AppText> : null}
        {a.improvementNote ? <AppText color={colors.mutedForeground}>{a.improvementNote}</AppText> : null}
      </View>
    </> : !readOnly ? <Button size="sm" variant="outline" disabled={analyzing} onPress={onAnalyze}>
      {analyzing ? '正在分析回答' : '生成本次点评'}
    </Button> : null}
  </View>;
}
function Answers({ attempts, locked, analyzing, readOnly = false, disableAudioPlayback = false, onAnalyze }: {
  attempts: PracticeAttempt[]; locked: boolean; analyzing: string[]; readOnly?: boolean; disableAudioPlayback?: boolean; onAnalyze?: (id: string) => void;
}) {
  const [selected, setSelected] = useState<string>();
  const attempt = attempts.find(a=>a.id===selected) ?? attempts.at(-1);
  if (!attempt) return null;
  return <View style={{gap:spacing[3]}}>
    {attempts.length > 1 ? <View style={s.row}>{attempts.map((a,i)=><Button key={a.id} size="sm" variant={a.id===attempt.id?'secondary':'outline'} onPress={()=>setSelected(a.id)}>第 {i+1} 次</Button>)}</View> : null}
    {locked ? <View style={s.attempt}>
      {disableAudioPlayback ? (
        <AppText variant="caption" color={colors.mutedForeground}>通话进行中，结束通话后可回放历史录音。</AppText>
      ) : (
        <MediaAttachment id={attempt.mediaId} compact />
      )}
      <AppText>{attempt.transcript}</AppText>
    </View> :
      <Attempt attempt={attempt} index={attempts.indexOf(attempt)} analyzing={analyzing.includes(attempt.id)} readOnly={readOnly} disableAudioPlayback={disableAudioPlayback} onAnalyze={()=>onAnalyze?.(attempt.id)} />}
  </View>;
}

export function PracticeReportView({
  report,
  analyzing,
  readOnly = false,
  disableAudioPlayback = false,
  onAnalyze,
  onChoose,
  onRemove,
  onRetry,
}: {
  report: PracticeReport;
  analyzing: string[];
  readOnly?: boolean;
  disableAudioPlayback?: boolean;
  onAnalyze?: (id: string) => void;
  onChoose?: (id: string) => void;
  onRemove?: (id: string) => void;
  onRetry?: (id: string) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'pending'>('all'),
    [open, setOpen] = useState<string>();
  const exam = report.mode === 'exam',
    locked = exam && !report.endedAt;
  const questions = report.questions
    .filter((q) => !q.removed)
    .filter((q) =>
      filter === 'pending'
        ? !report.attempts.some((a) => a.questionId === q.id)
        : true,
    );
  return (
    <View style={{ gap: spacing[4] }}>
      <View style={s.row}>
        {(
          [
            ['all', report.endedAt ? '全部题目' : '全部记录'],
            ['pending', '待练题目'],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            size="sm"
            variant={filter === value ? 'secondary' : 'outline'}
            onPress={() => setFilter(value)}
          >
            {label}
          </Button>
        ))}
      </View>
      {!questions.length ? (
        <View style={s.empty}>
          <Check size={28} color={colors.mutedForeground} />
          <AppText variant="cardTitle">
            {filter === 'pending'
              ? '没有未完成题目'
              : report.endedAt ? '本轮没有练习记录' : '开始对练后，记录会出现在这里'}
          </AppText>
        </View>
      ) : (
        questions.map((q) => {
          const attempts = report.attempts.filter((a) => a.questionId === q.id);
          const hidden =
            locked && q.id !== report.currentId && !attempts.length;
          return (
            <View key={q.id} style={s.item}>
              <View style={s.row}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{expanded:open===q.id}}
                  disabled={hidden}
                  onPress={() => setOpen(open === q.id ? undefined : q.id)}
                  style={s.question}
                >
                  <View style={s.check}>
                    {attempts.length ? (
                      <Check size={14} color={colors.primary} />
                    ) : null}
                  </View>
                  <View style={{ flex: 1 }}>
                    <AppText variant="caption" color={colors.mutedForeground}>
                      {exam ? '模拟考试' : q.category}
                      {q.kind === 'discussion' ? ' · 答疑' : ''}
                    </AppText>
                    <AppText variant="button">
                      {hidden
                        ? '待作答'
                        : q.text}
                    </AppText>
                  </View>
                  <ChevronDown size={16} color={colors.mutedForeground} />
                </Pressable>
                {!readOnly && !exam && !report.endedAt ? (
                  <Button
                    size="sm"
                    variant="outline"
                    accessibilityLabel={`移除题目 ${q.text}`}
                    onPress={() => onRemove?.(q.id)}
                  >
                    <Trash2 size={16} color={colors.mutedForeground} />
                  </Button>
                ) : null}
              </View>
              {open === q.id && !hidden ? (
                <View style={{ gap: spacing[3] }}>
                  <Answers attempts={attempts} locked={locked} analyzing={analyzing} readOnly={readOnly} disableAudioPlayback={disableAudioPlayback} onAnalyze={onAnalyze} />
                  {!attempts.length ? (
                    <AppText variant="caption">
                      {q.kind === 'discussion'
                        ? q.explanation || '答疑已记录，等待老师解答。'
                        : '尚未回答'}
                    </AppText>
                  ) : null}
                  {!readOnly && !exam && q.kind === 'practice' ? (
                    <View style={s.row}>
                      {!report.endedAt ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onPress={() => onChoose?.(q.id)}
                        >
                          练习这道题
                        </Button>
                      ) : null}
                      <Button
                        variant="outline"
                        size="sm"
                        onPress={() => onRetry?.(q.id)}
                      >
                        {attempts.length ? '再答一次' : '录音作答'}
                      </Button>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })
      )}
    </View>
  );
}
const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing[2],
  },
  item: {
    gap: spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: spacing[4],
  },
  question: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    minHeight: 60,
  },
  check: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderColor: colors.border,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  improvement: { gap: spacing[3], marginTop: spacing[4], borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: spacing[4] },
  attempt: {
    gap: spacing[3],
    paddingVertical: spacing[3],
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  empty: { padding: spacing[8], alignItems: 'center', gap: spacing[3] },
});
