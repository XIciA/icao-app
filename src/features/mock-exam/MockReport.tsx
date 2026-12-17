import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, Button } from '@/components/ui';
import { ChevronDown, ChevronRight } from '@/components/ui/icons';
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
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [readFailed, setReadFailed] = useState(false);
  const mounted = useRef(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    try {
      const next = await loadMockReport(record.id);
      const saved = await loadLearningRecordReview(record);
      if (!mounted.current || request !== generation.current) return;
      setReadFailed(false);
      setQueue(next);
      setAnswers(saved.studyFeedback);
    } catch {
      if (mounted.current && request === generation.current) {
        setQueue(undefined);
        setAnswers(undefined);
        setReadFailed(true);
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
  const jobs = new Map(queue?.jobs.map(job => [job.itemId, job]));
  const skippedItems = new Map(queue?.skipped.map(row => [row.itemId, row]));
  const modules = MOCK_EXAM_MODULE_ORDER.flatMap(module => {
    if (module === 'listening') return [];
    const rows = items.flatMap((item, index) => item.dataset.id === module &&
      (hasReview(answers?.[item.id]) || jobs.has(item.id) || skippedItems.has(item.id))
        ? [{ item, number: index + 1 }] : []);
    return rows.length ? [{ module, rows }] : [];
  });
  if (!modules.length && !message && !readFailed && !busy) return null;
  return <View style={reviewStyles.group}>
    <AppText style={reviewStyles.heading}>AI 评分报告</AppText>
    <View style={reviewStyles.card}>
      {readFailed ? <>
        <AppText variant="caption" color={colors.destructive}>评分记录暂时无法读取。</AppText>
        <Button variant="outline" size="sm" onPress={() => void refresh()}>重新读取</Button>
      </> : progress && queue ? <View style={styles.summary}>
        <AppText style={[reviewStyles.title, reviewStyles.strong]}>
          可评题目 · 已评 {progress.completed} / {queue.jobs.length} 题 · 已用 {progress.charged} 点
        </AppText>
        <AppText style={reviewStyles.subtitle}>
          {pending ? (busy ? '正在评分…' : '评分已暂停') : progress.retryable ? '部分题目未完成评分' : '评分完成'}
          {progress.retryable ? ' · 可重试 ' + progress.retryable + ' 题' : ''}
          {progress.skipped ? ' · 跳过 ' + progress.skipped + ' 题' : ''}
        </AppText>
      </View> : busy ? <AppText variant="caption">正在读取评分进度…</AppText> : null}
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
      {modules.map(({ module, rows }) => {
        const completed = rows.filter(({ item }) => {
          const job = jobs.get(item.id);
          return job ? job.status === 'completed' : hasReview(answers?.[item.id]);
        }).length;
        const total = items.filter(item => item.dataset.id === module).length;
        return <View key={module} style={styles.module}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: expanded === module }}
            onPress={() => setExpanded(expanded === module ? undefined : module)} style={styles.row}>
            <AppText style={[reviewStyles.title, reviewStyles.strong]}>{MOCK_EXAM_MODULE_LABELS[module]}</AppText>
            <AppText style={reviewStyles.count}>已评 {completed} / 共 {total} 题　{expanded === module ? '收起' : '展开'}</AppText>
          </Pressable>
          {expanded === module && rows.map(({ item, number }) => {
            const answer = answers?.[item.id];
            const job = jobs.get(item.id);
            const skipped = skippedItems.get(item.id);
            const retryable = job?.status === 'released' || job?.status === 'missing';
            const reviewed = answer && hasReview(answer);
            const isOpen = !collapsed.has(item.id);
            const Indicator = isOpen ? ChevronDown : ChevronRight;
            return <View key={item.id} style={styles.item}>
              <View style={styles.row}>
                {reviewed ? <Pressable accessibilityRole="button" accessibilityLabel={`第 ${number} 题点评`}
                  accessibilityState={{ expanded: isOpen }} style={styles.toggle}
                  onPress={() => setCollapsed(previous => {
                    const next = new Set(previous);
                    if (next.has(item.id)) next.delete(item.id);
                    else next.add(item.id);
                    return next;
                  })}>
                  <AppText style={reviewStyles.title}>第 {number} 题</AppText>
                  <Indicator color={colors.mutedForeground} size={16} />
                </Pressable> : <AppText style={reviewStyles.title}>第 {number} 题</AppText>}
                <Pressable accessibilityRole="button" accessibilityLabel={`查看第 ${number} 题原题与作答`}
                  onPress={() => onOpen(item.id)} style={styles.toggle}>
                  <AppText variant="caption" color={colors.primary}>查看原题与作答</AppText>
                </Pressable>
              </View>
              {answer && reviewed ? isOpen && <>
                {answer.transcript?.trim() ? <View style={styles.summary}>
                  <AppText style={reviewStyles.subtitle}>我的回答</AppText>
                  <AppText>{answer.transcript}</AppText>
                </View> : null}
                <View style={styles.feedback}><FeedbackReviewContent result={answer} answer={answer.transcript} /></View>
              </> : <AppText variant="caption" color={colors.mutedForeground}>
                {skipped ? (skipped.reason === 'unanswered' ? '未作答，已跳过' : '材料不可用，已跳过')
                  : retryable ? '本题未完成评分' : job?.status === 'completed' ? '已评分，点评暂时不可用。'
                    : job?.status === 'pending' && busy ? '正在评分…' : '待评分'}
              </AppText>}
              {!reviewed && job?.status === 'completed' && <Button variant="outline" size="sm"
                onPress={() => void refresh()}>重新读取点评</Button>}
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
  summary: { gap: 4 },
  feedback: { backgroundColor: '#F2F2F7', borderRadius: 14, padding: 14 },
  toggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5 },
  module: { gap: 8 },
  row: { minHeight: 44, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  item: { paddingBottom: 12, gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
});
