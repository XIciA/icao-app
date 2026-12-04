import { TeachingStatus } from './TeachingStatus';
import { useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { TeachingDashboard } from '@icao/contracts/learning-collaboration';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen } from '@/components/ui';
import { ChevronRight, MessageCircle } from '@/components/ui/icons';
import { runLearningSync } from '@/features/sync/learning-sync.native';
import { colors, spacing } from '@/theme';
import { collaborationRequest, captureCollaborationOwner } from './client';
import { flushStudentRecordings } from './recording-archive';
import { SharedQuestionView } from './SharedQuestionView';
import { AudioMessageComposer } from './AudioMessageComposer';
import { MediaAttachment } from './MediaAttachment';
import { TeachingEmptyState } from './TeachingEmptyState';
export function TeachingQuestions({ dashboard, onBack, onRefresh }: { dashboard: TeachingDashboard; onBack: () => void; onRefresh: () => Promise<void> }) {
  const [selected, setSelected] = useState<string>(); const [onlyPending, setOnlyPending] = useState(false); const id = useRef(Crypto.randomUUID());
  const teacher = dashboard.profile?.role === 'teacher';
  const items = dashboard.items.filter(row => row.kind === 'question' && (!onlyPending || row.status === 'pending')).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const current = dashboard.items.find(row => row.kind === 'question' && row.id === selected);
  return <Screen scroll keyboard header={<TopBar title={current ? '答疑详情' : teacher ? '答疑待办' : '我的提问'} onBack={() => current ? setSelected(undefined) : onBack()} />} contentStyle={styles.page}>
    {current ? <>
      <View style={styles.row}><View style={styles.copy}><AppText variant="sectionTitle">{current.title}</AppText><AppText color={colors.mutedForeground}>{dashboard.relations.find(row => teacher ? row.studentId === current.studentId : row.teacherId === current.teacherId)?.name ?? ''}</AppText></View><TeachingStatus label={current.status === 'replied' ? '已完成' : '待回答'} tone={current.status === 'replied' ? 'completed' : 'pending'} /></View>
      {current.data.question ? <SharedQuestionView question={current.data.question} studentId={current.studentId} /> : null}
      <Card style={styles.page}><AppText variant="cardTitle">答疑记录</AppText>{current.data.messages?.map(message => <View key={message.id} style={styles.message}><AppText variant="caption" color={colors.mutedForeground}>{message.role === 'teacher' ? '老师' : '学生'} · {new Date(message.createdAt).toLocaleString('zh-CN')}</AppText>{message.text ? <AppText selectable>{message.text}</AppText> : null}{message.mediaIds.map(mediaId => <MediaAttachment key={mediaId} id={mediaId} />)}</View>)}<View style={styles.composer}><AppText variant="cardTitle">{teacher ? '回复学生' : '继续提问'}</AppText><AudioMessageComposer label={teacher ? '发送回复' : '发送追问'} onSubmit={async (text, mediaIds) => {
        const assertOwner = captureCollaborationOwner();
        if (!teacher) {
          await flushStudentRecordings(true);
          let ready = false;
          for (let batch = 0; batch < 100; batch += 1) { assertOwner(); const result = await runLearningSync(dashboard.profile!.userId); assertOwner(); if (result.lastError) throw new Error('学习状态同步失败'); if (!result.pendingCount) { ready = true; break; } }
          if (!ready) throw new Error('学习状态尚未同步');
        }
        assertOwner();
        await collaborationRequest(`/items/${current.id}/messages`, { method: 'POST', body: { id: id.current, text, mediaIds } });
        await onRefresh(); id.current = Crypto.randomUUID();
      }} /></View></Card>
    </> : <><View style={styles.row}><Button size="sm" variant={!onlyPending ? 'primary' : 'outline'} onPress={() => setOnlyPending(false)}>全部</Button><Button size="sm" variant={onlyPending ? 'primary' : 'outline'} onPress={() => setOnlyPending(true)}>待回答</Button><Button size="sm" variant="ghost" onPress={() => { void onRefresh().catch(error => Alert.alert('未能刷新', error instanceof Error ? error.message : '请稍后重试。')); }}>刷新</Button></View>{items.length ? items.map(item => <Pressable key={item.id} accessibilityRole="button" onPress={() => { id.current = Crypto.randomUUID(); setSelected(item.id); }}><Card style={styles.row}><View style={styles.copy}><AppText variant="cardTitle">{item.title}</AppText><AppText variant="caption" numberOfLines={2}>{item.data.messages?.at(-1)?.text || '语音提问／回复'}</AppText><AppText variant="caption" color={colors.mutedForeground}>{new Date(item.updatedAt).toLocaleDateString('zh-CN')}</AppText></View><TeachingStatus label={item.status === 'replied' ? '已完成' : '待回答'} tone={item.status === 'replied' ? 'completed' : 'pending'} /><ChevronRight size={18} color={colors.mutedForeground} /></Card></Pressable>) : <TeachingEmptyState title={onlyPending ? '暂无待答疑问题' : '暂无提问'} icon={MessageCircle} />}</>}
  </Screen>;
}
const styles = StyleSheet.create({ composer: { gap: spacing[3], paddingTop: spacing[3] }, page: { gap: spacing[4], paddingVertical: spacing[3] }, row: { flexDirection: 'row', gap: spacing[3], alignItems: 'center', justifyContent: 'space-between' }, copy: { flex: 1, gap: spacing[2] }, message: { gap: spacing[2], paddingVertical: spacing[3], borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border } });
