import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, Image } from 'react-native';
import { ANNOTATION_PALETTE } from '@icao/contracts/annotation-management';
import type { CollaborationQuestion, CommunitySummary } from '@icao/contracts/learning-collaboration';
import { AppText, Card, Button } from '@/components/ui';
import { CommunityStatsPopover } from './CommunityStatsPopover';
import { sharedHighlightRuns } from './highlight-runs';
import { colors, radii, spacing } from '@/theme';
import { StudyAudioPlayer } from '@/features/question-bank/components/StudyAudioPlayer';
import { clientVisibleSignedResourceUrl, resolveSignedQuestionBankAsset } from '@/features/question-bank/platform/remote-resource-service.native';
import { collaborationRequest } from './client';
import { MediaAttachment } from './MediaAttachment';
export const toneColor = (tone: string) => ANNOTATION_PALETTE[tone as keyof typeof ANNOTATION_PALETTE] ?? colors.mutedForeground;
const colorNames: Record<string, string> = { green: '绿色', yellow: '黄色', red: '红色', blue: '蓝色', purple: '紫色', orange: '橙色', teal: '青绿色', pink: '粉色', indigo: '靛色', brown: '棕色', slate: '灰蓝色', cyan: '青色' };
export const toneName = (tone: string) => colorNames[tone] ?? tone;
type Mark = CollaborationQuestion['highlights'][number] & { count?: number };
export function HighlightedBlocks({ question, highlights, aggregate = false }: { question: Pick<CollaborationQuestion, 'audioText' | 'referenceText' | 'choices'>; highlights: Mark[] | CommunitySummary['highlights']; aggregate?: boolean }) {
  const [selected, setSelected] = useState<{ text: string; marks: Mark[] }>();
  const blocks = useMemo(() => [...(question.choices ?? []).map((text, index) => ({ id: `choice-${index}`, label: String.fromCharCode(65 + index), text })), { id: 'question', label: '音频原文', text: question.audioText }, { id: 'reference', label: '参考答案', text: question.referenceText }].filter(block => Boolean(block.text)), [question]);
  const rendered = useMemo(() => blocks.map(block => ({ ...block, runs: sharedHighlightRuns(block.text!, block.id, highlights) })), [blocks, highlights]);
  useEffect(() => { setSelected(undefined); }, [question.audioText, question.referenceText, question.choices, highlights]);
  const topCount = Math.max(0, ...selected?.marks.map(mark => mark.count ?? 1) ?? []);
  const tied = (selected?.marks.filter(mark => (mark.count ?? 1) === topCount).length ?? 0) > 1;
  return <View style={styles.blocks}>{rendered.map(block => {
    return <View key={block.id} style={styles.block}><AppText variant="caption" color={colors.mutedForeground}>{block.label}</AppText><Text selectable style={styles.prose}>{block.runs.map((run, index) => <Text key={index} accessibilityRole={aggregate && run.marks.length ? 'button' : undefined} accessibilityLabel={aggregate && run.marks.length ? `${run.text.trimEnd()}，查看高亮人数` : undefined} onPress={aggregate && run.marks.length ? () => setSelected({ text: run.text.trimEnd(), marks: run.marks }) : undefined} style={run.color ? { backgroundColor: `${toneColor(run.color)}55` } : undefined}>{run.text}</Text> )}</Text></View>;
  })}{selected && aggregate ? <CommunityStatsPopover title={selected.text} scope="本题 · 当前词的高亮人数" rows={selected.marks.map(mark => ({ key: mark.color, label: toneName(mark.color), count: mark.count ?? 1, color: toneColor(mark.color), leading: tied && (mark.count ?? 1) === topCount }))} onClose={() => setSelected(undefined)} /> : null}</View>;
}
export function SharedQuestionView({ question, studentId }: { question: CollaborationQuestion; studentId?: string }) {
  return <View style={styles.blocks}>
    <Card style={styles.blocks}><AppText variant="cardTitle">{question.title}</AppText><AppText variant="caption" color={colors.mutedForeground}>学习状态 · {new Date(question.updatedAt).toLocaleString('zh-CN')}</AppText>
      {question.tags.length ? <View style={styles.tags}>{question.tags.map((tag, i) => <View key={`${tag.color}:${i}`} style={[styles.tag, { backgroundColor: `${toneColor(tag.color)}22` }]}><View style={[styles.dot, { backgroundColor: toneColor(tag.color) }]} /><AppText variant="caption">{tag.label}</AppText></View>)}</View> : null}
      {question.audio ? <SharedResource question={question} studentId={studentId} path={question.audio} kind="audio" /> : null}
      {question.image ? <SharedResource question={question} studentId={studentId} path={question.image} kind="image" label={question.imageAlt} /> : null}
      {question.materials?.map((material, index) => <SharedResource key={`${material.image}:${index}`} question={question} studentId={studentId} path={material.image} kind="image" label={material.imageAlt} />)}
      <HighlightedBlocks question={question} highlights={question.highlights} />
      {Array.from(new Map(question.highlights.map(mark => [mark.color, mark])).values()).map(mark => <View key={mark.color} style={styles.row}><View style={[styles.dot, { backgroundColor: toneColor(mark.color) }]} /><AppText variant="caption">{mark.label || toneName(mark.color)}</AppText></View>)}
      {question.selectedChoiceIndex !== undefined ? <AppText>已选择 {String.fromCharCode(65 + question.selectedChoiceIndex)}{question.correctChoiceIndex !== undefined ? (question.correctChoiceIndex === question.selectedChoiceIndex ? ' · 回答正确' : ` · 正确答案 ${String.fromCharCode(65 + question.correctChoiceIndex)}`) : ''}</AppText> : null}
      {question.audioTextZh ? <AppText variant="caption">{question.audioTextZh}</AppText> : null}
      {question.referenceTextZh ? <View style={styles.block}><AppText variant="caption" color={colors.mutedForeground}>参考答案译文</AppText><AppText variant="caption">{question.referenceTextZh}</AppText></View> : null}
      {question.selectedChoiceIndex === undefined && question.correctChoiceIndex !== undefined ? <AppText variant="caption">尚未作答 · 正确答案 {String.fromCharCode(65 + question.correctChoiceIndex)}</AppText> : null}
      {question.answerText || question.note || question.recordingIds.length ? <View style={styles.studentWork}>
        <AppText variant="cardTitle">回答与笔记</AppText>
        {question.answerText ? <View style={styles.block}><AppText variant="caption">回答</AppText><AppText>{question.answerText}</AppText></View> : null}
        {question.note ? <View style={styles.block}><AppText variant="caption">笔记</AppText><AppText>{question.note}</AppText></View> : null}
        {question.recordingIds.map(id => <MediaAttachment key={id} id={id} />)}
      </View> : null}
    </Card>
  </View>;
}
function SharedResource({ question, studentId, path, kind, label }: { question: CollaborationQuestion; studentId?: string; path: string; kind: 'audio' | 'image'; label?: string }) {
  const [uri, setUri] = useState<string>(); const [error, setError] = useState(false); const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true; setUri(undefined); setError(false);
    const request = studentId
      ? collaborationRequest<{url:string}>(`/space/${encodeURIComponent(studentId)}/resource?bankId=${encodeURIComponent(question.bankId)}&cardId=${encodeURIComponent(question.cardId)}&path=${encodeURIComponent(path)}`).then(value => clientVisibleSignedResourceUrl(value.url))
      : resolveSignedQuestionBankAsset(path, { isCurrent: () => active });
    void request.then(value => { if (active) { setUri(value); if (!value) setError(true); } }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [studentId, question.bankId, question.cardId, path, attempt]);
  return error ? <View><AppText variant="caption">题目资源暂时无法读取。</AppText><Button size="sm" variant="ghost" onPress={() => setAttempt(n => n + 1)}>重新加载</Button></View> : kind === 'audio'
    ? <StudyAudioPlayer uri={uri} label="题目原音" resolving={!uri} playbackKey={`shared:${studentId ?? 'self'}:${path}:${attempt}`} onRetry={() => setAttempt(n => n + 1)} />
    : uri ? <Image source={{uri}} accessibilityLabel={label || '题目材料'} resizeMode="contain" style={{width:'100%', height:240}} onError={() => setError(true)} /> : <AppText variant="caption">正在加载题目材料…</AppText>;
}
const styles = StyleSheet.create({ studentWork: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing[4], gap: spacing[3] }, blocks: { gap: spacing[4] }, block: { gap: spacing[1] }, prose: { fontSize: 16, lineHeight: 26, color: colors.foreground }, detail: { borderRadius: radii.lg, backgroundColor: colors.background, padding: spacing[3], gap: spacing[2] }, row: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] }, dot: { width: 10, height: 10, borderRadius: 5 }, tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }, tag: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingHorizontal: spacing[3], paddingVertical: spacing[2], borderRadius: radii.full } });

export function SharedMaterial({uri,label}:{uri:string;label?:string;bankId?:string}) { return <SharedResource question={{bankId:"opi",cardId:"practice"} as CollaborationQuestion} path={uri} kind="image" label={label}/>; }
