import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import type { CollaborationQuestion, TeachingDashboard } from '@icao/contracts/learning-collaboration';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen } from '@/components/ui';
import { ChevronRight } from '@/components/ui/icons';
import { colors, spacing } from '@/theme';
import { collaborationRequest } from './client';
import { SharedQuestionView } from './SharedQuestionView';
const banks = [['listening', '听力'], ['sentences900', '九百句'], ['radiotelephony', '陆空通话'], ['storytelling', '故事复述'], ['opi', 'OPI']] as const;
type SpacePage = { questions: CollaborationQuestion[]; total: number; nextOffset: number | null; syncedAt: string };
export function TeachingStudentSpace({ dashboard, studentId, onBack, onRefresh }: { dashboard: TeachingDashboard; studentId: string; onBack: () => void; onRefresh: () => Promise<void> }) {
  const [bankId, setBankId] = useState<string>(); const [page, setPage] = useState<SpacePage>(); const [question, setQuestion] = useState<CollaborationQuestion>();
  const [offset, setOffset] = useState(0); const [busy, setBusy] = useState(false); const [failed, setFailed] = useState(false); const [retry, setRetry] = useState(0);
  const relation = dashboard.relations.find(row => row.studentId === studentId);
  useEffect(() => { if (!bankId) return; let active = true; setBusy(true); setFailed(false); void collaborationRequest<SpacePage>(`/space/${encodeURIComponent(studentId)}?bankId=${bankId}&offset=${offset}`).then(result => { if (active) setPage(result); }).catch(() => { if (active) setFailed(true); }).finally(() => { if (active) setBusy(false); }); return () => { active = false; }; }, [bankId, offset, studentId, retry]);
  const back = () => { if (question) setQuestion(undefined); else if (bankId) { setBankId(undefined); setPage(undefined); setOffset(0); } else onBack(); };
  return <Screen scroll header={<TopBar title={question ? '学生学习状态' : '学生学习空间'} onBack={back} />} contentStyle={styles.page}>
    <View style={styles.page}><AppText variant="sectionTitle">{relation?.name ?? '学生'}{bankId ? ` · ${banks.find(row => row[0] === bankId)?.[1]}` : ''}</AppText><AppText variant="caption" color={colors.mutedForeground}>以教师身份只读查看。这里展示学生主动同步的版本，不会实时读取未共享的变化。</AppText></View>
    {!relation?.sharedAt ? <Card style={styles.page}><AppText>学生尚未开启学习共享。关联后仍需学生首次主动同步。</AppText><Button variant="outline" onPress={() => { void onRefresh(); }}>刷新状态</Button></Card> : question ? <SharedQuestionView question={question} studentId={studentId} /> : !bankId ? banks.map(([id, title]) => <Pressable key={id} accessibilityRole="button" onPress={() => { setPage(undefined); setBankId(id); }}><Card style={styles.row}><AppText variant="cardTitle">{title}</AppText><ChevronRight size={20} color={colors.mutedForeground} /></Card></Pressable>) : busy ? <ActivityIndicator color={colors.primary} /> : failed ? <Card style={styles.page}><AppText>学习空间暂时无法加载，或学生已取消关联。</AppText><Button onPress={() => setRetry(n => n + 1)}>重新加载</Button></Card> : page ? <>
      <AppText variant="caption">共 {page.total} 题 · 同步于 {new Date(page.syncedAt).toLocaleString('zh-CN')}</AppText>
      {page.questions.map((item, index) => <Pressable key={`${item.bankId}:${item.cardId}`} accessibilityRole="button" onPress={() => setQuestion(item)}><Card style={styles.row}><View style={styles.copy}><AppText variant="cardTitle">{offset + index + 1}. {item.title}</AppText><AppText variant="caption" numberOfLines={2}>{item.audioText || item.referenceText || '查看题目材料'}</AppText><AppText variant="caption" color={colors.mutedForeground}>{item.selectedChoiceIndex !== undefined ? `已选 ${String.fromCharCode(65 + item.selectedChoiceIndex)}` : item.answerText || item.recordingIds.length ? '已作答' : item.learningState?.completed ? '已学' : item.learningState?.visited ? '已浏览' : '未学'} · {item.tags.length} 个标签 · {item.highlights.length} 处高亮</AppText></View><ChevronRight size={18} color={colors.mutedForeground} /></Card></Pressable>)}
      <View style={styles.row}><Button variant="outline" disabled={offset === 0} onPress={() => setOffset(Math.max(0, offset - 100))}>上一页</Button><Button variant="outline" disabled={page.nextOffset === null || page.nextOffset === undefined} onPress={() => setOffset(page.nextOffset ?? 0)}>下一页</Button></View>
    </> : null}
  </Screen>;
}
const styles = StyleSheet.create({ page: { gap: spacing[4], paddingVertical: spacing[3] }, row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] }, copy: { flex: 1, gap: spacing[2] } });
