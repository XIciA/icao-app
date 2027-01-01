import { RecordIcon } from '@/components/visual/ServiceIcon';
import { EmptyState, InlineLoadingState } from '@/components/states/EmptyState';
import { LocalBackLoadingScreen } from '@/components/states/LocalBackLoadingScreen.native';
import { Clock3, ChevronRight, History, Target, Trash2 } from '@/components/ui/icons';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState, Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { TopBar } from '@/components/navigation/TopBar';
import { NativeScreenBoundary } from '@/components/states/NativeScreenBoundary.native';
import { AppText, Button, Card, Screen, Tag } from '@/components/ui';
import { colors, radii, spacing } from '@/theme';
import { captureLearningWriteContext, deleteLearningHistory } from '@/features/sync/learning-sync.native';
import { type RecordPageCache, getLearningRecordPage, loadLearningRecordReview, subscribeLearningRecords } from '../platform/learning-record-storage.native';
import { toStudyReviewPackage } from '../lib/study-review.native';
import type { LearningRecord, QuestionBankStudyPackage } from '../types';
import { CenteredState } from '@/components/states/CenteredState';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { classifyRequestError, formatInlineRequestError, requestErrorActionLabel } from '@/platform/request-error';

const MockHistory = lazy(() => import('./StudyReport.native').then(module => ({ default: module.StudyReport })));

function RecordsLoginState({ actionLabel }: { actionLabel?: string }) {
  const login = useLoginEntry();
  return <CenteredState allowReturn={false} kind="login" actionLabel={actionLabel ?? '重新登录'} onAction={() => login('/learning-records')} />;
}

function RecordsInlineLoginButton() {
  const login = useLoginEntry();
  return <Button variant="secondary" onPress={() => login('/learning-records')}>重新登录</Button>;
}

const StudyHistoryScreen = lazy(() => import('./QuestionBankStudyScreen.native').then((module) => ({ default: module.QuestionBankStudyScreen })));
const pageSize = 20;
function dayKey(value: string) { return new Date(value).toLocaleDateString('sv-SE'); }
function dayLabel(value: string) {
  const date = new Date(value); const today = new Date(); const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(value) === dayKey(today.toISOString())) return '今天';
  if (dayKey(value) === dayKey(yesterday.toISOString())) return '昨天';
  return date.toLocaleDateString('zh-CN', { ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' as const } : {}), month: 'long', day: 'numeric' });
}

export function LearningRecordsScreen({ mockOnly = false }: { mockOnly?: boolean } = {}) {
  return <NativeScreenBoundary title="学习记录" fallbackHref="/(tabs)/profile"><LearningRecordsContent key={String(mockOnly)} mockOnly={mockOnly} /></NativeScreenBoundary>;
}

function LearningRecordsContent({ mockOnly }: { mockOnly: boolean }) {
  const title = mockOnly ? '模拟练习历史' : '学习记录';
  const [records, setRecords] = useState<LearningRecord[]>([]);
  const [reviewPackage, setReviewPackage] = useState<QuestionBankStudyPackage>();
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [openingId, setOpeningId] = useState<string>();
  const [deletingId, setDeletingId] = useState<string>();
  const [error, setError] = useState('');
  const [errorCause, setErrorCause] = useState<unknown>(undefined);
  const loadingRef = useRef(false);
  const openingRef = useRef(false);
  const mounted = useRef(true);
  const firstFocus = useRef(true);
  const refreshPending = useRef(false);
  const loadedCount = useRef(pageSize);
  const pages = useRef<RecordPageCache | undefined>(undefined);
  const failedRecord = useRef<LearningRecord | undefined>(undefined);
  const failedDelete = useRef<LearningRecord | undefined>(undefined);
  const listRef = useRef<FlatList<LearningRecord>>(null);
  const scrollOffset = useRef(0);
  const restoreOffset = useRef(false);
  const refresh = useRef<() => void>(() => {});
  const loadPage = useCallback(async (offset = 0) => {
    if (loadingRef.current) { if (offset === 0) refreshPending.current = true; return; }
    loadingRef.current = true;
    setLoading(true);
    try {
      const { ownerToken } = captureLearningWriteContext();
      if (pages.current?.ownerToken !== ownerToken) {
        pages.current = { ownerToken };
        offset = 0;
      }
      const page = await getLearningRecordPage(offset, offset === 0 ? Math.max(pageSize, loadedCount.current) : pageSize, mockOnly ? 'mock_exam' : undefined, pages.current);
      if (!mounted.current || captureLearningWriteContext().ownerToken !== ownerToken) return;
      setRecords((current) => {
        if (!offset) return page.records;
        const ids = new Set(current.map(item => item.id));
        return [...current, ...page.records.filter(record => !ids.has(record.id))];
      });
      loadedCount.current = Math.max(pageSize, offset + page.records.length);
      setHasMore(page.hasMore);
      if (!failedRecord.current && !failedDelete.current) { setError(''); setErrorCause(undefined); }
    } catch (cause) { if (mounted.current) { setErrorCause(cause); setError(formatInlineRequestError(cause, '学习记录暂时无法读取，请重试。') || '学习记录暂时无法读取，请重试。'); } }
    finally {
      loadingRef.current = false;
      if (mounted.current) {
        setLoading(false);
        if (refreshPending.current) { refreshPending.current = false; refresh.current(); }
      }
    }
  }, [mockOnly]);
  refresh.current = () => { void loadPage(); };
  useEffect(() => {
    mounted.current = true;
    const unsubscribe = subscribeLearningRecords(() => refresh.current());
    void loadPage();
    return () => { mounted.current = false; unsubscribe(); };
  }, [loadPage]);

  useFocusEffect(useCallback(() => {
    if (!mockOnly) return;
    if (!firstFocus.current) refresh.current();
    firstFocus.current = false;
    const subscription = AppState.addEventListener('change', next => {
      if (next === 'active') refresh.current();
    });
    return () => subscription.remove();
  }, [mockOnly]));

  async function open(record: LearningRecord) {
    if (record.sourceUnavailable || openingRef.current || deletingId) return;
    openingRef.current = true;
    setOpeningId(record.id);
    setError('');
    setErrorCause(undefined);
    failedRecord.current = undefined;
    failedDelete.current = undefined;
    try {
      const saved = await loadLearningRecordReview(record);
      const next = toStudyReviewPackage(saved);
      if (!next) throw new Error('study_review_invalid');
      if (mounted.current) { setReviewPackage(next); }
    } catch (cause) { if (mounted.current) { failedRecord.current = record; setErrorCause(cause); setError(formatInlineRequestError(cause, '这次学习的记录暂时无法打开，请重试。') || '这次学习的记录暂时无法打开，请重试。'); } }
    finally { openingRef.current = false; if (mounted.current) setOpeningId(undefined); }
  }
  function remove(record: LearningRecord) {
    setDeletingId(record.id); setError(''); setErrorCause(undefined); failedRecord.current = undefined; failedDelete.current = undefined;
    void deleteLearningHistory(record.id).then(() => loadPage()).catch((cause) => {
      if (mounted.current) { failedDelete.current = record; setErrorCause(cause); setError(formatInlineRequestError(cause, '删除失败，请重试。') || '删除失败，请重试。'); }
    }).finally(() => { if (mounted.current) setDeletingId(undefined); });
  }
  function confirmDelete(record: LearningRecord) {
    if (openingRef.current || deletingId) return;
    Alert.alert('删除这次学习记录？', '将删除本次作答和 AI 反馈，保留题目笔记、标签和学习进度。', [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: () => remove(record) },
    ]);
  }
  const returnToList = () => { restoreOffset.current = true; setReviewPackage(undefined); };
  const exam = reviewPackage?.studyReviewRecord;
  if (exam?.recordType === 'mock_exam' && (exam.hasMockReport || Object.keys(exam.studyFeedback ?? {}).length)) {
    return <NativeScreenBoundary title="模拟练习历史" onExit={returnToList} resetKey={exam.id}>
      <Suspense fallback={<LocalBackLoadingScreen title="模拟练习历史" onBack={returnToList} />}>
        <MockHistory record={exam} localReturn onReturn={returnToList} noteCount={exam.noteCount ?? 0} interaction="speaking" />
      </Suspense>
    </NativeScreenBoundary>;
  }
  if (reviewPackage) return <NativeScreenBoundary title="学习记录" onExit={returnToList} resetKey={reviewPackage.id}>
    <Suspense fallback={<LocalBackLoadingScreen title={title} onBack={returnToList} />}>
      <StudyHistoryScreen key={reviewPackage.id} onReturn={returnToList} returnLabel="返回学习记录" sourceRoute="/learning-records" studyPackage={reviewPackage} />
    </Suspense>
  </NativeScreenBoundary>;

  const busy = Boolean(openingId || deletingId);
  const classifiedError = error ? classifyRequestError(errorCause) : undefined;
  if (!records.length) {
    const action = classifiedError?.action ?? 'retry';
    const actionLabel = requestErrorActionLabel(action);
    return (
      <Screen canvas={colors.grouped} contentStyle={styles.screen} header={<TopBar title={title} />}>
        {loading ? <InlineLoadingState label={`正在加载${title}…`} />
          : error ? action === 'login'
            ? <RecordsLoginState actionLabel={actionLabel} />
            : <CenteredState allowReturn={false} kind={classifiedError?.kind ?? 'failure'} actionLabel={actionLabel} onAction={action === 'none' ? undefined : () => { void loadPage(); }} />
          : <>
            <EmptyState icon={History} title={mockOnly ? '暂无模拟练习记录' : '暂无学习记录'}
              description={mockOnly ? '完成模拟练习后，可在这里回顾练习记录。' : '完成练习后，可在这里回顾学习记录。'} />
          </>}
      </Screen>
    );
  }
  return <Screen canvas={colors.grouped} contentStyle={styles.screen} header={<TopBar title={title} />}>
    <FlatList
      ref={listRef}
      onScroll={event => { scrollOffset.current = event.nativeEvent.contentOffset.y; }}
      scrollEventThrottle={100}
      onContentSizeChange={() => { if (restoreOffset.current) { restoreOffset.current = false; listRef.current?.scrollToOffset({ offset: scrollOffset.current, animated: false }); } }}
      data={records}
      onRefresh={mockOnly ? refresh.current : undefined}
      refreshing={mockOnly && loading}
      keyExtractor={(record) => record.id}
      contentContainerStyle={styles.list}
      onEndReached={() => { if (hasMore && !loading) void loadPage(records.length); }}
      ListHeaderComponent={error ? <View style={styles.error}><AppText color={colors.destructive}>{error}</AppText>{classifiedError?.action === 'login' ? <RecordsInlineLoginButton /> : classifiedError?.action === 'none' ? null : <Button variant="secondary" onPress={() => { if (failedRecord.current) void open(failedRecord.current); else if (failedDelete.current) remove(failedDelete.current); else void loadPage(); }}>重试</Button>}</View> : null}
      ListFooterComponent={loading && records.length ? <AppText variant="caption">正在读取…</AppText> : null}
      renderItem={({ item: record, index }) => <View style={styles.group}>
        {index === 0 || dayKey(records[index - 1].createdAt) !== dayKey(record.createdAt) ? <AppText variant="caption" style={styles.day}>{dayLabel(record.createdAt)}</AppText> : null}
        <Swipeable testID={`history-swipe-${record.id}`} enabled={!busy} overshootRight={false} containerStyle={styles.swipe} renderRightActions={(_progress, _translation, actions) => (
          <Pressable accessibilityRole="button" accessibilityLabel={`删除${record.bankTitle} ${record.topicTitle}的学习记录`} disabled={busy} onPress={() => { actions.close(); confirmDelete(record); }} style={styles.delete}>
            <Trash2 color={colors.destructiveForeground} size={20} /><AppText color={colors.destructiveForeground} variant="button">删除</AppText>
          </Pressable>
        )}>
          <Card style={styles.card}>
            <Pressable accessibilityRole="button" accessibilityLabel={`查看${record.bankTitle} ${record.topicTitle}`} accessibilityActions={[{ name: 'delete', label: '删除这次学习记录' }]} onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'delete') confirmDelete(record); }} disabled={busy || record.sourceUnavailable} onPress={() => { void open(record); }} style={styles.content}>
              <View style={styles.titleRow}>
                <RecordIcon icon={History} color={colors.primary} />
                <View style={styles.copy}><AppText variant="cardTitle">{record.source === 'hotspot' ? 'OPI 热点' : record.recordType === 'mock_exam' ? '模拟考试' : record.bankTitle}</AppText><AppText variant="caption">{record.source === 'hotspot' ? record.hotspot?.title : record.recordType === 'mock_exam' ? record.categoryTitle : record.topicTitle}</AppText></View>
                {record.recordType === 'mock_exam' && record.reason !== 'complete' ? <Tag tone="accent">未完成</Tag> : null}
                {record.sourceUnavailable ? <AppText variant="micro">原题已不可用</AppText> : <ChevronRight color={colors.mutedForeground} size={18} />}
              </View>
              <View style={styles.metrics}>
                <View style={styles.metric}><Target color={colors.primary} size={14} /><AppText style={[styles.metricText, record.recordType === 'mock_exam' && styles.metricPrimary]}>{record.recordType === 'mock_exam' ? `已答 ${record.answeredCount ?? record.completedCount}/${record.totalCount} 题` : `本次学习 ${record.studiedCount ?? record.totalCount} 题`}</AppText></View>
                <View style={styles.metric}><Clock3 color={colors.mutedForeground} size={14} /><AppText style={styles.metricText}>{record.durationSeconds < 60 ? `${record.durationSeconds} 秒` : `${Math.floor(record.durationSeconds / 60)} 分`}</AppText></View>
                <AppText style={styles.date}>{new Date(record.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}</AppText>
              </View>
              {openingId === record.id ? <AppText variant="caption">正在打开…</AppText> : deletingId === record.id ? <AppText variant="caption">正在删除…</AppText> : null}
            </Pressable>
          </Card>
        </Swipeable>
      </View>}
    />
  </Screen>;
}
const styles = StyleSheet.create({
  screen: { paddingHorizontal: 0 }, list: { width: '100%', maxWidth: 776, alignSelf: 'center', paddingHorizontal: spacing[5], paddingBottom: 52, gap: spacing[3] },
  group: { gap: spacing[2] }, day: { fontWeight: '500', paddingHorizontal: spacing[4], paddingTop: spacing[2] },
  error: { gap: spacing[2] },
  swipe: { borderRadius: radii.lg }, card: { borderRadius: 16, backgroundColor: colors.card, gap: spacing[2] }, content: { gap: spacing[3] }, titleRow: { alignItems: 'center', flexDirection: 'row', gap: spacing[2] },
  icon: { alignItems: 'center', backgroundColor: colors.primary08, borderRadius: radii.lg, height: 40, justifyContent: 'center', width: 40 }, copy: { flex: 1 },
  metrics: { alignItems: 'center', borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3], paddingTop: spacing[3] },
  metric: { alignItems: 'center', flexDirection: 'row', gap: 5 },
  metricText: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.mutedForeground, fontVariant: ['tabular-nums'] },
  metricPrimary: { color: colors.foreground, fontWeight: '600' },
  date: { color: '#8E8E93', flex: 1, fontSize: 12.5, lineHeight: 17, fontVariant: ['tabular-nums'], textAlign: 'right' },
  delete: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.destructive, gap: spacing[1], paddingHorizontal: spacing[5] },
});
