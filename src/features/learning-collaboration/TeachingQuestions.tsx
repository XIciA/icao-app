import { useLocalBack } from '@/components/navigation/useLocalBack';
import { TeachingGroup, TeachingRow, TeachingSegments, teachingStyles } from './TeachingControls';
import { teachingTimeLabel, type TeachingDashboard, type TeachingItem } from '@icao/contracts/learning-collaboration';
import { useRef, useState } from 'react';
import { Alert, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen } from '@/components/ui';
import { MessageCircle, Plus, RefreshCw } from '@/components/ui/icons';
import { GlassSurface, glassShell } from '@/components/visual/GlassSurface';
import { runLearningSync } from '@/features/sync/learning-sync.native';
import { colors, spacing } from '@/theme';
import { collaborationRequest, captureCollaborationOwner } from './client';
import { flushStudentRecordings } from './recording-archive';
import { SharedQuestionView } from './SharedQuestionView';
import { AudioMessageComposer } from './AudioMessageComposer';
import { TeachingMessageEntry } from './TeachingMessageEntry';
import { TeachingEmptyState } from './TeachingEmptyState';
import { TeachingStatus } from './TeachingStatus';
import { useTeachingRead } from './TeachingUnread';

function QuestionStatus({ status }: { status: string }) {
  const answered = status === 'replied' || status === 'completed';
  return <TeachingStatus label={answered ? '已完成' : '待回答'} tone={answered ? 'completed' : 'pending'} />;
}

export function TeachingQuestions({ dashboard, onBack, onRefresh }: { dashboard: TeachingDashboard; onBack: () => void; onRefresh: () => Promise<void> }) {
  const [selected, setSelected] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [history, setHistory] = useState(false);
  const [onlyPending, setOnlyPending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const id = useRef(Crypto.randomUUID());
  const teacher = dashboard.profile?.role === 'teacher';
  const allQuestions = dashboard.items.filter(row => row.kind === 'question' && row.status !== 'void');
  const items = allQuestions.filter(row => !onlyPending || row.status === 'pending').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const current = dashboard.items.find(row => row.kind === 'question' && row.id === selected);
  useTeachingRead(!creating ? current : undefined);
  const name = (userId: string) => dashboard.profile?.userId === userId ? dashboard.profile.name : dashboard.relations.find(r => teacher ? r.studentId === userId : r.teacherId === userId)?.name;
  const back = useLocalBack(Boolean(creating || current), () => creating ? setCreating(false) : current ? setSelected(undefined) : onBack(), creating ? 'create' : current?.id);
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

  const listView = !current && !creating;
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
  const topRight = listView ? (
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
  ) : undefined;

  return (
    <Screen
      canvas={creating || current ? colors.grouped : undefined}
      scroll
      keyboard
      scrollProps={listView ? { refreshControl: <RefreshControl refreshing={refreshing} onRefresh={() => { void refreshList(); }} /> } : undefined}
      header={
        <TopBar
          title={creating ? '提问' : current ? '答疑详情' : teacher ? '答疑待办' : '我的提问'}
          onBack={back}
          actionWidth={listView ? (teacher ? 44 : 128) : undefined}
          right={topRight}
        />
      }
      contentStyle={styles.page}
    >
      {creating ? dashboard.relations.length ? (
        <Card style={styles.surfaceCard}>
          <AppText variant="caption" color={colors.mutedForeground}>接收老师：{dashboard.relations[0]!.name}</AppText>
          <AudioMessageComposer
            label="发送提问"
            placeholder="写下你的问题，也可以录一段语音…"
            onSubmit={async (text, mediaIds) => {
              const assertOwner = captureCollaborationOwner(); assertOwner();
              const item = await collaborationRequest<TeachingItem>('/questions', { method: 'POST', body: { id: id.current, teacherId: dashboard.relations[0]!.teacherId, message: { id: id.current, text, mediaIds } } });
              assertOwner(); await onRefresh(); assertOwner();
              setSelected(item.id); setCreating(false); id.current = Crypto.randomUUID();
            }}
          />
        </Card>
      ) : <TeachingEmptyState title="尚未分配教师，请联系管理员" icon={MessageCircle} /> : current ? (
        <>
          <View style={styles.row}>
            <View style={styles.copy}>
              <AppText variant="sectionTitle">{current.title}</AppText>
              <AppText variant="caption" color={colors.mutedForeground}>{name(teacher ? current.studentId : current.teacherId)}</AppText>
            </View>
            <QuestionStatus status={current.status} />
          </View>
          {current.data.question ? <SharedQuestionView question={current.data.question} studentId={current.studentId} /> : null}
          <Card style={styles.surfaceCard}>
            <AppText variant="cardTitle">答疑记录</AppText>
            {current.data.messages?.map(message => (
              <View key={message.id} style={styles.message}>
                <TeachingMessageEntry value={message} author={name(message.by)} onEdit={message.by === dashboard.profile?.userId ? editMessage(current.id, message) : undefined} />
              </View>
            ))}
            {current.data.history?.length ? (
              <>
                <Button size="sm" variant="outline" style={styles.action} onPress={() => setHistory(v => !v)}>
                  {history ? '收起修改记录' : `修改记录（${current.data.history.length}）`}
                </Button>
                {history ? [...current.data.history].reverse().map((h, n) => (
                  <View key={`${h.at}:${n}`} style={styles.message}>
                    <AppText variant="caption" color={colors.mutedForeground}>{name(h.by)} · {teachingTimeLabel(h.at)}</AppText>
                    {(h.data as TeachingItem['data']).messages?.filter(m => m.by === h.by).map(m => <TeachingMessageEntry key={m.id} value={m} author={name(m.by)} />)}
                  </View>
                )) : null}
              </>
            ) : null}
            <View style={styles.composer}>
              <AppText variant="cardTitle">{teacher ? '回复学生' : '继续提问'}</AppText>
              <AudioMessageComposer
                label={teacher ? '发送回复' : '发送追问'}
                onSubmit={async (text, mediaIds) => {
                  const assertOwner = captureCollaborationOwner();
                  if (!teacher && current.data.question) {
                    await flushStudentRecordings(true);
                    let ready = false;
                    for (let batch = 0; batch < 100; batch += 1) { assertOwner(); const result = await runLearningSync(dashboard.profile!.userId); assertOwner(); if (result.lastError) throw new Error('学习状态同步失败'); if (!result.pendingCount) { ready = true; break; } }
                    if (!ready) throw new Error('学习状态尚未同步');
                  }
                  assertOwner();
                  await collaborationRequest(`/items/${current.id}/messages`, { method: 'POST', body: { id: id.current, text, mediaIds } });
                  await onRefresh(); id.current = Crypto.randomUUID();
                }}
              />
            </View>
          </Card>
        </>
      ) : (
        <>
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
              {items.map((item, index) => (
                <TeachingRow
                  key={item.id}
                  first={!index}
                  title={item.title}
                  detail={[teacher ? name(item.studentId) ?? '学生' : '', teachingTimeLabel(item.updatedAt), item.data.messages?.at(-1)?.text || (item.data.messages?.length ? '语音消息' : '')].filter(Boolean).join(' · ')}
                  unread={item.unread}
                  status={<QuestionStatus status={item.status} />}
                  onPress={() => { id.current = Crypto.randomUUID(); setSelected(item.id); setHistory(false); }}
                />
              ))}
            </TeachingGroup>
          ) : (
            <TeachingEmptyState
              title={onlyPending ? '暂无待回答问题' : teacher ? '暂无答疑待办' : '暂无提问'}
              description={onlyPending ? '当前没有待回复的提问，可切换到「全部」查看历史记录。' : teacher ? '学生发起新提问后会显示在这里。' : '点击右上角「提问」，或在做题页发起原题答疑。'}
              icon={MessageCircle}
            />
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: teachingStyles.page,
  surfaceCard: { backgroundColor: colors.card, borderRadius: 20, gap: 14, padding: 16 },
  topActions: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  iconAction: { ...glassShell, alignItems: 'center', height: 36, justifyContent: 'center', width: 36 },
  pressed: { opacity: 0.72 },
  segmentsWrap: { alignSelf: 'center', maxWidth: 380, width: '100%' },
  row: { flexDirection: 'row', gap: spacing[3], alignItems: 'center' },
  copy: { flex: 1, gap: spacing[1] },
  message: { paddingVertical: spacing[3], borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  composer: { gap: spacing[3], paddingTop: spacing[3] },
  action: { alignSelf: 'flex-start' },
});
