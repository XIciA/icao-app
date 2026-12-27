import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, Button } from '@/components/ui';
import { AudioLines, BookOpen, ChevronDown, ChevronRight, MessageCircle, RadioTower, type LucideIcon } from '@/components/ui/icons';
import { RecordIcon } from '@/components/visual/ServiceIcon';
import { FeedbackReviewContent, hasReview } from '@/features/question-bank/components/LearningAnalysisView';
import { reviewStyles } from '@/features/question-bank/components/StudyReviewRow';
import {
  loadLearningRecordReview, loadMockReport, subscribeLearningRecords,
} from '@/features/question-bank/platform/learning-record-storage.native';
import type { LearningRecord, QuestionBankStudyItem } from '@/features/question-bank/types';
import { colors } from '@/theme';
import { mockReportProgress, type ChangedQuote, type MockReportQueue } from './ai-report-queue';
import { runMockReport } from './report-runtime';
import { MOCK_EXAM_MODULE_LABELS, MOCK_EXAM_MODULE_ORDER } from './rules.native';

type Props = { record: LearningRecord; onOpen: (id: string) => void };
type ReportModuleId = Exclude<(typeof MOCK_EXAM_MODULE_ORDER)[number], 'listening'>;

const moduleVisuals: Record<ReportModuleId, { icon: LucideIcon; color: string }> = {
  sentences900: { icon: BookOpen, color: '#0E7C8C' },
  radiotelephony: { icon: RadioTower, color: '#5856D6' },
  storytelling: { icon: AudioLines, color: '#9F6308' },
  opi: { icon: MessageCircle, color: '#1D7A36' },
};

function questionLabel(item: QuestionBankStudyItem) {
  const topic = item.topic.name?.trim();
  const title = item.card.taskTitle?.trim();
  if (!topic) return title || '';
  if (!title || title.includes(topic)) return title || topic;
  return `${topic} · ${title}`;
}

function toggleKey(previous: ReadonlySet<string>, key: string) {
  const next = new Set(previous);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

export function MockReport({ record, onOpen }: Props) {
  const [queue, setQueue] = useState<MockReportQueue>();
  const [answers, setAnswers] = useState(record.studyFeedback);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [deferred, setDeferred] = useState(false);
  const [collapsedModules, setCollapsedModules] = useState<ReadonlySet<string>>(new Set());
  const [collapsedItems, setCollapsedItems] = useState<ReadonlySet<string>>(new Set());
  const [expandedSkippedModules, setExpandedSkippedModules] = useState<ReadonlySet<string>>(new Set());
  const [readFailed, setReadFailed] = useState(false);
  const mounted = useRef(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    try {
      const next = await loadMockReport(record.id);
      if (!mounted.current || request !== generation.current) return;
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
  const modules = MOCK_EXAM_MODULE_ORDER.flatMap((module) => {
    if (module === 'listening') return [];
    const rows = items.flatMap((item, index) => item.dataset.id === module &&
      (hasReview(answers?.[item.id]) || jobs.has(item.id) || skippedItems.has(item.id))
        ? [{ item, number: index + 1 }] : []);
    return rows.length ? [{ module, rows }] : [];
  });
  if (!modules.length && !message && !readFailed && !busy) return null;

  const scoreableCount = queue?.jobs.length ?? 0;
  const waitingCount = progress ? Math.max(0, scoreableCount - progress.completed - progress.retryable) : 0;
  const overallRatio = progress && scoreableCount > 0 ? Math.min(1, progress.completed / scoreableCount) : 0;
  const overallDone = Boolean(progress && !pending && !progress.retryable);
  const overallStatusText = !progress ? ''
    : pending ? (busy ? '正在评分…' : '评分已暂停')
      : progress.retryable ? '部分题目未完成评分'
        : '评分完成';
  const fallbackCompleted = modules.reduce((sum, { rows }) => sum + rows.filter(({ item }) => hasReview(answers?.[item.id])).length, 0);
  const fallbackTotal = modules.reduce((sum, { module }) => sum + items.filter(item => item.dataset.id === module).length, 0);

  return <View style={styles.root}>
    <AppText style={reviewStyles.heading}>AI 评分报告</AppText>
    <View style={reviewStyles.card}>
      {readFailed ? <View style={styles.statusBlock}>
        <AppText variant="caption" color={colors.destructive}>评分记录暂时无法读取。</AppText>
        <Button variant="outline" size="sm" onPress={() => void refresh()}>重新读取</Button>
      </View> : progress && queue ? <View style={styles.summary}>
        <View style={styles.summaryHeader}>
          <AppText style={styles.eyebrow}>评分进度</AppText>
          <AppText style={[reviewStyles.pill, overallDone ? reviewStyles.green : (progress.retryable || (pending && !busy)) ? styles.amberPill : undefined]}>
            {overallStatusText}
          </AppText>
        </View>
        <AppText style={styles.summaryTitle}>
          可评题目 · 已评 {progress.completed} / {scoreableCount} 题 · 已用 {progress.charged} 点
        </AppText>
        <View
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: scoreableCount, now: progress.completed }}
          style={styles.track}
        >
          <View style={[styles.fill, overallDone && styles.fillDone, { width: `${Math.round(overallRatio * 100)}%` }]} />
        </View>
        <View style={styles.chips}>
          <View style={styles.chip}><AppText style={styles.chipText}>已评分 {progress.completed} 题</AppText></View>
          {waitingCount > 0 ? <View style={styles.chip}><AppText style={styles.chipText}>待评分 {waitingCount} 题</AppText></View> : null}
          {progress.retryable > 0 ? <View style={[styles.chip, styles.chipAmber]}><AppText style={[styles.chipText, styles.chipTextAmber]}>可重试 {progress.retryable} 题</AppText></View> : null}
          {progress.skipped > 0 ? <View style={styles.chip}><AppText style={styles.chipText}>跳过 {progress.skipped} 题</AppText></View> : null}
        </View>
      </View> : busy ? <AppText variant="caption">正在读取评分进度…</AppText> : modules.length ? <View style={styles.summary}>
        <View style={styles.summaryHeader}>
          <AppText style={styles.eyebrow}>评分进度</AppText>
          <AppText style={[reviewStyles.pill, reviewStyles.green]}>评分完成</AppText>
        </View>
        <AppText style={styles.summaryTitle}>已评 {fallbackCompleted} / 共 {fallbackTotal} 题</AppText>
        <View style={styles.track}>
          <View style={[styles.fill, styles.fillDone, { width: `${fallbackTotal > 0 ? Math.round((fallbackCompleted / fallbackTotal) * 100) : 100}%` }]} />
        </View>
      </View> : null}
      {message ? <View style={styles.noticeBox}>
        <AppText variant="caption" color={colors.mutedForeground}>{message}</AppText>
      </View> : null}
      {queue?.proposed && !busy && (deferred
        ? <Button size="sm" variant="outline" onPress={() => setDeferred(false)}>查看新报价</Button>
        : <View style={styles.quoteBox}>
          <AppText style={[reviewStyles.title, reviewStyles.strong]}>报价已更新 · 最多 {queue.proposed.points} 点</AppText>
          {queue.proposed.modules.map((row) => <AppText key={row.moduleId} style={reviewStyles.subtitle}>
            {MOCK_EXAM_MODULE_LABELS[row.moduleId]} · {row.count} 题 × {row.unitPoints} 点
          </AppText>)}
          <View style={styles.quoteActions}>
            <Button size="sm" onPress={() => void run(undefined, queue.proposed)}>确认新报价并评分</Button>
            <Button size="sm" variant="ghost" onPress={() => setDeferred(true)}>暂不评分</Button>
          </View>
        </View>)}
      {pending && !busy && !queue?.proposed && <Button size="sm" variant="outline" onPress={() => void run()}>继续评分</Button>}
    </View>

    {modules.map(({ module, rows }) => {
      const visual = moduleVisuals[module];
      const answeredRows = rows.filter(({ item }) => {
        const skipped = skippedItems.get(item.id);
        return !(skipped && !hasReview(answers?.[item.id]) && !jobs.has(item.id));
      });
      const skippedRows = rows.filter(({ item }) => {
        const skipped = skippedItems.get(item.id);
        return Boolean(skipped && !hasReview(answers?.[item.id]) && !jobs.has(item.id));
      });
      const completed = answeredRows.filter(({ item }) => {
        const job = jobs.get(item.id);
        return job ? job.status === 'completed' : hasReview(answers?.[item.id]);
      }).length;
      const modulePending = answeredRows.filter(({ item }) => {
        const status = jobs.get(item.id)?.status;
        return status === 'queued' || status === 'pending';
      }).length;
      const moduleRetryable = answeredRows.filter(({ item }) => {
        const status = jobs.get(item.id)?.status;
        return status === 'released' || status === 'missing';
      }).length;
      const total = items.filter(item => item.dataset.id === module).length;
      const moduleOpen = !collapsedModules.has(module);
      const skippedOpen = expandedSkippedModules.has(module);
      const moduleRatio = answeredRows.length > 0 ? Math.min(1, completed / answeredRows.length) : 0;
      const moduleDone = answeredRows.length > 0 && completed === answeredRows.length && moduleRetryable === 0;
      const ModuleChevron = moduleOpen ? ChevronDown : ChevronRight;
      const SkippedChevron = skippedOpen ? ChevronDown : ChevronRight;

      return <View key={module} style={styles.moduleCard}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: moduleOpen }}
          onPress={() => setCollapsedModules(previous => toggleKey(previous, module))}
          style={({ pressed }) => [styles.moduleHeader, pressed && reviewStyles.pressed]}
        >
          <View style={styles.moduleHeaderRow}>
            <RecordIcon icon={visual.icon} color={visual.color} />
            <View style={styles.moduleCopy}>
              <AppText style={styles.moduleTitle}>{MOCK_EXAM_MODULE_LABELS[module]}</AppText>
              <AppText style={styles.moduleMeta}>
                已评 {completed} / 共 {total} 题
                {modulePending > 0 ? ` · 待评 ${modulePending} 题` : ''}
                {moduleRetryable > 0 ? ` · 可重试 ${moduleRetryable} 题` : ''}
              </AppText>
            </View>
            <View style={styles.moduleTail}>
              <AppText style={styles.moduleToggleText}>{moduleOpen ? '收起' : '展开'}</AppText>
              <ModuleChevron color="#8E8E93" size={16} />
            </View>
          </View>
          <View style={styles.moduleTrack}>
            <View style={[styles.moduleFill, moduleDone && styles.fillDone, { width: `${Math.round(moduleRatio * 100)}%` }]} />
          </View>
        </Pressable>

        {moduleOpen && <View style={styles.moduleBody}>
          {answeredRows.map(({ item, number }) => {
            const answer = answers?.[item.id];
            const job = jobs.get(item.id);
            const retryable = job?.status === 'released' || job?.status === 'missing';
            const reviewed = Boolean(answer && hasReview(answer));
            const isOpen = !collapsedItems.has(item.id);
            const Indicator = isOpen ? ChevronDown : ChevronRight;
            const statusPill = reviewed
              ? { label: '已评分', style: reviewStyles.green }
              : retryable
                ? { label: '未完成', style: styles.amberPill }
                : job?.status === 'completed'
                  ? { label: '已评分', style: styles.neutralPill }
                  : job?.status === 'pending' && busy
                    ? { label: '评分中', style: undefined }
                    : { label: '待评分', style: styles.neutralPill };
            const titleText = questionLabel(item);

            return <View key={item.id} style={styles.item}>
              <View style={styles.itemRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`第 ${number} 题点评`}
                  accessibilityState={{ expanded: isOpen }}
                  style={styles.itemToggle}
                  onPress={() => setCollapsedItems(previous => toggleKey(previous, item.id))}
                >
                  <Indicator color="#8E8E93" size={16} />
                  <AppText style={styles.itemNumber}>第 {number} 题</AppText>
                  <AppText style={[styles.statusBadge, statusPill.style]}>{statusPill.label}</AppText>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`查看第 ${number} 题原题与作答`}
                  onPress={() => onOpen(item.id)}
                  style={styles.openLink}
                >
                  <AppText style={styles.openLinkText}>查看原题与作答</AppText>
                  <ChevronRight color={colors.primary} size={14} strokeWidth={2.2} />
                </Pressable>
              </View>
              {isOpen && <View style={styles.itemContent}>
                {titleText ? <AppText style={styles.questionTitle} numberOfLines={2}>{titleText}</AppText> : null}
                {answer && reviewed ? <>
                  {answer.transcript?.trim() ? <View style={styles.answerBlock}>
                    <AppText style={styles.blockLabel}>我的回答</AppText>
                    <AppText style={styles.answerText}>{answer.transcript}</AppText>
                  </View> : null}
                  <View style={styles.feedback}><FeedbackReviewContent result={answer} answer={answer.transcript} /></View>
                </> : <AppText variant="caption" color={colors.mutedForeground}>
                  {retryable ? '本题未完成评分' : job?.status === 'completed' ? '已评分，点评暂时不可用。'
                    : job?.status === 'pending' && busy ? '正在评分…' : '待评分'}
                </AppText>}
                {!reviewed && job?.status === 'completed' && <Button variant="outline" size="sm"
                  onPress={() => void refresh()}>重新读取点评</Button>}
                {retryable && job && <Button variant="outline" size="sm" disabled={busy}
                  onPress={() => void run(job.operationId)}>重试本题 · 最多 {job.unitPoints} 点</Button>}
              </View>}
            </View>;
          })}

          {skippedRows.length > 0 && <View style={styles.skippedSection}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${MOCK_EXAM_MODULE_LABELS[module]}已跳过 ${skippedRows.length} 题`}
              accessibilityState={{ expanded: skippedOpen }}
              onPress={() => setExpandedSkippedModules(previous => toggleKey(previous, module))}
              style={({ pressed }) => [styles.skippedToggle, pressed && reviewStyles.pressed]}
            >
              <View style={styles.skippedToggleLeft}>
                <SkippedChevron color="#8E8E93" size={16} />
                <AppText style={styles.skippedHeading}>已跳过 {skippedRows.length} 题</AppText>
              </View>
              <AppText style={styles.skippedAction}>{skippedOpen ? '收起' : '展开查看'}</AppText>
            </Pressable>
            {skippedOpen && <View style={styles.skippedList}>
              {skippedRows.map(({ item, number }, index) => {
                const skipped = skippedItems.get(item.id);
                const label = questionLabel(item);
                return <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={`查看第 ${number} 题原题与作答`}
                  onPress={() => onOpen(item.id)}
                  style={({ pressed }) => [styles.skippedRow, index > 0 && styles.skippedRowBorder, pressed && reviewStyles.pressed]}
                >
                  <View style={styles.skippedRowCopy}>
                    <AppText style={styles.skippedItemTitle} numberOfLines={2}>
                      第 {number} 题{label ? ` · ${label}` : ''}
                    </AppText>
                    <AppText style={styles.skippedReason}>
                      {skipped?.reason === 'unanswered' ? '未作答，已跳过' : '材料不可用，已跳过'}
                    </AppText>
                  </View>
                  <View style={styles.skippedOpen}>
                    <AppText style={styles.openLinkText}>查看原题</AppText>
                    <ChevronRight color={colors.primary} size={14} strokeWidth={2.2} />
                  </View>
                </Pressable>;
              })}
            </View>}
          </View>}
        </View>}
      </View>;
    })}
  </View>;
}

const styles = StyleSheet.create({
  root: { gap: 10, paddingTop: 4 },
  statusBlock: { gap: 10 },
  summary: { gap: 10 },
  summaryHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  eyebrow: { fontSize: 13, lineHeight: 18, fontWeight: '600', letterSpacing: -0.1, color: '#6E6E73' },
  summaryTitle: { fontSize: 15.5, lineHeight: 21, fontWeight: '600', letterSpacing: -0.2, fontVariant: ['tabular-nums'], color: colors.foreground },
  track: { height: 6, borderRadius: 999, backgroundColor: '#EFEFF4', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 999, backgroundColor: colors.primary },
  fillDone: { backgroundColor: '#248A3D' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { backgroundColor: '#F5F5F7', borderRadius: 8, paddingHorizontal: 9, paddingVertical: 5 },
  chipAmber: { backgroundColor: 'rgba(201, 96, 0, 0.10)' },
  chipText: { fontSize: 12.5, lineHeight: 17, fontWeight: '500', fontVariant: ['tabular-nums'], color: '#6E6E73' },
  chipTextAmber: { color: '#9F6308' },
  amberPill: { backgroundColor: 'rgba(201, 96, 0, 0.11)', color: '#9F6308' },
  neutralPill: { backgroundColor: '#EFEFF4', color: '#6E6E73' },
  noticeBox: { backgroundColor: '#F5F5F7', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  quoteBox: { backgroundColor: '#F5F5F7', borderRadius: 14, padding: 14, gap: 8 },
  quoteActions: { gap: 8, paddingTop: 4 },
  moduleCard: {
    borderRadius: 20,
    backgroundColor: colors.card,
    overflow: 'hidden',
    boxShadow: '0px 1px 2px rgba(15,23,42,0.03), 0px 6px 20px rgba(15,23,42,0.022)',
  },
  moduleHeader: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12, gap: 10 },
  moduleHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  moduleCopy: { flex: 1, minWidth: 0, gap: 2 },
  moduleTitle: { fontSize: 16, lineHeight: 21, fontWeight: '600', letterSpacing: -0.2, color: colors.foreground },
  moduleMeta: { fontSize: 12.5, lineHeight: 17, color: '#6E6E73', fontVariant: ['tabular-nums'] },
  moduleTail: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  moduleToggleText: { fontSize: 13, lineHeight: 18, color: '#8E8E93' },
  moduleTrack: { height: 4, borderRadius: 999, backgroundColor: '#EFEFF4', overflow: 'hidden' },
  moduleFill: { height: '100%', borderRadius: 999, backgroundColor: colors.primary },
  moduleBody: { paddingHorizontal: 16, paddingBottom: 6 },
  item: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingBottom: 12 },
  itemRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  itemToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, flexShrink: 1 },
  itemNumber: { fontSize: 15, lineHeight: 20, fontWeight: '600', fontVariant: ['tabular-nums'], color: colors.foreground },
  statusBadge: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '600',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 999,
    overflow: 'hidden',
    color: '#0066D6',
    backgroundColor: 'rgba(0,122,255,0.10)',
  },
  openLink: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0 },
  openLinkText: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.primary },
  itemContent: { gap: 10, paddingTop: 2 },
  questionTitle: { fontSize: 12.5, lineHeight: 17, color: '#8E8E93' },
  answerBlock: { gap: 4 },
  blockLabel: { fontSize: 12.5, lineHeight: 17, fontWeight: '600', color: '#6E6E73' },
  answerText: { fontSize: 15, lineHeight: 22, color: colors.foreground },
  feedback: { backgroundColor: '#F5F5F7', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  skippedSection: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingBottom: 10 },
  skippedToggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  skippedToggleLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  skippedHeading: { fontSize: 14, lineHeight: 19, fontWeight: '500', fontVariant: ['tabular-nums'], color: '#6E6E73' },
  skippedAction: { fontSize: 12.5, lineHeight: 17, color: '#8E8E93' },
  skippedList: { backgroundColor: '#F5F5F7', borderRadius: 14, overflow: 'hidden' },
  skippedRow: { minHeight: 52, paddingHorizontal: 13, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  skippedRowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  skippedRowCopy: { flex: 1, minWidth: 0, gap: 2 },
  skippedItemTitle: { fontSize: 13.5, lineHeight: 18.5, fontWeight: '500', fontVariant: ['tabular-nums'], color: colors.foreground },
  skippedReason: { fontSize: 12, lineHeight: 16, color: '#8E8E93' },
  skippedOpen: { flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0 },
});
