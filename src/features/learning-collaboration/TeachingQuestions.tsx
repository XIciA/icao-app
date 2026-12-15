import { TeachingGroup, TeachingRow, TeachingSegments, teachingStyles } from './TeachingControls';
import { teachingTimeLabel, type TeachingDashboard, type TeachingItem } from '@icao/contracts/learning-collaboration';
import { useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen } from '@/components/ui';
import { MessageCircle, Plus } from '@/components/ui/icons';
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

export function TeachingQuestions({ dashboard, onBack, onRefresh }: { dashboard: TeachingDashboard; onBack: () => void; onRefresh: () => Promise<void> }) {
  const [selected, setSelected] = useState<string>(), [creating, setCreating] = useState(false), [history, setHistory] = useState(false);
  const [onlyPending, setOnlyPending] = useState(false);
  const id = useRef(Crypto.randomUUID());
  const teacher = dashboard.profile?.role === 'teacher';
  const allQuestions = dashboard.items.filter(row => row.kind === 'question' && row.status !== 'void');
  const items = allQuestions.filter(row => !onlyPending || row.status === 'pending').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const current = dashboard.items.find(row => row.kind === 'question' && row.id === selected);
  useTeachingRead(!creating ? current : undefined);
  const name = (userId: string) => dashboard.profile?.userId === userId ? dashboard.profile.name : dashboard.relations.find(r => teacher ? r.studentId === userId : r.teacherId === userId)?.name;
  const back = () => creating ? setCreating(false) : current ? setSelected(undefined) : onBack();
  const editMessage = (itemId: string, entry: NonNullable<TeachingItem['data']['messages']>[number]) => async (text: string) => {
    await collaborationRequest(`/items/${itemId}/edit`, { method: 'POST', body: { kind: 'message', message: { id: entry.id, text, mediaIds: entry.mediaIds } } });
    await onRefresh();
  };
  return <Screen scroll keyboard header={<TopBar title={creating ? '提问' : current ? '答疑详情' : teacher ? '答疑待办' : '我的提问'} onBack={back} actionWidth={!teacher && !current && !creating ? 88 : undefined} right={!teacher && !current && !creating ? <Button size="sm" leading={<Plus size={16} color={colors.primaryForeground} />} onPress={() => { id.current = Crypto.randomUUID(); setCreating(true); }}>提问</Button> : undefined} />} contentStyle={styles.page}>
    {creating ? dashboard.relations.length ? <Card style={styles.section}>
      <AppText variant="caption" color={colors.mutedForeground}>{dashboard.relations[0]!.name}</AppText>
      <AudioMessageComposer label="发送提问" placeholder="写下你的问题，也可以录一段语音…" onSubmit={async (text, mediaIds) => {
        const assertOwner = captureCollaborationOwner(); assertOwner();
        const item = await collaborationRequest<TeachingItem>('/questions', { method: 'POST', body: { id: id.current, teacherId: dashboard.relations[0]!.teacherId, message: { id: id.current, text, mediaIds } } });
        assertOwner(); await onRefresh(); assertOwner();
        setSelected(item.id); setCreating(false); id.current = Crypto.randomUUID();
      }} />
    </Card> : <TeachingEmptyState title="尚未分配教师，请联系管理员" icon={MessageCircle} /> : current ? <>
      <View style={styles.row}><View style={styles.copy}><AppText variant="sectionTitle">{current.title}</AppText><AppText variant="caption" color={colors.mutedForeground}>{name(teacher ? current.studentId : current.teacherId)}</AppText></View><TeachingStatus label={current.status === 'replied' ? '已完成' : '待回答'} tone={current.status === 'replied' ? 'completed' : 'pending'} /></View>
      {current.data.question ? <SharedQuestionView question={current.data.question} studentId={current.studentId} /> : null}
      <Card style={styles.section}>
        <AppText variant="cardTitle">答疑记录</AppText>
        {current.data.messages?.map(message => <View key={message.id} style={styles.message}><TeachingMessageEntry value={message} author={name(message.by)} onEdit={message.by === dashboard.profile?.userId ? editMessage(current.id, message) : undefined} /></View>)}
        {current.data.history?.length ? <><Button size="sm" variant="outline" style={styles.action} onPress={() => setHistory(v => !v)}>{history ? '收起修改记录' : `修改记录（${current.data.history.length}）`}</Button>{history ? [...current.data.history].reverse().map((h,n) => <View key={`${h.at}:${n}`} style={styles.message}><AppText variant="caption" color={colors.mutedForeground}>{name(h.by)} · {teachingTimeLabel(h.at)}</AppText>{(h.data as TeachingItem['data']).messages?.filter(m => m.by === h.by).map(m => <TeachingMessageEntry key={m.id} value={m} author={name(m.by)} />)}</View>) : null}</> : null}
        <View style={styles.composer}><AppText variant="cardTitle">{teacher ? '回复学生' : '继续提问'}</AppText><AudioMessageComposer label={teacher ? '发送回复' : '发送追问'} onSubmit={async (text, mediaIds) => {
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
        }} /></View>
      </Card>
    </> : <>
      <View style={styles.filters}>
        <View style={styles.spacer}>
          <TeachingSegments choices={[{ label: '全部', value: '', count: allQuestions.length }, { label: '待回答', value: 'pending', count: allQuestions.filter(q => q.status === 'pending').length }]}
            selected={onlyPending ? 'pending' : ''} onSelect={value => setOnlyPending(value === 'pending')}/>
        </View>
        <Button size="sm" variant="ghost" onPress={() => { void onRefresh().catch(error => Alert.alert('未能刷新', error instanceof Error ? error.message : '请稍后重试。')); }}>刷新</Button>
      </View>
      <TeachingGroup heading={onlyPending ? '待回答问题' : teacher ? '全部答疑待办' : '我的全部提问'} summary={`${items.length} 条`}>
        {items.length ? items.map((item, index) => <TeachingRow key={item.id} first={!index}
          title={item.title} detail={[teacher ? name(item.studentId) ?? '学生' : '', teachingTimeLabel(item.updatedAt), item.data.messages?.at(-1)?.text || (item.data.messages?.length ? '语音消息' : '')].filter(Boolean).join(' · ')}
          unread={item.unread} status={<TeachingStatus label={item.status === 'replied' ? '已完成' : '待回答'} tone={item.status === 'replied' ? 'completed' : 'pending'} />}
          onPress={() => { id.current = Crypto.randomUUID(); setSelected(item.id); setHistory(false); }}/>
        ) : <TeachingEmptyState embedded title={onlyPending ? '暂无待答疑问题' : '暂无提问'} icon={MessageCircle} />}
      </TeachingGroup>
    </>}
  </Screen>;
}
const styles = StyleSheet.create({
  page: teachingStyles.page, section: teachingStyles.section,
  row: { flexDirection: 'row', gap: spacing[3], alignItems: 'center' }, copy: { flex: 1, gap: spacing[2] },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2], alignItems: 'center' }, spacer: { flex: 1 },
  message: { paddingVertical: spacing[3], borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  composer: { gap: spacing[3], paddingTop: spacing[3] }, action: { alignSelf: 'flex-start' },
});
