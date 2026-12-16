import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, Button } from '@/components/ui';
import { FeedbackReviewContent, hasReview } from '@/features/question-bank/components/LearningAnalysisView';
import { reviewStyles } from '@/features/question-bank/components/StudyReviewRow';
import {
  loadLearningRecordReview, loadMockReport, subscribeLearningRecords,
} from '@/features/question-bank/platform/learning-record-storage.native';
import type { LearningRecord } from '@/features/question-bank/types';
import { colors } from '@/theme';
import { mockReportProgress, type ChangedQuote, type MockReportQueue } from './ai-report-queue';
import { runMockReport } from './report-runtime';
import { MOCK_EXAM_MODULE_LABELS, MOCK_EXAM_MODULE_ORDER } from './rules.native';

type Props = { record: LearningRecord; onOpen: (id: string) => void };

export function MockReport({ record, onOpen }: Props) {
  const [queue, setQueue] = useState<MockReportQueue>();
  const [answers, setAnswers] = useState(record.studyFeedback);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [deferred, setDeferred] = useState(false);
  const [expanded, setExpanded] = useState<string>();
  const mounted = useRef(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    try {
      const next = await loadMockReport(record.id);
      const saved = await loadLearningRecordReview(record);
      if (!mounted.current || request !== generation.current) return;
      setQueue(next);
      setAnswers(saved.studyFeedback);
    } catch {
      if (mounted.current && request === generation.current) {
        setQueue(undefined);
        setAnswers(undefined);
        setMessage('评分记录暂时无法读取。');
      }
    }
  }, [record]);
  const run = useCallback(async (retry?: string, confirmed?: ChangedQuote) => {
    setBusy(true);
    setMessage('');
    const result = await runMockReport(record, retry, confirmed);
    if (!mounted.current) return;
    setBusy(false);
    setMessage(result);
    void refresh();
  }, [record, refresh]);
  useEffect(() => {
    mounted.current = true;
    const unsubscribe = subscribeLearningRecords(() => { void refresh(); });
    void refresh();
    if (record.hasMockReport) void run();
    return () => { mounted.current = false; unsubscribe(); };
  }, [record, refresh, run]);

  const progress = queue && mockReportProgress(queue);
  const items = record.studyReview?.items ?? [];
  const pending = queue?.jobs.some((job) => job.status === 'pending' || job.status === 'queued');
  const modules = MOCK_EXAM_MODULE_ORDER.filter((module) => module !== 'listening' && items.some((item) =>
    item.dataset.id === module && (hasReview(answers?.[item.id]) || queue?.jobs.some((job) => job.itemId === item.id)
      || queue?.skipped.some((row) => row.itemId === item.id))));
  if (!modules.length && !message) return null;
  return <View style={reviewStyles.group}>
    <AppText style={reviewStyles.heading}>AI 评分报告</AppText>
    <View style={reviewStyles.card}>
      {progress && queue && <AppText style={reviewStyles.title}>
        已评 {progress.completed} / {queue.jobs.length} 题 · 已用 {progress.charged} 点
        {progress.skipped ? ' · 跳过 ' + progress.skipped + ' 题' : ''}
      </AppText>}
      {message ? <AppText variant="caption" color={colors.mutedForeground}>{message}</AppText> : null}
      {queue?.proposed && !busy && (deferred
        ? <Button size="sm" variant="outline" onPress={() => setDeferred(false)}>查看新报价</Button>
        : <>
          <AppText style={reviewStyles.title}>报价已更新 · 最多 {queue.proposed.points} 点</AppText>
          {queue.proposed.modules.map((row) => <AppText key={row.moduleId} style={reviewStyles.subtitle}>
            {MOCK_EXAM_MODULE_LABELS[row.moduleId]} · {row.count} 题 × {row.unitPoints} 点
          </AppText>)}
          <Button size="sm" onPress={() => void run(undefined, queue.proposed)}>确认新报价并评分</Button>
          <Button size="sm" variant="ghost" onPress={() => setDeferred(true)}>暂不评分</Button>
        </>)}
      {pending && !busy && !queue?.proposed && <Button size="sm" variant="outline" onPress={() => void run()}>继续评分</Button>}
      {modules.map((module) => {
        const rows = items.filter((item) => item.dataset.id === module &&
          (hasReview(answers?.[item.id]) || queue?.jobs.some((job) => job.itemId === item.id)
            || queue?.skipped.some((row) => row.itemId === item.id)));
        return <View key={module} style={styles.module}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: expanded === module }}
            onPress={() => setExpanded(expanded === module ? undefined : module)} style={styles.row}>
            <AppText style={[reviewStyles.title, reviewStyles.strong]}>{MOCK_EXAM_MODULE_LABELS[module]}</AppText>
            <AppText style={reviewStyles.count}>{rows.filter((row) => hasReview(answers?.[row.id])).length} / {rows.length} 题　{expanded === module ? '收起' : '展开'}</AppText>
          </Pressable>
          {expanded === module && rows.map((item) => {
            const answer = answers?.[item.id];
            const job = queue?.jobs.find((row) => row.itemId === item.id);
            const skipped = queue?.skipped.find((row) => row.itemId === item.id);
            const retryable = job?.status === 'released' || job?.status === 'missing';
            return <View key={item.id} style={styles.item}>
              <Pressable accessibilityRole="button" onPress={() => onOpen(item.id)} style={styles.row}>
                <AppText style={reviewStyles.title}>第 {items.indexOf(item) + 1} 题</AppText>
                <AppText variant="caption" color={colors.primary}>查看原题与作答</AppText>
              </Pressable>
              {answer && hasReview(answer) ? <>
                <AppText>{answer.transcript}</AppText>
                <FeedbackReviewContent result={answer} answer={answer.transcript} />
              </> : <AppText variant="caption" color={colors.mutedForeground}>
                {skipped ? (skipped.reason === 'unanswered' ? '未作答，已跳过' : '材料不可用，已跳过')
                  : retryable ? '本题未完成评分' : job?.status === 'pending' ? '正在评分…' : '待评分'}
              </AppText>}
              {retryable && job && <Button variant="outline" size="sm" disabled={busy}
                onPress={() => void run(job.operationId)}>重试本题 · 最多 {job.unitPoints} 点</Button>}
            </View>;
          })}
        </View>;
      })}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  module: { gap: 8 },
  row: { minHeight: 44, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  item: { paddingBottom: 12, gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
});
