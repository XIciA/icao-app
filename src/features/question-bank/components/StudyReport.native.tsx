import { listeningAnswerResults } from '../lib/listening-answer-results';
import { sqliteLearningStore } from '../platform/learning-store.native';
import { TopBar } from '@/components/navigation/TopBar';
import { LocalBackLoadingScreen } from '@/components/states/LocalBackLoadingScreen.native';
import { answerCardMarkers } from '../annotations/answer-card-markers.native';
import { readAnnotationStore } from '../annotations/annotation-store.native';
import { AnswerCardSheet } from './AnswerCardSheet.native';
import { useLocalBack } from '@/components/navigation/useLocalBack';
import { SessionRecapList, type SessionRecapViewState, type SessionRecapKind } from './SessionRecapList.native';
import { objectiveReview, selectReview } from '../lib/session-recap';
import { Bookmark, ChevronRight, Grid3X3, History, Languages, ListChecks } from '@/components/ui/icons';
import { StudyReviewRow, reviewStyles, reviewCanvas } from './StudyReviewRow';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { AppText, Button, Screen } from '@/components/ui';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';
import { colors } from '@/theme';
import { NativeScreenBoundary } from '@/components/states/NativeScreenBoundary.native';
import { loadLearningRecordReview } from '../platform/learning-record-storage.native';
import { getStudyReview, toStudyReviewPackage } from '../lib/study-review.native';
import type { LearningRecord, QuestionBankStudyPackage, StudyInteraction, QuestionBankStudyItem } from '../types';
const MockReport = lazy(() => import('@/features/mock-exam/MockReport').then(module => ({ default: module.MockReport })));
const HistoryScreen = lazy(() => import('./QuestionBankStudyScreen.native').then(module => ({ default: module.QuestionBankStudyScreen })));
export function StudyReport({ answerScope, localReturn, record, onReturn, interaction, onContinue, onEnd, onExitWithoutSave, busy, error: externalError }: { answerScope?: { items: QuestionBankStudyItem[]; current: number }; localReturn?: boolean; onContinue?: () => void; onEnd?: () => void; onExitWithoutSave?: () => void; busy?: boolean; error?: string; record: LearningRecord; noteCount: number; onReturn: () => void; interaction: StudyInteraction; returnLabel?: string }) {
  const [review, setReview] = useState<QuestionBankStudyPackage>();
  const [list,setList] = useState<SessionRecapKind>();
  const recapViews = useRef<Partial<Record<SessionRecapKind, SessionRecapViewState>>>({});
  const [detail,setDetail] = useState(record);
  const objective = objectiveReview(detail.studyReview);
  const [markers, setMarkers] = useState<ReturnType<typeof answerCardMarkers>>([]);
  const [answerCard, setAnswerCard] = useState(false);
  const [answerResults, setAnswerResults] = useState<ReturnType<typeof listeningAnswerResults>>();
  const [answerMarked, setAnswerMarked] = useState<Set<number>>();
  const snapshot = getStudyReview(detail);
  const answerItems = answerScope?.items ?? snapshot?.items ?? [];
  const [opening, setOpening] = useState(false);
  const openingRequest = useRef(0);
  const openingBusy = useRef(false);
  useEffect(() => () => { openingRequest.current++; }, []);
  const [error, setError] = useState('');
  const exam = record.recordType === 'mock_exam';
  const complete = record.reason === 'complete';
  const listening = record.mockExam?.listeningResult;
  async function openList(kind: SessionRecapKind) {
    if (openingBusy.current) return;
    if (getStudyReview(detail)) { setList(kind); return; }
    openingBusy.current = true;
    const request = ++openingRequest.current;
    setOpening(true); setError('');
    try {
      const loaded = await loadLearningRecordReview(record);
      if (request !== openingRequest.current) return;
      if (!getStudyReview(loaded)) throw new Error('missing_review');
      setDetail(loaded); setList(kind);
    } catch { if (request === openingRequest.current) setError('记录暂时无法打开，请重试。'); }
    finally { if (request === openingRequest.current) { openingBusy.current = false; setOpening(false); } }
  }
  async function open(itemId?: string) {
    if (openingBusy.current) return;
    openingBusy.current = true;
    const request = ++openingRequest.current;
    setOpening(true); setError('');
    try { const loaded = await loadLearningRecordReview(record); if (request !== openingRequest.current) return; setDetail(loaded); const result = toStudyReviewPackage(itemId ? selectReview(loaded, new Set([itemId])) : loaded); if (!result) throw new Error('missing_review'); setAnswerCard(false); setReview(result); }
    catch { if (request === openingRequest.current) { setError('记录暂时无法打开，请重试。'); if (itemId && list) Alert.alert('无法打开题目', '记录暂时无法打开，请重试。'); } }
    finally { if (request === openingRequest.current) { openingBusy.current = false; setOpening(false); } }
  }
  async function openAnswerCard() {
    if (openingBusy.current) return;
    openingBusy.current = true;
    const request = ++openingRequest.current;
    setOpening(true); setError('');
    try {
      const loaded = await loadLearningRecordReview(record);
      const saved = getStudyReview(loaded);
      if (!saved) throw new Error('missing_review');
      const items = answerScope?.items ?? saved.items;
      const annotations = await readAnnotationStore();
      // Re-read the existing progress owner: a nested answer-card session may
      // have learned more questions while this completion screen stayed mounted.
      const topics = new Map(items.map(item => [`${item.dataset.id}:${item.topic.id}`, item.topic]));
      const states = answerScope ? new Map(await Promise.all([...topics].map(async ([key, topic]) =>
        [key, await sqliteLearningStore.getTopicStates(topic)] as const))) : undefined;
      const marked = new Set(items.flatMap((item, index) =>
        (states ? states.get(`${item.dataset.id}:${item.topic.id}`)?.[item.card.id]?.visited : saved.states[item.id]?.visited) ? [index] : []));
      if (request !== openingRequest.current) return;
      setAnswerResults(listeningAnswerResults(items, item => states
        ? states.get(`${item.dataset.id}:${item.topic.id}`)?.[item.card.id]
        : saved.states[item.id]));
      setAnswerMarked(marked);
      setMarkers(answerCardMarkers(items, annotations)); setDetail(loaded); setAnswerCard(true);
    }
    catch { if (request === openingRequest.current) setError('记录暂时无法打开，请重试。'); }
    finally { if (request === openingRequest.current) { openingBusy.current = false; setOpening(false); } }
  }
  const cancelOpening = () => {
    openingRequest.current++;
    openingBusy.current = false;
    setOpening(false);
  };
  const back = useLocalBack(!review && (Boolean(list) || Boolean(localReturn && !onContinue)), () => {
    cancelOpening();
    if (list) setList(undefined);
    else onReturn();
  }, list ?? 'report');
  const returnToReport = () => setReview(undefined);
  const child = review ? (
    <NativeScreenBoundary title="学习记录" onExit={returnToReport} resetKey={review.id}>
      <Suspense fallback={<LocalBackLoadingScreen title="学习记录" onBack={returnToReport} />}>
        <HistoryScreen studyPackage={review} onReturn={returnToReport}
          returnLabel={list === 'words' ? '返回查词' : list === 'annotations' ? '返回标注题目' : list === 'wrong' ? '返回错题回顾' : list === 'all' ? '返回本次回顾' : '返回结束页面'} />
      </Suspense>
    </NativeScreenBoundary>
  ) : list ? (
    <SessionRecapList key={list} kind={list} record={detail} onBack={back}
      initialViewState={recapViews.current[list]} onViewStateChange={state => { recapViews.current[list] = state; }}
      onKindChange={next => { cancelOpening(); setList(next); }} onOpen={id => { void open(id); }} />
  ) : null;
  const practiced = record.studiedCount ?? record.totalCount;
  const words = detail.sessionRecap?.words ?? [];
  const annotated = detail.sessionRecap?.annotatedCardIds.length ?? 0;
  const wrong = objective.wrongIds.length;
  const duration = [Math.floor(record.durationSeconds / 60), record.durationSeconds % 60].map(value => String(value).padStart(2, '0')).join(':');
  const title = onContinue || (listening && record.mockExam?.moduleIds.length === 1) ? '听力成绩'
    : exam ? '本次模拟考试已结束' : complete ? '本次练习已完成' : '本次学习已结束';
  const { width, fontScale } = useLayoutDimensions();
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 390;
  const safeFontScale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
  // Screen horizontal padding (18 * 2) + reviewStyles.card padding (18 * 2) = 72
  const cardInnerWidth = Math.max(180, Math.min(safeWidth, 660) - 72);
  const totalCount = Math.max(0, record.totalCount);
  const answeredCount = Math.max(0, record.answeredCount ?? record.completedCount);
  const skippedCount = Math.max(0, totalCount - answeredCount);
  const examRatio = totalCount > 0 ? Math.min(1, answeredCount / totalCount) : 0;
  const examPercent = Math.round(examRatio * 100);
  const healthTileInnerWidth = (cardInnerWidth - 10) / 2 - 28;
  const maxHealthDigits = Math.max(
    String(answeredCount).length,
    String(totalCount).length,
    String(skippedCount).length,
  );
  const stackHealth = healthTileInnerWidth / safeFontScale < Math.max(maxHealthDigits * 18 + 19, duration.length * 17.5);
  const favoritedWordCount = words.filter(word => word.favorited).length;
  const accuracyPercent = objective.answered > 0 ? Math.round(objective.correct / objective.answered * 100) : undefined;
  const subtitle = record.source === 'hotspot'
    ? record.hotspot?.title
    : exam
      ? [record.categoryTitle, record.topicTitle].filter(Boolean).join(' · ') || record.bankTitle
      : [record.bankTitle, record.topicTitle].filter(Boolean).join(' · ');
  const page = <Screen scroll canvas={reviewCanvas} contentStyle={reviewStyles.screen}
    header={<TopBar style={reviewStyles.bar} title="学习回顾" onBack={onContinue && onEnd ? () => { if (!busy) onEnd(); } : back} />}>
    <View style={reviewStyles.card}>
      <View style={styles.header}>
        <View style={reviewStyles.copy}>
          <AppText style={styles.title}>{title}</AppText>
          <AppText style={reviewStyles.subtitle}>{subtitle}</AppText>
        </View>
        <View style={styles.badges}>
          {!onContinue && exam && !complete && <AppText style={[reviewStyles.pill, reviewStyles.red]}>未完成</AppText>}
          {(!exam || Boolean(onContinue)) && <AppText style={reviewStyles.pill} accessibilityLabel={'学习时长 ' + duration}>{duration}</AppText>}
        </View>
      </View>
      {listening && <>
        <View style={styles.divider} />
        <MetricStrip
          cardInnerWidth={cardInnerWidth}
          fontScale={safeFontScale}
          items={[
            { key: 'score', value: String(listening.score), unit: ' / 50', label: '听力成绩（分）' },
            { key: 'level', value: String(listening.level), unit: ' 级', label: '练习等级' },
          ]}
        />
        <AppText style={styles.detail}>答对 {listening.correctCount} / {listening.totalCount} 题 · 作答 {listening.answeredCount} / {listening.totalCount} 题</AppText>
      </>}
      {!onContinue && exam && <>
        <View style={styles.divider} />
        <View style={styles.healthSection}>
          <View style={styles.healthHeader}>
            <AppText style={styles.healthEyebrow}>作答概览</AppText>
            <AppText style={[styles.healthPercent, examPercent === 100 && styles.healthPercentDone]}>{examPercent}%</AppText>
          </View>
          <View
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: totalCount, now: Math.min(answeredCount, totalCount) }}
            style={styles.healthTrack}
          >
            <View style={[styles.healthFill, examPercent === 100 && styles.healthFillDone, { width: `${examPercent}%` }]} />
          </View>
          <View style={styles.healthGrid}>
            <View style={[styles.healthRow, stackHealth && styles.healthRowStacked]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="查看本次全部回顾"
                onPress={() => void openList('all')}
                style={({ pressed }) => [styles.healthTile, !stackHealth && styles.healthTileColumn, pressed && styles.healthTilePressed]}
              >
                <View style={styles.healthTileTop}>
                  <AppText style={styles.healthLabel}>已作答</AppText>
                  <ChevronRight color="#C7C7CC" size={14} strokeWidth={2.2} />
                </View>
                <View style={styles.healthValueRow}>
                  <AppText style={[styles.healthValue, answeredCount > 0 && styles.healthValuePrimary]}>{answeredCount}</AppText>
                  <AppText style={styles.healthUnit}>题</AppText>
                </View>
              </Pressable>
              <View style={[styles.healthTile, !stackHealth && styles.healthTileColumn]}>
                <AppText style={styles.healthLabel}>总题量</AppText>
                <View style={styles.healthValueRow}>
                  <AppText style={styles.healthValue}>{totalCount}</AppText>
                  <AppText style={styles.healthUnit}>题</AppText>
                </View>
              </View>
            </View>
            <View style={[styles.healthRow, stackHealth && styles.healthRowStacked]}>
              <View style={[styles.healthTile, !stackHealth && styles.healthTileColumn]}>
                <AppText style={styles.healthLabel}>跳过</AppText>
                <View style={styles.healthValueRow}>
                  <AppText style={[styles.healthValue, skippedCount > 0 ? styles.healthValueAmber : styles.healthValueMuted]}>{skippedCount}</AppText>
                  <AppText style={styles.healthUnit}>题</AppText>
                </View>
              </View>
              <View accessible accessibilityLabel={'学习时长 ' + duration} style={[styles.healthTile, !stackHealth && styles.healthTileColumn]}>
                <AppText style={styles.healthLabel}>耗时</AppText>
                <View style={styles.healthValueRow}>
                  <AppText style={styles.healthValue}>{duration}</AppText>
                </View>
              </View>
            </View>
          </View>
        </View>
      </>}
      {!onContinue && !exam && <>
        <View style={styles.divider} />
        <MetricStrip
          cardInnerWidth={cardInnerWidth}
          fontScale={safeFontScale}
          items={[
            {
              key: 'practiced',
              label: '已练习',
              value: String(practiced),
              unit: ' 题',
              accessibilityLabel: '查看本次全部回顾',
              onPress: () => void openList('all'),
            },
            ...(interaction === 'choices' ? [{
              key: 'accuracy',
              label: '正确率',
              value: accuracyPercent !== undefined ? String(accuracyPercent) : '—',
              unit: accuracyPercent !== undefined ? '%' : undefined,
              muted: accuracyPercent === undefined,
              accessibilityLabel: '查看错题回顾',
              onPress: () => void openList('wrong'),
            }] : []),
            {
              key: 'words',
              label: '查词收藏',
              value: String(favoritedWordCount),
              unit: ' 词',
              accessibilityLabel: '查看查词收藏',
              onPress: () => {
                recapViews.current.words = { onlyFavorites: true, scrollY: 0 };
                void openList('words');
              },
            },
          ]}
        />
      </>}
    </View>
    {exam && !onContinue && record.mockReportError && <AppText variant="caption">{record.mockReportError}</AppText>}
    {exam && !onContinue && (record.hasMockReport || Boolean(Object.keys(record.studyFeedback ?? {}).length)) &&
      <Suspense fallback={<AppText variant="caption">正在加载评分报告…</AppText>}>
        <MockReport record={record} onOpen={(id) => void open(id)} />
      </Suspense>}
    {externalError ? <AppText style={styles.detail} color={colors.destructive} variant="caption">学习记录尚未保存，请重试</AppText> : null}
    {error || externalError ? <AppText color={colors.destructive} variant="caption">{error || externalError}</AppText> : null}
    {externalError && onExitWithoutSave ? <Button disabled={busy} onPress={onExitWithoutSave} variant="ghost">仍然返回</Button> : null}
    {onContinue ? <View style={styles.checkpointActions}>
      <Button disabled={busy} size="lg" onPress={onContinue}>进入下一板块</Button>
      <Button disabled={busy} size="lg" surface="grouped" textColor={colors.destructive} variant="secondary" onPress={onEnd}>结束考试</Button>
    </View> : <>
      <View style={reviewStyles.group}>
        <AppText style={reviewStyles.heading}>复盘与回顾</AppText>
        <View style={reviewStyles.surface}>
          <StudyReviewRow first title={opening ? '正在打开…' : '本次学习记录'} icon={History} color="#007AFF"
            tail={(exam && record.studiedCount != null ? '浏览 ' : '') + practiced + ' 题'} onPress={() => void open()} />
          {wrong > 0 && <StudyReviewRow title="错题回顾" subtitle="集中攻克答错题目" icon={ListChecks} color="#D70015"
            tail={wrong + ' 题'} onPress={() => void openList('wrong')} />}
          {annotated > 0 && <StudyReviewRow title="标注题目" subtitle="本次高亮、标签与笔记" icon={Bookmark} color="#5856D6"
            tail={annotated + ' 题'} onPress={() => void openList('annotations')} />}
          {words.length > 0 && <StudyReviewRow title="查词" subtitle={words.slice(0, 2).map(item => item.word).join(' · ')} icon={Languages} color="#0E7C8C"
            tail={words.length + ' 词'} onPress={() => {
              recapViews.current.words = { onlyFavorites: false, scrollY: 0 };
              void openList('words');
            }} />}
          <StudyReviewRow title="查看答题卡" icon={Grid3X3} color="#636366" onPress={() => void openAnswerCard()} />
        </View>
      </View>
    </>}
    <AnswerCardSheet results={answerResults} tagColors={markers.map(value => value.tags)} highlightColors={markers.map(value => value.highlights)} visible={answerCard} total={answerItems.length} current={answerScope?.current ?? -1} marked={answerMarked ?? new Set(snapshot?.items.flatMap((item,index) => snapshot.states[item.id]?.visited ? [index] : []) ?? [])} onClose={() => { openingRequest.current++; openingBusy.current = false; setOpening(false); setAnswerCard(false); }} onSelect={index => {
      const item = answerItems[index];
      if (!item) return;
      if (!answerScope) { void open(item.id); return; }
      setAnswerCard(false);
      setReview({ id: `answer-card-${Date.now().toString(36)}`, startedAt: new Date().toISOString(),
        progressMode: 'persistent', items: answerScope.items, initialItemId: item.id,
        record: { bankId: record.bankId, bankTitle: record.bankTitle, categoryTitle: record.categoryTitle,
          topicTitle: record.topicTitle, recordType: 'session', source: record.source, hotspot: record.hotspot } });
    }} />
  </Screen>;
  // Keep the same report and scroll owner when entering a question. Remounting a
  // mock report would rejoin its runner and collapse the user's expanded results.
  return <>
    <View style={child ? styles.behind : styles.page} pointerEvents={child ? 'none' : 'auto'}
      accessibilityElementsHidden={Boolean(child)} importantForAccessibility={child ? 'no-hide-descendants' : 'auto'}>
      {page}
    </View>
    {child}
  </>;
}
type MetricItem = {
  key: string;
  label: string;
  value: string;
  unit?: string;
  muted?: boolean;
  accessibilityLabel?: string;
  onPress?: () => void;
};

function estimateMetricTextWidth(value: string, unit: string | undefined, label: string, compact: boolean) {
  const numSize = compact ? 24 : 26;
  const unitSize = compact ? 14 : 15;
  const labelSize = 13;
  const valueWidth = [...value].reduce(
    (sum, ch) => sum + (ch === '.' ? numSize * 0.34 : /[\u4e00-\u9fff]/.test(ch) ? numSize * 1.05 : numSize * 0.64),
    0,
  );
  const unitWidth = unit
    ? [...unit].reduce(
      (sum, ch) => sum + (ch === ' ' ? unitSize * 0.3 : /[\u4e00-\u9fff]/.test(ch) ? unitSize * 1.05 : unitSize * 0.66),
      0,
    )
    : 0;
  const labelWidth = [...label].reduce(
    (sum, ch) => sum + (/[\u4e00-\u9fff（）]/.test(ch) ? labelSize * 1.06 : labelSize * 0.6),
    0,
  );
  return Math.max(valueWidth + unitWidth, labelWidth);
}

function MetricStrip({ items, cardInnerWidth, fontScale }: {
  items: MetricItem[];
  cardInnerWidth: number;
  fontScale: number;
}) {
  const count = Math.max(1, items.length);
  const columnWidth = cardInnerWidth / count;
  const normalAvailable = Math.max(0, columnWidth - 16) / fontScale;
  const compactAvailable = Math.max(0, columnWidth - 10) / fontScale;
  const fitsNormal = items.every(item => estimateMetricTextWidth(item.value, item.unit, item.label, false) <= normalAvailable);
  const fitsCompact = !fitsNormal && items.every(item => estimateMetricTextWidth(item.value, item.unit, item.label, true) <= compactAvailable);
  const stacked = !fitsNormal && !fitsCompact;
  const compact = fitsCompact;

  return (
    <View style={[styles.strip, stacked && styles.stripStacked]}>
      {items.map((item, index) => (
        <Metric
          key={item.key}
          label={item.label}
          value={item.value}
          unit={item.unit}
          muted={item.muted}
          divided={index > 0}
          compact={compact}
          stacked={stacked}
          accessibilityLabel={item.accessibilityLabel}
          onPress={item.onPress}
        />
      ))}
    </View>
  );
}

function Metric({ label, value, unit, muted, divided, compact, stacked, accessibilityLabel, onPress }: {
  label: string;
  value: string;
  unit?: string;
  muted?: boolean;
  divided?: boolean;
  compact?: boolean;
  stacked?: boolean;
  accessibilityLabel?: string;
  onPress?: () => void;
}) {
  const valueNode = (
    <AppText
      style={[
        styles.value,
        stacked ? styles.valueStacked : styles.valueColumn,
        compact && styles.valueCompact,
        muted && styles.valueMuted,
      ]}
    >
      {value}
      {unit ? <AppText style={[styles.unit, compact && styles.unitCompact]}>{unit}</AppText> : null}
    </AppText>
  );
  const labelNode = (
    <AppText style={[styles.label, stacked ? styles.labelStacked : styles.labelColumn]}>
      {label}
    </AppText>
  );
  return <Pressable
    style={({ pressed }) => [
      styles.metric,
      stacked ? styles.metricStacked : styles.metricColumn,
      !stacked && compact && styles.metricCompact,
      pressed && reviewStyles.pressed,
    ]}
    disabled={!onPress}
    accessibilityRole={onPress ? 'button' : undefined}
    accessibilityLabel={accessibilityLabel}
    onPress={onPress}
  >
    {divided && <View style={stacked ? styles.horizontalDivider : styles.vertical} />}
    {stacked ? <>{labelNode}{valueNode}</> : <>{valueNode}{labelNode}</>}
  </Pressable>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { fontWeight: '700', fontSize: 19, lineHeight: 25, letterSpacing: -0.38 },
  badges: { alignItems: 'flex-end', gap: 4 },
  detail: { textAlign: 'center', fontSize: 13, lineHeight: 18 },
  divider: { height: 0.5, backgroundColor: 'rgba(60,60,67,0.12)' },
  strip: { flexDirection: 'row', alignItems: 'stretch', paddingVertical: 2 },
  stripStacked: { flexDirection: 'column', paddingVertical: 0 },
  metric: { borderRadius: 12 },
  metricColumn: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 8,
    paddingHorizontal: 6,
    gap: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricCompact: { paddingHorizontal: 3 },
  metricStacked: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 4,
    minHeight: 44,
    columnGap: 12,
    rowGap: 2,
  },
  vertical: { position: 'absolute', top: 10, bottom: 10, left: 0, width: 0.5, backgroundColor: 'rgba(60,60,67,0.12)' },
  horizontalDivider: { position: 'absolute', top: 0, left: 4, right: 4, height: 0.5, backgroundColor: 'rgba(60,60,67,0.12)' },
  value: {
    fontSize: 26,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
    color: colors.foreground,
  },
  valueColumn: { width: '100%', textAlign: 'center' },
  valueCompact: { fontSize: 24, lineHeight: 31, letterSpacing: -0.5 },
  valueStacked: { textAlign: 'left', flexShrink: 1 },
  valueMuted: { color: colors.mutedForeground },
  unit: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500',
    letterSpacing: -0.1,
    fontVariant: ['tabular-nums'],
    color: colors.mutedForeground,
  },
  unitCompact: { fontSize: 14, lineHeight: 20 },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.mutedForeground },
  labelColumn: { textAlign: 'center' },
  labelStacked: { textAlign: 'left', flexShrink: 1 },
  healthSection: { gap: 10 },
  healthHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  healthEyebrow: { fontSize: 13, lineHeight: 18, fontWeight: '600', letterSpacing: -0.1, color: '#6E6E73' },
  healthPercent: { fontSize: 13, lineHeight: 18, fontWeight: '600', fontVariant: ['tabular-nums'], color: colors.primary },
  healthPercentDone: { color: '#248A3D' },
  healthTrack: { height: 6, borderRadius: 999, backgroundColor: '#EFEFF4', overflow: 'hidden' },
  healthFill: { height: '100%', borderRadius: 999, backgroundColor: colors.primary },
  healthFillDone: { backgroundColor: '#248A3D' },
  healthGrid: { gap: 10, paddingTop: 2 },
  healthRow: { flexDirection: 'row', gap: 10 },
  healthRowStacked: { flexDirection: 'column' },
  healthTile: {
    minWidth: 0,
    backgroundColor: '#F5F5F7',
    borderRadius: 16,
    borderCurve: 'continuous',
    paddingVertical: 13,
    paddingHorizontal: 14,
    gap: 6,
  },
  healthTileColumn: { flex: 1 },
  healthTilePressed: { backgroundColor: '#EBEBF0' },
  healthTileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  healthLabel: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.mutedForeground },
  healthValueRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 3, rowGap: 2 },
  healthValue: { fontSize: 28, lineHeight: 35, fontWeight: '700', letterSpacing: -0.7, fontVariant: ['tabular-nums'], color: colors.foreground },
  healthValuePrimary: { color: colors.primary },
  healthValueAmber: { color: colors.accent },
  healthValueMuted: { color: '#8E8E93' },
  healthUnit: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.mutedForeground },
  checkpointActions: { gap: 10 },
  page: { flex: 1 },
  behind: { ...StyleSheet.absoluteFillObject, opacity: 0 },
});
