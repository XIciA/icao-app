import { GlassSurface } from '@/components/visual/GlassSurface';
import { InlineLoadingState } from '@/components/states/EmptyState';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { circumference, ringHit, ringSegments } from './community-ring';
import { type Ref, useImperativeHandle, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import * as Crypto from 'expo-crypto';
import type { CollaborationQuestion, CommunitySummary } from '@icao/contracts/learning-collaboration';
import { AppText, BottomSheet, Button, Card } from '@/components/ui';
import { MessageCircle, X, Tags, Highlighter, FileText } from '@/components/ui/icons';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import type { QuestionBankStudyItem } from '@/features/question-bank/types';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { colors, spacing } from '@/theme';
import { getNativeCommerceEnvironmentState, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment.native';
import { collaborationRequest, useTeachingDashboard, captureCollaborationOwner } from './client';
import { AudioMessageComposer } from './AudioMessageComposer';
import { captureCollaborationQuestion } from './question-state';
import { queueStudentRecording, flushStudentRecordings } from './recording-archive';
import { HighlightedBlocks, SharedQuestionView, toneColor, toneName } from './SharedQuestionView';
import { Gesture, GestureDetector, type GestureType } from 'react-native-gesture-handler';
import { StudyCardPager } from '@/features/question-bank/components/StudyCardPager';
import { studyInk, studyMaterial, studySurface } from '@/features/question-bank/components/study-material';
import { horizontalSwipeDirection } from '@/features/question-bank/lib/study-gestures';
import { TeachingEmptyState } from './TeachingEmptyState';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { classifyRequestError, formatInlineRequestError } from '@/platform/request-error';

function CommunityLoginButton({ destination }: { destination: string }) {
  const login = useLoginEntry();
  return <Button variant="ghost" onPress={() => login(destination)}>重新登录</Button>;
}

const ringSize = 196;
const ringCoordinateScale = 220 / ringSize;

function CommunityRing({ tags }: { tags: CommunitySummary['tags'] }) {
  const segments = ringSegments(tags);
  const [selected, setSelected] = useState<string>();
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState<string>();
  if (!segments.length) return <TeachingEmptyState embedded icon={Tags} title="暂无共学标签" />;
  const current = segments.find(row => row.color === selected)
    ?? segments.reduce((best, row) => row.count > best.count ? row : best);
  const select = (color: string) => { setSelected(color); setOpen(true); };
  const web = Platform.OS === 'web';
  return <View style={styles.center}>
    <View style={{ width: ringSize, height: ringSize }}>
      <Svg width={ringSize} height={ringSize} viewBox="0 0 220 220" pointerEvents={web ? 'auto' : 'none'}>
        {segments.map(({ color, count, length, offset }) => {
          const active = current.color === color;
          const stroke = segments.length === 1 ? length : Math.max(2, length - Math.min(2.6, length / 10));
          const segment = { cx: 110, cy: 110, r: 82, fill: 'none', stroke: toneColor(color),
            strokeWidth: active ? 32 : 24, strokeDasharray: `${stroke} ${circumference - stroke}`,
            strokeDashoffset: -offset, transform: 'rotate(-90 110 110)' };
          if (!web) return <Circle key={color} {...segment} />;
          return <g key={color}>
            {focused === color && <circle {...segment} stroke={colors.foreground} strokeWidth={38} pointerEvents="none" />}
            <circle {...segment} aria-label={`${toneName(color)} ${count}人`} aria-pressed={active} role="button" tabIndex={0}
              onFocus={event => { if (event.currentTarget.matches(':focus-visible')) setFocused(color); }}
              onBlur={() => setFocused(undefined)} onClick={() => select(color)}
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(color); } }}
              style={{ cursor: 'pointer', outline: 'none' }} />
          </g>;
        })}
      </Svg>
      {!web && <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button"
        accessibilityLabel={`共学标签，${toneName(current.color)} ${current.count}人`}
        accessibilityActions={segments.map(row => ({ name: row.color, label: `${toneName(row.color)} ${row.count}人` }))}
        onAccessibilityAction={({ nativeEvent }) => select(nativeEvent.actionName)}
        onPress={({ nativeEvent }) => {
          const x = nativeEvent.locationX * ringCoordinateScale;
          const y = nativeEvent.locationY * ringCoordinateScale;
          const hit = ringHit(segments, x, y);
          if (hit) select(hit.color);
          else if (!Number.isFinite(x) || Math.hypot(x - 110, y - 110) < 60) setOpen(value => !value);
        }} />}
      <Pressable style={styles.ringLabel} accessibilityRole="button" accessibilityState={{ expanded: open }}
        accessibilityLabel={`查看${toneName(current.color)}标签明细`} onPress={() => setOpen(value => !value)}>
        <AppText style={styles.ringCount}>{current.count} 人</AppText>
        <AppText style={styles.ringCaption} color={colors.mutedForeground}>标为{toneName(current.color)}</AppText>
      </Pressable>
    </View>
    {open && <View style={styles.detail} accessibilityLabel="本题 · 按实际标签分别计数">
      <View style={styles.row}>
        <View style={[styles.dot, { backgroundColor: toneColor(current.color) }]} />
        <AppText style={styles.tagName}>{toneName(current.color)}</AppText>
        <AppText style={styles.detailCount} color={colors.mutedForeground}>{current.count} 人</AppText>
        <Pressable accessibilityRole="button" accessibilityLabel="收起明细" hitSlop={8} onPress={() => setOpen(false)} style={styles.close}><X size={14} color="#8E8E93" /></Pressable>
      </View>
      <View style={styles.labels}>
        {(current.labels?.length ? current.labels : [{ label: '未提供文字标签', count: current.count }]).map(row =>
          <View key={row.label} style={styles.row}><AppText style={styles.detailLabel} color={studyInk}>{row.label}</AppText><AppText style={styles.detailValue}>{row.count} 人</AppText></View>)}
      </View>
      {segments.some(row => row.length < 44) && <View style={styles.alternatives}>
        {segments.map(row => <Button key={row.color} size="sm" variant={row.color === current.color ? 'primary' : 'outline'}
          onPress={() => select(row.color)}>{toneName(row.color)} · {row.count} 人</Button>)}
      </View>}
    </View>}
  </View>;
}

function useCommunity(item: QuestionBankStudyItem) {
  const owner = useSyncExternalStore(subscribeNativeCommerceEnvironment, getNativeCommerceEnvironmentState, getNativeCommerceEnvironmentState);
  const ownerKey = `${owner.accountId}:${owner.generation}:${owner.status}:${item.dataset.id}:${item.card.id}`;
  const [response, setResponse] = useState<{ ownerKey: string; data: CommunitySummary }>();
  const data = response?.ownerKey === ownerKey ? response.data : undefined;
  const [error, setError] = useState<unknown>(undefined);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true; setResponse(undefined); setError(undefined);
    // Rapid next/previous navigation must not create a request for every transient card.
    const timer = setTimeout(() => { void collaborationRequest<CommunitySummary>(`/community?bankId=${encodeURIComponent(item.dataset.id)}&cardId=${encodeURIComponent(item.card.id)}`).then(result => { if (active) setResponse({ ownerKey, data: result }); }).catch((cause) => { if (active) setError(cause ?? new Error('community_load_failed')); }); }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [item.dataset.id, item.card.id, revision, ownerKey]);
  return { data, error, retry: () => setRevision(n => n + 1) };
}
const communityTabs = [
  { id: 'tags', label: '共学 · 标签', Icon: Tags },
  { id: 'highlights', label: '共学 · 高亮', Icon: Highlighter },
  { id: 'notes', label: '共学 · 笔记', Icon: FileText },
] as const;

export function CommunityCard({ item, embedded = false, blockedExternalGesture, swipeEnabled = true }: {
  item: QuestionBankStudyItem;
  embedded?: boolean;
  blockedExternalGesture?: GestureType;
  swipeEnabled?: boolean;
}) {
  const { data, error, retry } = useCommunity(item);
  const [index, setIndex] = useState(0);
  const { id: tab, label, Icon } = communityTabs[index];
  // Each learner can tag multiple colors, so this total is not a unique learner count.
  const meta = !data ? '' : tab === 'tags' ? data.tags.reduce((sum, tag) => sum + tag.count, 0) + ' 人次'
    : tab === 'highlights' ? '高频词句' : data.notes.length + ' 条';
  const swipeGesture = useMemo(() => {
    const pan = Gesture.Pan().enabled(swipeEnabled).maxPointers(1).activeOffsetX([-18, 18]).failOffsetY([-14, 14])
      .onEnd(({ translationX, velocityX }) => {
        const direction = horizontalSwipeDirection(translationX, velocityX, 42, 600);
        if (direction) setIndex(current => (current + communityTabs.length + direction) % communityTabs.length);
      })
      .runOnJS(true)
      .withTestId('study-community-swipe');
    if (blockedExternalGesture) pan.blocksExternalGesture(blockedExternalGesture);
    return pan;
  }, [blockedExternalGesture, swipeEnabled]);
  const Container = embedded ? View : Card;
  const communityError = error !== undefined ? classifyRequestError(error) : undefined;
  const communityErrorMessage = error !== undefined
    ? formatInlineRequestError(error, '共学暂时无法加载，你可以继续学习。') || '共学暂时无法加载，你可以继续学习。'
    : '';
  return <GestureDetector gesture={swipeGesture}>
    <View collapsable={false}>
      <Container>
        <View style={styles.header}>
          <View style={studyMaterial.heading}><Icon size={16} color={colors.primary} /><AppText style={studyMaterial.headingText}>{label}</AppText></View>
          <AppText style={styles.meta} color="#8E8E93">{meta}</AppText>
        </View>
        <View style={styles.body}>
          {error !== undefined ? <>
            <AppText variant="caption">{communityErrorMessage}</AppText>
            {communityError?.action === 'login' ? <CommunityLoginButton destination={'/question-bank/' + item.dataset.id} />
              : communityError?.action === 'none' ? null : <Button variant="ghost" onPress={retry}>重新加载</Button>}
          </> : !data ? <ActivityIndicator color={colors.primary} /> : tab === 'tags' ? <CommunityRing key={item.id} tags={data.tags} />
            : tab === 'highlights' ? data.highlights.length
              ? <View style={styles.highlight}><HighlightedBlocks question={{ audioText: item.card.audioText ?? '', referenceText: item.card.referenceText, choices: item.card.choices }} highlights={data.highlights} aggregate /></View>
              : <TeachingEmptyState embedded icon={Highlighter} title="暂无共学高亮" />
            : data.notes.length ? data.notes.map(note => <View key={note.id} style={styles.note}>
              <AppText style={styles.noteTitle}>匿名笔记</AppText><AppText style={styles.noteText} selectable>{note.text}</AppText>
            </View>) : <TeachingEmptyState embedded icon={FileText} title="暂无共学笔记" />}
        </View>
        <StudyCardPager kind="community" items={communityTabs} activeIndex={index} onChange={setIndex} />
      </Container>
    </View>
  </GestureDetector>;
}
export function AskTeacherButton({ item, answerText, selectedChoiceIndex, recording, triggerRef }: { triggerRef?: Ref<() => void>; item: QuestionBankStudyItem; answerText?: string; selectedChoiceIndex?: number; recording?: RecordingAsset }) {
  const owner = useSyncExternalStore(subscribeNativeCommerceEnvironment, getNativeCommerceEnvironmentState, getNativeCommerceEnvironmentState);
  const { height } = useAppViewportDimensions();
  const { dashboard, refresh, error: dashboardError, errorCause: dashboardErrorCause } = useTeachingDashboard(); const router = useAppRouter(); const login = useLoginEntry();
  const [open, setOpen] = useState(false); const [question, setQuestion] = useState<CollaborationQuestion>(); const [error, setError] = useState(''); const [errorCause, setErrorCause] = useState<unknown>(undefined);
  const [teacherId, setTeacherId] = useState(''); const messageId = useRef(Crypto.randomUUID()); const preparing = useRef(false); const requestVersion = useRef(0);
  const [refreshedVersion, setRefreshedVersion] = useState(0);
  useEffect(() => { requestVersion.current += 1; preparing.current = false; setOpen(false); setQuestion(undefined); setError(''); setErrorCause(undefined); return () => { requestVersion.current += 1; }; }, [item.id, owner.accountId, owner.generation]);
  const linked = dashboard?.relations ?? [];
  function close() {
    requestVersion.current += 1;
    preparing.current = false;
    setOpen(false);
  }
  async function retry() {
    if (preparing.current) return;
    const version = ++requestVersion.current;
    preparing.current = true;
    setError('');
    setErrorCause(undefined);
    try {
      await refresh();
      if (version === requestVersion.current) setRefreshedVersion(version);
    } catch (cause) {
      if (version !== requestVersion.current) return;
      preparing.current = false;
      setErrorCause(cause);
      setError(formatInlineRequestError(cause, '答疑信息暂时无法读取，请重试。') || '答疑信息暂时无法读取，请重试。');
    }
  }
  // refresh() publishes to an external store. Prepare only after React has
  // committed its latest dashboard, and discard retries from a previous sheet.
  useEffect(() => {
    if (!open || !preparing.current || refreshedVersion !== requestVersion.current) return;
    preparing.current = false;
    void prepare();
  });
  async function prepare() {
    if (preparing.current) return;
    const owner = getNativeCommerceEnvironmentState();
    if (!owner.accountId || owner.status !== 'active') { close(); login('/teaching?view=account'); return; }
    if (!dashboard) { setOpen(true); setErrorCause(dashboardErrorCause); setError(dashboardError || '正在读取答疑信息，请稍后重试。'); return; }
    if (dashboard.profile?.status !== 'approved') { close(); router.push('/teaching?view=account'); return; }
    if (dashboard.profile.role === 'teacher') { close(); router.push('/teaching?view=questions'); return; }
    if (!linked.length) { setOpen(true); return; }
    const version = ++requestVersion.current; const assertOwner = captureCollaborationOwner(); preparing.current = true; setOpen(true); setQuestion(undefined); setError(''); setErrorCause(undefined); setTeacherId(linked[0]?.teacherId ?? ''); messageId.current = Crypto.randomUUID();
    try { if (recording) await queueStudentRecording(recording, item); await flushStudentRecordings(true); assertOwner(); const next = await captureCollaborationQuestion(item, answerText, selectedChoiceIndex); if (version === requestVersion.current) setQuestion(next); } catch (cause) { if (version === requestVersion.current) { setErrorCause(cause); setError(formatInlineRequestError(cause, '题目状态或录音暂未保存完成，请联网后重试。') || '题目状态或录音暂未保存完成，请联网后重试。'); } } finally { if (version === requestVersion.current) preparing.current = false; }
  }
  // The study menu closes before presenting this sheet. Keep the controller
  // mounted with the active question so its recording and permissions stay current.
  useImperativeHandle(triggerRef, () => () => { void prepare(); });
  const askError = error ? classifyRequestError(errorCause) : undefined;
  const scrollMaxHeight = Math.max(260, Math.min(height * 0.72, 620));
  return (
    <>
      {!triggerRef && <Pressable accessibilityLabel="答疑" accessibilityRole="button" hitSlop={5} onPress={() => { void prepare(); }} style={studyMaterial.pill}>
        <GlassSurface />
        <MessageCircle size={14} color={studyInk} />
        <AppText style={studyMaterial.pillText}>答疑</AppText>
      </Pressable>}
      <BottomSheet visible={open} onClose={close} accessibilityLabel="答疑" dismissOnHandleDrag keyboard scrollable={false}>
        <View style={styles.sheetHeader}>
          <AppText variant="sectionTitle">答疑</AppText>
          <Pressable
            accessibilityLabel="关闭答疑"
            accessibilityRole="button"
            hitSlop={8}
            onPress={close}
            style={({ pressed }) => [styles.sheetClose, pressed ? styles.pressed : null]}
          >
            <X size={16} color={colors.mutedForeground} />
          </Pressable>
        </View>
        <ScrollView
          style={[styles.sheetScroll, { maxHeight: scrollMaxHeight }]}
          contentContainerStyle={styles.sheetBody}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <AppText color={colors.mutedForeground} variant="caption">同时分享本题的作答、录音、标签、高亮和笔记。</AppText>
          {!linked.length && dashboard ? (
            <View style={styles.sheetNotice}>
              <AppText>尚未分配老师，请联系管理员。</AppText>
              <Button onPress={() => { close(); router.push('/teaching?view=home'); }}>查看飞猪账号</Button>
            </View>
          ) : error ? (
            <View style={styles.sheetNotice}>
              <AppText accessibilityRole="alert" color={colors.destructive} variant="caption">{error}</AppText>
              {askError?.action === 'login' ? (
                <Button onPress={() => { close(); login('/teaching?view=account'); }}>重新登录</Button>
              ) : askError?.action === 'none' ? null : (
                <Button onPress={() => { void retry(); }}>重试</Button>
              )}
            </View>
          ) : !question ? (
            <InlineLoadingState compact label="正在整理题目快照…" />
          ) : (
            <>
              {linked.length > 1 ? (
                <View style={styles.teacherList}>
                  {linked.map(row => (
                    <Button key={row.teacherId} size="sm" variant={teacherId === row.teacherId ? 'primary' : 'secondary'} onPress={() => setTeacherId(row.teacherId)}>
                      {row.name}
                    </Button>
                  ))}
                </View>
              ) : (
                <AppText color={colors.mutedForeground} variant="caption">接收老师：{linked[0].name}</AppText>
              )}
              <SharedQuestionView question={question} />
              <AudioMessageComposer
                label="发送提问"
                onSubmit={async (text, mediaIds) => {
                  const version = requestVersion.current; const assertOwner = captureCollaborationOwner();
                  if (recording) await queueStudentRecording(recording, item);
                  await flushStudentRecordings(true); assertOwner();
                  const latestQuestion = await captureCollaborationQuestion(item, answerText, selectedChoiceIndex);
                  assertOwner();
                  if (version !== requestVersion.current) throw new Error('题目已切换，请重新提问');
                  await collaborationRequest('/questions', { method: 'POST', body: { id: messageId.current, teacherId, question: latestQuestion, message: { id: messageId.current, text, mediaIds } } });
                  await refresh(); if (version === requestVersion.current) close();
                }}
              />
            </>
          )}
        </ScrollView>
      </BottomSheet>
    </>
  );
}
const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 16, paddingBottom: 8, paddingHorizontal: 18 },
  meta: { fontSize: 12.5, fontWeight: '500', lineHeight: 17, fontVariant: ['tabular-nums'] },
  body: { minHeight: 184, justifyContent: 'center', paddingTop: 4, paddingHorizontal: 18, paddingBottom: 12, gap: 10 },
  section: { gap: spacing[4] },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingBottom: spacing[3] },
  sheetClose: { alignItems: 'center', backgroundColor: 'rgba(118, 118, 128, 0.12)', borderRadius: 16, height: 32, justifyContent: 'center', width: 32 },
  sheetScroll: { flexShrink: 1 },
  sheetBody: { gap: spacing[3.5], paddingBottom: spacing[4] },
  sheetNotice: { gap: spacing[3] },
  teacherList: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  pressed: { opacity: 0.72 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  center: { alignItems: 'center', gap: 12, paddingVertical: 2 },
  ringLabel: { position: 'absolute', width: 108, height: 108, borderRadius: 54, top: 44, left: 44, alignItems: 'center', justifyContent: 'center', gap: 2 },
  ringCount: { fontSize: 22, lineHeight: 25, fontWeight: '700', fontVariant: ['tabular-nums'] },
  ringCaption: { fontSize: 12.5, lineHeight: 15 },
  detail: { width: '100%', backgroundColor: studySurface, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, gap: 8 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  tagName: { fontSize: 14, fontWeight: '600' },
  detailCount: { flex: 1, fontSize: 13, fontVariant: ['tabular-nums'] },
  detailLabel: { flex: 1, fontSize: 13.5, lineHeight: 19 },
  detailValue: { fontSize: 13.5, lineHeight: 19, fontWeight: '600', fontVariant: ['tabular-nums'] },
  close: { width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(60,60,67,0.08)', alignItems: 'center', justifyContent: 'center' },
  labels: { borderTopWidth: 0.5, borderTopColor: 'rgba(60,60,67,0.10)', gap: 6, paddingTop: 8 },
  alternatives: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'center' },
  highlight: { backgroundColor: studySurface, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 16 },
  note: { backgroundColor: studySurface, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14, gap: 6 },
  noteTitle: { fontSize: 13, fontWeight: '600', lineHeight: 18 },
  noteText: { fontSize: 14.5, lineHeight: 22 },
});
