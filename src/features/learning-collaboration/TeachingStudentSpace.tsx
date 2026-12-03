import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import type { CollaborationQuestion, TeachingDashboard } from '@icao/contracts/learning-collaboration';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen } from '@/components/ui';
import { ChevronRight, BookOpen, RefreshCw } from '@/components/ui/icons';
import { colors, spacing } from '@/theme';
import { collaborationRequest } from './client';
import { SharedQuestionView } from './SharedQuestionView';
import { TeachingEmptyState } from './TeachingEmptyState';
const banks = [['listening', '听力'], ['sentences900', '九百句'], ['radiotelephony', '陆空通话'], ['storytelling', '故事复述'], ['opi', 'OPI']] as const;
type SpacePage = { questions: CollaborationQuestion[]; total: number; nextOffset: number | null; syncedAt: string };
export function TeachingStudentSpace({ dashboard, studentId, onBack, onRefresh }: { dashboard: TeachingDashboard; studentId: string; onBack: () => void; onRefresh: () => Promise<void> }) {
  const [bankId, setBankId] = useState<string>(); const [page, setPage] = useState<SpacePage>(); const [question, setQuestion] = useState<CollaborationQuestion>();
  const [offset, setOffset] = useState(0); const [busy, setBusy] = useState(false); const [failed, setFailed] = useState(false); const [retry, setRetry] = useState(0);
  const relation = dashboard.relations.find(row => row.studentId === studentId);
  useEffect(() => { if (!bankId) return; let active = true; setBusy(true); setFailed(false); void collaborationRequest<SpacePage>(`/space/${encodeURIComponent(studentId)}?bankId=${bankId}&offset=${offset}`).then(result => { if (active) setPage(result); }).catch(() => { if (active) setFailed(true); }).finally(() => { if (active) setBusy(false); }); return () => { active = false; }; }, [bankId, offset, studentId, retry]);
  const back = () => { if (question) setQuestion(undefined); else if (bankId) { setBankId(undefined); setPage(undefined); setOffset(0); } else onBack(); };
  return <Screen scroll header={<TopBar title={question ? '学生学习状态' : '学生学习空间'} onBack={back} />} contentStyle={styles.page}>
    <View style={styles.page}><AppText variant="sectionTitle">{relation?.name ?? '学生'}{bankId ? ` · ${banks.find(row => row[0] === bankId)?.[1]}` : ''}</AppText></View>
    {!relation?.sharedAt ? <TeachingEmptyState title="学生尚未共享学习" icon={BookOpen} actionLabel="刷新" onAction={() => { void onRefresh().catch(error => Alert.alert('未能刷新', error instanceof Error ? error.message : '请稍后重试')); }} /> : question ? <SharedQuestionView question={question} studentId={studentId} /> : !bankId ? banks.map(([id, title]) => <Pressable key={id} accessibilityRole="button" onPress={() => { setPage(undefined); setBankId(id); }}><Card style={styles.row}><AppText variant="cardTitle">{title}</AppText><ChevronRight size={20} color={colors.mutedForeground} /></Card></Pressable>) : busy ? <ActivityIndicator color={colors.primary} /> : failed ? <TeachingEmptyState title="暂时无法加载" icon={RefreshCw} actionLabel="重试" onAction={() => setRetry(n => n + 1)} /> : page ? <>
      <AppText variant="caption">共 {page.total} 题 · 同步于 {new Date(page.syncedAt).toLocaleString('zh-CN')}</AppText>
      {!page.questions.length ? <TeachingEmptyState title="暂无学习记录" icon={BookOpen} /> : null}{page.questions.map((item, index) => <Pressable key={`${item.bankId}:${item.cardId}`} accessibilityRole="button" onPress={() => setQuestion(item)}><Card style={styles.row}><View style={styles.copy}><AppText variant="cardTitle">{offset + index + 1}. {item.title}</AppText><AppText variant="caption" numberOfLines={2}>{item.audioText || item.referenceText || '查看题目材料'}</AppText><AppText variant="caption" color={colors.mutedForeground}>{item.selectedChoiceIndex !== undefined ? `已选 ${String.fromCharCode(65 + item.selectedChoiceIndex)}` : item.answerText || item.recordingIds.length ? '已作答' : item.learningState?.completed ? '已学' : item.learningState?.visited ? '已浏览' : '未学'} · {item.tags.length} 个标签 · {item.highlights.length} 处高亮</AppText></View><ChevronRight size={18} color={colors.mutedForeground} /></Card></Pressable>)}
      {page.total > 100 ? <View style={styles.row}><Button variant="outline" disabled={offset === 0} onPress={() => setOffset(Math.max(0, offset - 100))}>上一页</Button><Button variant="outline" disabled={page.nextOffset === null || page.nextOffset === undefined} onPress={() => setOffset(page.nextOffset ?? 0)}>下一页</Button></View> : null}
    </> : null}
  </Screen>;
}
const styles = StyleSheet.create({ page: { gap: spacing[4], paddingVertical: spacing[3] }, row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] }, copy: { flex: 1, gap: spacing[2] } });
