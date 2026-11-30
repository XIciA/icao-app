import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, Image } from 'react-native';
import { ANNOTATION_PALETTE } from '@icao/contracts/annotation-management';
import type { CollaborationQuestion, CommunitySummary } from '@icao/contracts/learning-collaboration';
import { AppText, Card, Button } from '@/components/ui';
import { contentFingerprint, tokenizeStudyText } from '@/features/question-bank/annotations/text';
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
  return <View style={styles.blocks}>{blocks.map(block => {
    const fingerprint = contentFingerprint(block.text!);
    return <View key={block.id} style={styles.block}><AppText variant="caption" color={colors.mutedForeground}>{block.label}</AppText><Text selectable style={styles.prose}>{tokenizeStudyText(block.text!).map((token, index) => {
      const marks = highlights.filter(mark => mark.blockId === block.id && mark.wordIndex === token.wordIndex && (!mark.contentFingerprint || mark.contentFingerprint === fingerprint) && (!mark.quote || mark.quote === token.text)).sort((a, b) => (b.count ?? 1) - (a.count ?? 1));
      return <Text key={index} onPress={aggregate && marks.length ? () => setSelected({ text: token.text, marks }) : undefined} style={marks.length ? { backgroundColor: `${toneColor(marks[0].color)}55`, textDecorationLine: marks.length > 1 ? 'underline' : 'none' } : undefined}>{token.text}</Text>;
    })}</Text></View>;
  })}{selected && aggregate ? <View style={styles.detail}><AppText variant="button">{selected.text}</AppText>{selected.marks.map(mark => <View key={mark.color} style={styles.row}><View style={[styles.dot, { backgroundColor: toneColor(mark.color) }]} /><AppText variant="caption">{toneName(mark.color)} · {mark.count ?? 1} 人</AppText></View>)}<AppText variant="caption" onPress={() => setSelected(undefined)}>收起</AppText></View> : null}</View>;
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
    </Card>
    <Card style={styles.blocks}><AppText variant="cardTitle">我的回答与笔记</AppText><AppText>{question.answerText || '暂无文字回答'}</AppText>{question.note ? <AppText>{question.note}</AppText> : null}{question.recordingIds.map(id => <MediaAttachment key={id} id={id} />)}</Card>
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
const styles = StyleSheet.create({ blocks: { gap: spacing[4] }, block: { gap: spacing[1] }, prose: { fontSize: 16, lineHeight: 26, color: colors.foreground }, detail: { borderRadius: radii.lg, backgroundColor: colors.background, padding: spacing[3], gap: spacing[2] }, row: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] }, dot: { width: 10, height: 10, borderRadius: 5 }, tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }, tag: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingHorizontal: spacing[3], paddingVertical: spacing[2], borderRadius: radii.full } });
