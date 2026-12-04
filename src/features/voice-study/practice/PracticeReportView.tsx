import { useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import type {
  PracticeReport,
  PracticeAttempt,
} from '@icao/contracts/voice-practice';
import { AppText, Button } from '@/components/ui';
import { ChevronDown, Check, Trash2 } from '@/components/ui/icons';
import { MediaAttachment } from '@/features/learning-collaboration/MediaAttachment';
import { colors, spacing } from '@/theme';
function Attempt({
  attempt,
  index,
  analyzing,
  onAnalyze,
}: {
  attempt: PracticeAttempt;
  index: number;
  analyzing: boolean;
  onAnalyze: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const a = attempt.analysis;
  return (
    <View style={s.attempt}>
      <AppText variant="caption" color={colors.mutedForeground}>
        第 {index + 1} 次回答 · {new Date(attempt.createdAt).toLocaleString()}
      </AppText>
      <MediaAttachment id={attempt.mediaId} compact />
      <AppText>
        {attempt.transcript || '转写暂不可用，原始录音已保留。'}
      </AppText>
      <Button
        size="sm"
        variant="outline"
        disabled={analyzing || !attempt.transcript.trim()}
        onPress={() => (a ? setExpanded((v) => !v) : onAnalyze())}
      >
        {a
          ? expanded
            ? '收起建议'
            : '查看本次建议'
          : analyzing
            ? '正在生成建议'
            : '生成本次建议'}
      </Button>
      {a && expanded ? (
        <View style={{ gap: spacing[3] }}>
          {[
            ['内容', a.content],
            ['语言', a.language],
            ['组织', a.organization],
            ['纠错后', a.corrected],
            ['表达提升', a.polished],
          ].map(([label, value]) => (
            <View key={label} style={{ gap: spacing[1] }}>
              <AppText variant="button">{label}</AppText>
              <AppText>{value}</AppText>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
export function PracticeReportView({
  report,
  analyzing,
  onAnalyze,
  onChoose,
  onRemove,
  onRetry,
}: {
  report: PracticeReport;
  analyzing: string[];
  onAnalyze: (id: string) => void;
  onChoose: (id: string) => void;
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'pending' | 'review'>('all'),
    [open, setOpen] = useState<string>();
  const exam = report.mode === 'exam',
    locked = exam && !report.endedAt;
  const questions = report.questions
    .filter((q) => !q.removed)
    .filter((q) =>
      filter === 'pending'
        ? !report.attempts.some((a) => a.questionId === q.id)
        : filter === 'review'
          ? report.attempts.some(
              (a) => a.questionId === q.id && a.analysis?.consolidate,
            )
          : true,
    );
  return (
    <View style={{ gap: spacing[4] }}>
      <View style={s.row}>
        {(
          [
            ['all', '全部回答'],
            ['pending', '未完成'],
            ['review', '建议巩固'],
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
              : filter === 'review'
                ? '暂无巩固建议'
                : '从添加练习开始'}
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
                    <AppText>
                      {hidden
                        ? `第 ${report.questions.indexOf(q) + 1} 题 · 待作答`
                        : q.text}
                    </AppText>
                  </View>
                  <ChevronDown size={16} color={colors.mutedForeground} />
                </Pressable>
                {!exam && !report.endedAt ? (
                  <Button
                    size="sm"
                    variant="outline"
                    accessibilityLabel={`移除题目 ${q.text}`}
                    onPress={() => onRemove(q.id)}
                  >
                    <Trash2 size={16} color={colors.mutedForeground} />
                  </Button>
                ) : null}
              </View>
              {open === q.id && !hidden ? (
                <View style={{ gap: spacing[3] }}>
                  {attempts.map((a, i) =>
                    locked ? (
                      <View key={a.id} style={s.attempt}>
                        <MediaAttachment id={a.mediaId} compact />
                        <AppText>{a.transcript}</AppText>
                      </View>
                    ) : (
                      <Attempt
                        key={a.id}
                        attempt={a}
                        index={i}
                        analyzing={analyzing.includes(a.id)}
                        onAnalyze={() => onAnalyze(a.id)}
                      />
                    ),
                  )}
                  {!attempts.length ? (
                    <AppText variant="caption">
                      {q.kind === 'discussion'
                        ? q.explanation || '答疑已记录，等待老师解答。'
                        : '尚未回答'}
                    </AppText>
                  ) : null}
                  {!exam && q.kind === 'practice' ? (
                    <View style={s.row}>
                      {!report.endedAt ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onPress={() => onChoose(q.id)}
                        >
                          练习这道题
                        </Button>
                      ) : null}
                      <Button
                        variant="outline"
                        size="sm"
                        onPress={() => onRetry(q.id)}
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
  attempt: {
    gap: spacing[3],
    paddingVertical: spacing[3],
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  empty: { padding: spacing[8], alignItems: 'center', gap: spacing[3] },
});
