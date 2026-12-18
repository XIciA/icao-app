import { useLocalBack } from '@/components/navigation/useLocalBack';
import { TeachingGroup, TeachingRow, TeachingSegments, teachingStyles } from './TeachingControls';
import { teachingTimeLabel, type CollaborationQuestion, type TeachingDashboard, type TeachingItem } from '@icao/contracts/learning-collaboration';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, BottomSheet, Button, Screen } from '@/components/ui';
import { BookOpen, ChevronDown, ChevronRight, History, MessageCircle, Plus, RefreshCw, X } from '@/components/ui/icons';
import { GlassSurface, glassShell } from '@/components/visual/GlassSurface';
import { runLearningSync } from '@/features/sync/learning-sync.native';
import { colors, radii, spacing } from '@/theme';
import { collaborationRequest, captureCollaborationOwner } from './client';
import { flushStudentRecordings } from './recording-archive';
import { SharedQuestionView } from './SharedQuestionView';
import { AudioMessageComposer } from './AudioMessageComposer';
import { TeachingMessageEntry } from './TeachingMessageEntry';
import { TeachingEmptyState } from './TeachingEmptyState';
import { TeachingStatus } from './TeachingStatus';
import { studentColor } from './TeachingCalendarMarker';
import { useTeachingRead } from './TeachingUnread';

const FIVE_MINUTES_MS = 5 * 60 * 1000;

function QuestionStatus({ status }: { status: string }) {
  const answered = status === 'replied' || status === 'completed';
  return <TeachingStatus label={answered ? '已完成' : '待回答'} tone={answered ? 'completed' : 'pending'} />;
}

function AvatarBadge({ name, color, size = 34 }: { name: string; color: string; size?: number }) {
  const initial = Array.from(name.trim())[0] || '学';
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: `${color}20` }]}>
      <AppText style={[styles.avatarText, { color, fontSize: Math.round(size * 0.42) }]}>{initial}</AppText>
    </View>
  );
}

function LinkedQuestionCard({ question, onPress }: { question: CollaborationQuestion; onPress: () => void }) {
  const sourceBadge = question.sourceLocation?.categoryName || '原题答疑';
  const snippet = question.audioText && question.audioText.trim() !== question.title.trim() ? question.audioText.trim() : '';
  const metaPills: string[] = [];
  if (question.tags.length) metaPills.push(`${question.tags.length} 个标签`);
  if (question.highlights.length) metaPills.push(`${question.highlights.length} 处高亮`);
  if (question.recordingIds.length) metaPills.push(`${question.recordingIds.length} 条练习录音`);
  if (question.note.trim()) metaPills.push('含笔记');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`查看关联原题：${question.title}`}
      onPress={onPress}
      style={({ pressed }) => [styles.linkedCard, pressed && styles.linkedCardPressed]}
    >
      <View style={styles.linkedTop}>
        <View style={styles.linkedBadge}>
          <BookOpen size={13} color={colors.primary} />
          <AppText numberOfLines={1} style={styles.linkedBadgeText}>{sourceBadge}</AppText>
        </View>
        <View style={styles.linkedGo}>
          <AppText style={styles.linkedGoText}>查看原题</AppText>
          <ChevronRight size={14} color={colors.primary} />
        </View>
      </View>
      <AppText numberOfLines={2} style={styles.linkedTitle}>{question.title}</AppText>
      {snippet ? <AppText numberOfLines={2} style={styles.linkedSnippet}>{snippet}</AppText> : null}
      {metaPills.length > 0 ? (
        <View style={styles.linkedMetaRow}>
          {metaPills.map((pill) => (
            <View key={pill} style={styles.linkedMetaPill}>
              <AppText style={styles.linkedMetaText}>{pill}</AppText>
            </View>
          ))}
        </View>
      ) : null}
    </Pressable>
  );
}

function shouldShowTimestamp(prevIso: string | undefined, currentIso: string): boolean {
  if (!prevIso) return true;
  if (teachingTimeLabel(prevIso) !== teachingTimeLabel(currentIso)) return true;
  const prevMs = Date.parse(prevIso);
  const currMs = Date.parse(currentIso);
  if (Number.isFinite(prevMs) && Number.isFinite(currMs) && currMs - prevMs >= FIVE_MINUTES_MS) return true;
  return false;
}

export function TeachingQuestions({ dashboard, onBack, onRefresh }: { dashboard: TeachingDashboard; onBack: () => void; onRefresh: () => Promise<void> }) {
  const insets = useSafeAreaInsets();
  const [selected, setSelected] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [history, setHistory] = useState(false);
  const [questionSheetOpen, setQuestionSheetOpen] = useState(false);
  const [chatScrolled, setChatScrolled] = useState(false);
  const [onlyPending, setOnlyPending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const id = useRef(Crypto.randomUUID());
  const chatScrollRef = useRef<ScrollView>(null);
  const previousThread = useRef<{ id?: string; count: number }>({ count: 0 });

  const teacher = dashboard.profile?.role === 'teacher';
  const relationIds = dashboard.relations.map(r => r.studentId);
  const allQuestions = dashboard.items.filter(row => row.kind === 'question' && row.status !== 'void');
  const items = allQuestions.filter(row => !onlyPending || row.status === 'pending').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const current = dashboard.items.find(row => row.kind === 'question' && row.id === selected);
  useTeachingRead(!creating ? current : undefined);

  const name = (userId: string) => dashboard.profile?.userId === userId
    ? dashboard.profile.name
    : dashboard.relations.find(r => teacher ? r.studentId === userId : r.teacherId === userId)?.name;

  const back = useLocalBack(
    Boolean(questionSheetOpen || creating || current),
    () => {
      if (questionSheetOpen) setQuestionSheetOpen(false);
      else if (creating) setCreating(false);
      else if (current) { setSelected(undefined); setChatScrolled(false); }
      else onBack();
    },
    questionSheetOpen ? 'question-sheet' : creating ? 'create' : current?.id,
  );

  const currentMessages = current?.data.messages ?? [];
  const currentMessageCount = currentMessages.length;

  useEffect(() => {
    setQuestionSheetOpen(false);
    setChatScrolled(false);
  }, [current?.id]);

  useEffect(() => {
    const previous = previousThread.current;
    previousThread.current = { id: current?.id, count: currentMessageCount };
    if (!current?.id || previous.id !== current.id || currentMessageCount <= previous.count) return;
    const frame = requestAnimationFrame(() => chatScrollRef.current?.scrollToEnd({ animated: true }));
    return () => cancelAnimationFrame(frame);
  }, [current?.id, currentMessageCount]);

  const editMessage = (itemId: string, entry: NonNullable<TeachingItem['data']['messages']>[number]) => async (text: string) => {
    await collaborationRequest(`/items/${itemId}/edit`, { method: 'POST', body: { kind: 'message', message: { id: entry.id, text, mediaIds: entry.mediaIds } } });
    await onRefresh();
  };

  async function refreshList() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } catch (error) {
      Alert.alert('未能刷新', error instanceof Error ? error.message : '请稍后重试。');
    } finally {
      setRefreshing(false);
    }
  }

  const handleChatScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = event.nativeEvent.contentOffset.y > 4;
    setChatScrolled((prev) => (prev === next ? prev : next));
  };

  if (creating) {
    return (
      <Screen
        scroll
        keyboard
        header={<TopBar title="提问" onBack={back} />}
        contentStyle={styles.page}
      >
        {dashboard.relations.length ? (
          <View style={styles.createCard}>
            <View style={styles.recipientRow}>
              <AvatarBadge name={dashboard.relations[0]!.name} color={colors.primary} size={32} />
              <AppText style={styles.recipientText}>接收老师：{dashboard.relations[0]!.name}</AppText>
            </View>
            <AudioMessageComposer
              surface="inset"
              label="发送提问"
              placeholder="写下你的问题，也可以录一段语音…"
              onSubmit={async (text, mediaIds) => {
                const assertOwner = captureCollaborationOwner(); assertOwner();
                const item = await collaborationRequest<TeachingItem>('/questions', {
                  method: 'POST',
                  body: { id: id.current, teacherId: dashboard.relations[0]!.teacherId, message: { id: id.current, text, mediaIds } },
                });
                assertOwner(); await onRefresh(); assertOwner();
                setSelected(item.id); setCreating(false); id.current = Crypto.randomUUID();
              }}
            />
          </View>
        ) : <TeachingEmptyState title="尚未分配教师，请联系管理员" icon={MessageCircle} />}
      </Screen>
    );
  }

  if (current) {
    const counterparty = name(teacher ? current.studentId : current.teacherId);
    const hasLinkedQuestion = Boolean(current.data.question);
    return (
      <Screen
        keyboard
        contentStyle={styles.chatScreen}
        header={
          <TopBar
            title={counterparty || '答疑详情'}
            onBack={back}
            actionWidth={76}
            right={<QuestionStatus status={current.status} />}
          />
        }
      >
        <View style={[styles.topHairline, chatScrolled && styles.topHairlineVisible]} />
        <ScrollView
          ref={chatScrollRef}
          style={styles.chatScroll}
          contentContainerStyle={styles.chatScrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          onScroll={handleChatScroll}
          scrollEventThrottle={32}
        >
          <View style={styles.chatInner}>
            {current.data.question ? (
              <LinkedQuestionCard question={current.data.question} onPress={() => setQuestionSheetOpen(true)} />
            ) : (
              <View style={styles.directTopicPill}>
                <AppText numberOfLines={2} style={styles.directTopicText}>{current.title}</AppText>
              </View>
            )}

            <View style={styles.thread}>
              {currentMessages.map((message, index) => {
                const prev = currentMessages[index - 1];
                const next = currentMessages[index + 1];
                const isMe = message.by === dashboard.profile?.userId;
                const sameAsPrev = Boolean(prev && prev.by === message.by);
                const isLastOfGroup = !next || next.by !== message.by;
                const showStamp = shouldShowTimestamp(prev?.createdAt, message.createdAt);
                const addTurnGap = !sameAsPrev && !showStamp;

                return (
                  <View key={message.id} style={[styles.messageSlot, addTurnGap && styles.turnGap]}>
                    {showStamp ? (
                      <AppText style={styles.chatStamp}>{teachingTimeLabel(message.createdAt)}</AppText>
                    ) : null}
                    <TeachingMessageEntry
                      variant="chat"
                      value={message}
                      author={name(message.by)}
                      isMe={isMe}
                      isLastOfGroup={isLastOfGroup}
                      showAuthor={!sameAsPrev}
                      onEdit={isMe ? editMessage(current.id, message) : undefined}
                    />
                  </View>
                );
              })}
            </View>

            {current.data.history?.length ? (
              <View style={styles.historyWrap}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: history }}
                  onPress={() => setHistory(v => !v)}
                  style={({ pressed }) => [styles.historyToggle, pressed && styles.pressed]}
                >
                  <History size={14} color="#6E6E73" />
                  <AppText style={styles.historyToggleText}>
                    {history ? '收起修改记录' : `修改记录（${current.data.history.length}）`}
                  </AppText>
                  {history ? <ChevronDown size={14} color="#8E8E93" /> : <ChevronRight size={14} color="#8E8E93" />}
                </Pressable>
                {history ? (
                  <View style={styles.historyCard}>
                    {[...current.data.history].reverse().map((h, n) => (
                      <View key={`${h.at}:${n}`} style={[styles.historyEntry, n > 0 && styles.historyEntryDivider]}>
                        <AppText style={styles.historyMeta}>{name(h.by)} · {teachingTimeLabel(h.at)}</AppText>
                        {(h.data as TeachingItem['data']).messages?.filter(m => m.by === h.by).map(m => (
                          <TeachingMessageEntry key={m.id} value={m} author={name(m.by)} tone="card" />
                        ))}
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        </ScrollView>

        <View style={[styles.composerDock, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <View style={styles.composerDockInner}>
            <AudioMessageComposer
              variant="docked"
              label={teacher ? '发送回复' : '发送追问'}
              placeholder={teacher ? '回复学生，也可以录一段语音…' : '继续追问，也可以录一段语音…'}
              onSubmit={async (text, mediaIds) => {
                const assertOwner = captureCollaborationOwner();
                if (!teacher && hasLinkedQuestion) {
                  await flushStudentRecordings(true);
                  let ready = false;
                  for (let batch = 0; batch < 100; batch += 1) {
                    assertOwner();
                    const result = await runLearningSync(dashboard.profile!.userId);
                    assertOwner();
                    if (result.lastError) throw new Error('学习状态同步失败');
                    if (!result.pendingCount) { ready = true; break; }
                  }
                  if (!ready) throw new Error('学习状态尚未同步');
                }
                assertOwner();
                await collaborationRequest(`/items/${current.id}/messages`, {
                  method: 'POST',
                  body: { id: id.current, text, mediaIds },
                });
                await onRefresh();
                id.current = Crypto.randomUUID();
              }}
            />
          </View>
        </View>

        {current.data.question ? (
          <BottomSheet
            visible={questionSheetOpen}
            onClose={() => setQuestionSheetOpen(false)}
            accessibilityLabel="关联原题与学习状态"
            dismissOnHandleDrag
          >
            <View style={styles.sheetHeader}>
              <AppText variant="cardTitle">关联原题与学习状态</AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="关闭原题"
                hitSlop={8}
                onPress={() => setQuestionSheetOpen(false)}
                style={({ pressed }) => [styles.sheetClose, pressed && styles.pressed]}
              >
                <X size={16} color="#6E6E73" />
              </Pressable>
            </View>
            <SharedQuestionView question={current.data.question} studentId={current.studentId} />
          </BottomSheet>
        ) : null}
      </Screen>
    );
  }

  const refreshButton = (
    <Pressable
      accessibilityLabel="刷新"
      accessibilityRole="button"
      accessibilityState={{ disabled: refreshing }}
      disabled={refreshing}
      hitSlop={6}
      onPress={() => { void refreshList(); }}
      style={({ pressed }) => [styles.iconAction, (pressed || refreshing) ? styles.pressed : null]}
    >
      <GlassSurface />
      <RefreshCw color={colors.foreground} size={17} strokeWidth={2} />
    </Pressable>
  );

  const topRight = (
    <View style={styles.topActions}>
      {refreshButton}
      {!teacher ? (
        <Button
          size="sm"
          variant="tinted"
          leading={<Plus size={15} color={colors.primary} />}
          onPress={() => { id.current = Crypto.randomUUID(); setCreating(true); }}
        >
          提问
        </Button>
      ) : null}
    </View>
  );

  return (
    <Screen
      scroll
      keyboard
      scrollProps={{ refreshControl: <RefreshControl refreshing={refreshing} onRefresh={() => { void refreshList(); }} /> }}
      header={
        <TopBar
          title={teacher ? '答疑待办' : '我的提问'}
          onBack={back}
          actionWidth={teacher ? 44 : 128}
          right={topRight}
        />
      }
      contentStyle={styles.page}
    >
      <View style={styles.segmentsWrap}>
        <TeachingSegments
          choices={[
            { label: '全部', value: '', count: allQuestions.length },
            { label: '待回答', value: 'pending', count: allQuestions.filter(q => q.status === 'pending').length },
          ]}
          selected={onlyPending ? 'pending' : ''}
          onSelect={value => setOnlyPending(value === 'pending')}
        />
      </View>
      {items.length ? (
        <TeachingGroup heading={onlyPending ? '待回答问题' : teacher ? '全部答疑待办' : '我的全部提问'} summary={`${items.length} 条`}>
          {items.map((item, index) => {
            const studentName = name(item.studentId) ?? '学生';
            const lastMessage = item.data.messages?.at(-1);
            const snippet = lastMessage?.text || (lastMessage?.mediaIds.length ? '语音消息' : '');
            return (
              <TeachingRow
                key={item.id}
                first={!index}
                title={item.title}
                lead={teacher ? <AvatarBadge name={studentName} color={studentColor(item.studentId, relationIds)} /> : undefined}
                detail={[teacher ? studentName : '', item.data.question ? '原题答疑' : '', teachingTimeLabel(item.updatedAt), snippet].filter(Boolean).join(' · ')}
                unread={item.unread}
                status={<QuestionStatus status={item.status} />}
                onPress={() => { id.current = Crypto.randomUUID(); setSelected(item.id); setHistory(false); }}
              />
            );
          })}
        </TeachingGroup>
      ) : (
        <TeachingEmptyState
          title={onlyPending ? '暂无待回答问题' : teacher ? '暂无答疑待办' : '暂无提问'}
          description={onlyPending ? '当前没有待回复的提问，可切换到「全部」查看历史记录。' : teacher ? '学生发起新提问后会显示在这里。' : '点击右上角「提问」，或在做题页发起原题答疑。'}
          icon={MessageCircle}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: teachingStyles.page,
  topActions: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  iconAction: { ...glassShell, alignItems: 'center', height: 36, justifyContent: 'center', width: 36 },
  pressed: { opacity: 0.72 },
  segmentsWrap: { alignSelf: 'center', maxWidth: 380, width: '100%' },

  avatar: { alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  avatarText: { fontWeight: '700' },

  createCard: {
    backgroundColor: '#F5F5F7',
    borderRadius: 20,
    padding: 16,
    gap: 14,
  },
  recipientRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  recipientText: { fontSize: 14, lineHeight: 19, fontWeight: '500', color: '#6E6E73' },

  chatScreen: { paddingHorizontal: 0 },
  topHairline: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'transparent',
  },
  topHairlineVisible: {
    backgroundColor: 'rgba(60, 60, 67, 0.12)',
  },
  chatScroll: { flex: 1 },
  chatScrollContent: {
    flexGrow: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 20,
  },
  chatInner: {
    width: '100%',
    maxWidth: 700,
    alignSelf: 'center',
    gap: 8,
  },

  linkedCard: {
    backgroundColor: '#F5F5F7',
    borderRadius: 18,
    paddingHorizontal: 15,
    paddingVertical: 13,
    gap: 7,
    marginBottom: 6,
  },
  linkedCardPressed: { backgroundColor: '#ECECEF' },
  linkedTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  linkedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
  },
  linkedBadgeText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: colors.primary,
  },
  linkedGo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
    flexShrink: 0,
  },
  linkedGoText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: colors.primary,
  },
  linkedTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    color: colors.foreground,
  },
  linkedSnippet: {
    fontSize: 13,
    lineHeight: 19,
    color: '#6E6E73',
  },
  linkedMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 1,
  },
  linkedMetaPill: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  linkedMetaText: {
    fontSize: 11.5,
    lineHeight: 15,
    color: '#6E6E73',
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },

  directTopicPill: {
    alignSelf: 'center',
    backgroundColor: '#F5F5F7',
    borderRadius: radii.full,
    paddingHorizontal: 13,
    paddingVertical: 5,
    maxWidth: '90%',
    marginBottom: 2,
  },
  directTopicText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: '#6E6E73',
    textAlign: 'center',
  },

  thread: { gap: 4 },
  messageSlot: { gap: 4 },
  turnGap: { marginTop: 10 },
  chatStamp: {
    textAlign: 'center',
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: '500',
    color: '#8E8E93',
    paddingTop: 10,
    paddingBottom: 4,
    fontVariant: ['tabular-nums'],
  },

  historyWrap: { marginTop: 12, gap: 10 },
  historyToggle: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F5F5F7',
    borderRadius: radii.full,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  historyToggleText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: '#6E6E73',
    fontVariant: ['tabular-nums'],
  },
  historyCard: {
    backgroundColor: '#F5F5F7',
    borderRadius: 18,
    padding: 14,
    gap: 12,
  },
  historyEntry: { gap: 8 },
  historyEntryDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(60, 60, 67, 0.12)',
    paddingTop: 12,
  },
  historyMeta: {
    fontSize: 12,
    lineHeight: 16,
    color: '#8E8E93',
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },

  composerDock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(60, 60, 67, 0.12)',
    backgroundColor: Platform.OS === 'web' ? 'rgba(255, 255, 255, 0.94)' : '#FFFFFF',
    paddingTop: 8,
    paddingHorizontal: 14,
    ...Platform.select({ web: { backdropFilter: 'blur(22px) saturate(180%)' } as ViewStyle }),
  },
  composerDockInner: {
    width: '100%',
    maxWidth: 700,
    alignSelf: 'center',
  },

  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: spacing[3],
  },
  sheetClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(118, 118, 128, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
