import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import * as Crypto from 'expo-crypto';
import type { CollaborationQuestion, CommunitySummary, CollaborationMedia } from '@icao/contracts/learning-collaboration';
import { AppText, BottomSheet, Button, Card } from '@/components/ui';
import { HelpCircle, X } from '@/components/ui/icons';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import type { QuestionBankStudyItem } from '@/features/question-bank/types';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { colors, radii, spacing } from '@/theme';
import { getNativeCommerceEnvironmentState, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment.native';
import { collaborationRequest, useTeachingDashboard, captureCollaborationOwner } from './client';
import { AudioMessageComposer } from './AudioMessageComposer';
import { captureCollaborationQuestion } from './question-state';
import { queueStudentRecording, flushStudentRecordings } from './recording-archive';
import { HighlightedBlocks, SharedQuestionView, toneColor, toneName } from './SharedQuestionView';
import { MediaAttachment } from './MediaAttachment';

// The installed react-native-svg Web adapter injects native responder props
// for onPress; use the browser SVG event surface without that adapter.
function CommunityRingSegment({ color, count, length, offset, selected, onSelect }: {
  color: string; count: number; length: number; offset: number; selected: boolean; onSelect: () => void;
}) {
  const segment = { cx: 110, cy: 110, r: 82, fill: 'none', stroke: toneColor(color),
    strokeWidth: selected ? 32 : 26, strokeDasharray: `${Math.max(0, length - 2)} ${515.22 - Math.max(0, length - 2)}`,
    strokeDashoffset: -offset, transform: 'rotate(-90 110 110)' };
  const label = `${toneName(color)} ${count}人`;
  return Platform.OS === 'web'
    ? <circle {...segment} aria-label={label} role="button" tabIndex={0} onClick={onSelect}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(); } }} style={{ cursor: 'pointer' }} />
    : <Circle {...segment} accessibilityLabel={label} onPress={onSelect} />;
}

const changes = new Set<() => void>();
const announce = () => changes.forEach(fn => fn());
function useCommunity(item: QuestionBankStudyItem) {
  const owner = useSyncExternalStore(subscribeNativeCommerceEnvironment, getNativeCommerceEnvironmentState, getNativeCommerceEnvironmentState);
  const ownerKey = `${owner.accountId}:${owner.generation}:${owner.status}:${item.dataset.id}:${item.card.id}`;
  const [response, setResponse] = useState<{ ownerKey: string; data: CommunitySummary }>();
  const data = response?.ownerKey === ownerKey ? response.data : undefined;
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => { const fn = () => setRevision(n => n + 1); changes.add(fn); return () => { changes.delete(fn); }; }, []);
  useEffect(() => {
    let active = true; setResponse(undefined); setError(false);
    // Rapid next/previous navigation must not create a request for every transient card.
    const timer = setTimeout(() => { void collaborationRequest<CommunitySummary>(`/community?bankId=${encodeURIComponent(item.dataset.id)}&cardId=${encodeURIComponent(item.card.id)}`).then(result => { if (active) setResponse({ ownerKey, data: result }); }).catch(() => { if (active) setError(true); }); }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [item.dataset.id, item.card.id, revision, ownerKey]);
  return { data, error, retry: () => setRevision(n => n + 1) };
}
export function CommunityCard({ item, embedded = false }: { item: QuestionBankStudyItem; embedded?: boolean }) {
  const { data, error, retry } = useCommunity(item);
  const [tab, setTab] = useState<'tags' | 'highlights' | 'notes'>('tags');
  const [selected, setSelected] = useState<string>();
  const total = data?.tags.reduce((sum, row) => sum + row.count, 0) ?? 0;
  const current = data?.tags.find(row => row.color === selected) ?? data?.tags[0];
  let preceding = 0;
  const Container = embedded ? View : Card;
  return <Container style={styles.section}><View><AppText variant="micro" color={colors.mutedForeground}>LEARN TOGETHER</AppText><AppText variant="sectionTitle">共学</AppText></View><AppText color={colors.mutedForeground}>看看大家在这道题上的发现。</AppText>
    <View style={styles.tabs}>{([['tags', '标签'], ['highlights', '高亮'], ['notes', '笔记']] as const).map(([id, title]) => <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: tab === id }} onPress={() => setTab(id)} style={[styles.tab, tab === id && styles.activeTab]}><AppText color={tab === id ? colors.primary : colors.mutedForeground}>{title}</AppText></Pressable>)}</View>
    {error ? <><AppText variant="caption">共学暂时无法加载，你可以继续学习。</AppText><Button variant="ghost" onPress={retry}>重新加载</Button></> : !data ? <ActivityIndicator color={colors.primary} /> : tab === 'tags' ? total ? <View style={styles.center}>
      <View style={{ width: 220, height: 220 }}><Svg width={220} height={220} viewBox="0 0 220 220"><Circle cx={110} cy={110} r={82} fill="none" stroke={colors.border} strokeWidth={28} />{data.tags.filter(row => row.count > 0).map(row => { const length = row.count / total * 515.22; const offset = preceding; preceding += length; return <CommunityRingSegment key={row.color} color={row.color} count={row.count} length={length} offset={offset} selected={current?.color === row.color} onSelect={() => setSelected(row.color)} />; })}</Svg><View pointerEvents="none" style={styles.ringLabel}><AppText variant="sectionTitle">{current?.count ?? 0} 人</AppText><AppText>{toneName(current?.color ?? '')}</AppText></View></View>
      <AppText>{current?.count} 人给本题使用了{toneName(current?.color ?? '')}</AppText><AppText variant="caption" color={colors.mutedForeground}>点击色环查看人数；颜色不代表统一含义。</AppText>
    </View> : <AppText variant="caption">还没有公开标签。</AppText> : tab === 'highlights' ? <><AppText variant="caption" color={colors.mutedForeground}>点击有颜色的片段，查看使用人数。</AppText><HighlightedBlocks question={{ audioText: item.card.audioText ?? '', referenceText: item.card.referenceText, choices: item.card.choices }} highlights={data.highlights} aggregate /></> : data.notes.length ? data.notes.map(note => <View key={note.id} style={styles.note}><AppText variant="micro" color={colors.mutedForeground}>匿名笔记</AppText><AppText selectable>{note.text}</AppText></View>) : <AppText variant="caption">还没有公开笔记。你可以在上方“我的笔记”中编辑。</AppText>}
  </Container>;
}
export function CommunityShareSetting({ item }: { item: QuestionBankStudyItem }) {
  const { data, error, retry } = useCommunity(item);
  const [busy, setBusy] = useState(false); const [failed, setFailed] = useState(false);
  async function update(enabled: boolean) { if (busy) return; setBusy(true); setFailed(false); try { await collaborationRequest('/community/preference', { method: 'POST', body: { bankId: item.dataset.id, cardId: item.card.id, enabled } }); announce(); } catch { setFailed(true); } finally { setBusy(false); } }
  return <View style={styles.section}><View style={styles.row}><AppText variant="button">共享本题学习数据</AppText><Switch accessibilityLabel="共享本题学习数据" value={data?.enabled ?? true} disabled={busy || !data} onValueChange={value => { void update(value); }} /></View><AppText variant="caption" color={colors.mutedForeground}>仅匿名共享标签颜色、高亮和笔记；不包含作答与录音。与同步给老师相互独立。</AppText>{failed || error ? <><AppText variant="caption">共享设置未更新，请联网后重试。</AppText><Button variant="ghost" onPress={retry}>重新加载</Button></> : null}</View>;
}
export function CommunityBulkSetting() {
  const [confirm, setConfirm] = useState<boolean>(); const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  async function update() { if (confirm === undefined || busy) return; setBusy(true); try { await collaborationRequest('/community/bulk', { method: 'POST', body: { enabled: confirm } }); announce(); setConfirm(undefined); setMessage('已更新当前题库全部题目的共学设置。'); } catch { setMessage('暂时未能更新，请联网后重试。'); } finally { setBusy(false); } }
  return <Card style={styles.section}><AppText variant="cardTitle">共学数据共享</AppText><AppText variant="caption">批量更新当前题库全部已有题，之后仍可逐题调整。以后新增题目默认开启。关闭后撤回公开标签、高亮与笔记。</AppText><View style={styles.row}><Button variant="outline" onPress={() => setConfirm(true)}>批量开启</Button><Button variant="outline" onPress={() => setConfirm(false)}>批量关闭</Button></View>{message ? <AppText variant="caption">{message}</AppText> : null}<BottomSheet visible={confirm !== undefined} onClose={() => { if (!busy) setConfirm(undefined); }} accessibilityLabel="确认批量共享设置"><AppText variant="sectionTitle">{confirm ? '开启' : '关闭'}全部已有题的共学共享？</AppText><AppText>你的个人数据和已经主动同步给老师的内容不受影响。</AppText><Button disabled={busy} onPress={() => { void update(); }}>{busy ? '正在更新…' : '确认'}</Button><Button variant="ghost" disabled={busy} onPress={() => setConfirm(undefined)}>取消</Button></BottomSheet></Card>;
}
export function AskTeacherButton({ item, answerText, selectedChoiceIndex, recording }: { item: QuestionBankStudyItem; answerText?: string; selectedChoiceIndex?: number; recording?: RecordingAsset }) {
  const { dashboard, refresh } = useTeachingDashboard(); const router = useAppRouter();
  const [open, setOpen] = useState(false); const [question, setQuestion] = useState<CollaborationQuestion>(); const [error, setError] = useState('');
  const [teacherId, setTeacherId] = useState(''); const messageId = useRef(Crypto.randomUUID()); const preparing = useRef(false); const requestVersion = useRef(0);
  useEffect(() => { requestVersion.current += 1; preparing.current = false; setOpen(false); setQuestion(undefined); setError(''); return () => { requestVersion.current += 1; }; }, [item.id]);
  if (dashboard?.profile?.role !== 'student' || dashboard.profile.status !== 'approved') return null;
  const linked = dashboard.relations;
  async function prepare() {
    if (preparing.current) return; const version = ++requestVersion.current; const assertOwner = captureCollaborationOwner(); preparing.current = true; setOpen(true); setQuestion(undefined); setError(''); setTeacherId(linked[0]?.teacherId ?? ''); messageId.current = Crypto.randomUUID();
    try { if (recording) await queueStudentRecording(recording, item); await flushStudentRecordings(true); assertOwner(); const next = await captureCollaborationQuestion(item, answerText, selectedChoiceIndex); if (version === requestVersion.current) setQuestion(next); } catch { if (version === requestVersion.current) setError('题目状态或录音暂未保存完成，请联网后重试。'); } finally { if (version === requestVersion.current) preparing.current = false; }
  }
  return <><Pressable accessibilityLabel="向老师提问" accessibilityRole="button" onPress={() => { void prepare(); }} style={styles.ask}><HelpCircle size={19} color={colors.mutedForeground} /><AppText variant="caption">提问</AppText></Pressable><BottomSheet visible={open} onClose={() => setOpen(false)} accessibilityLabel="提问与答疑" dismissOnHandleDrag><View style={styles.row}><AppText variant="sectionTitle">提问与答疑</AppText><Button variant="ghost" size="sm" onPress={() => setOpen(false)}><X size={18} /></Button></View><ScrollView style={{ maxHeight: 560 }} contentContainerStyle={styles.section} keyboardShouldPersistTaps="handled"><AppText variant="caption">同时分享本题的作答、录音、标签、高亮和笔记。</AppText>{!linked.length ? <><AppText>请先申请飞猪学员，由管理员审核并分配老师。</AppText><Button onPress={() => { setOpen(false); router.push('/teaching?view=home'); }}>前往飞猪课程</Button></> : error ? <><AppText>{error}</AppText><Button onPress={() => { void prepare(); }}>重试</Button></> : !question ? <ActivityIndicator color={colors.primary} /> : <>{linked.length > 1 ? linked.map(row => <Button key={row.teacherId} variant={teacherId === row.teacherId ? 'primary' : 'outline'} onPress={() => setTeacherId(row.teacherId)}>{row.name}</Button>) : <AppText variant="caption">接收老师：{linked[0].name}</AppText>}<SharedQuestionView question={question} /><AudioMessageComposer label="发送提问" onSubmit={async (text, mediaIds) => { const version = requestVersion.current; const assertOwner = captureCollaborationOwner(); if (recording) await queueStudentRecording(recording, item); await flushStudentRecordings(true); assertOwner(); const latestQuestion = await captureCollaborationQuestion(item, answerText, selectedChoiceIndex); assertOwner(); if (version !== requestVersion.current) throw new Error('题目已切换，请重新提问'); await collaborationRequest('/questions', { method: 'POST', body: { id: messageId.current, teacherId, question: latestQuestion, message: { id: messageId.current, text, mediaIds } } }); await refresh(); setOpen(false); }} /></>}</ScrollView></BottomSheet></>;
}
export function StudentRecordingHistory({ item }: { item: QuestionBankStudyItem }) {
  const { dashboard } = useTeachingDashboard(); const ownerId = dashboard?.profile?.userId; const [loaded, setLoaded] = useState<{ ownerId: string | undefined; media: CollaborationMedia[] }>(); const media = loaded?.ownerId === ownerId ? loaded?.media ?? [] : []; const [open, setOpen] = useState(false); const [error, setError] = useState(false);
  useEffect(() => { setLoaded(undefined); setOpen(false); setError(false); }, [item.id, ownerId]);
  if (dashboard?.profile?.role !== 'student' || dashboard.profile.status !== 'approved') return null;
  return <View><Button variant="ghost" onPress={() => { setOpen(value => !value); if (!open) { setError(false); void flushStudentRecordings().then(() => collaborationRequest<CollaborationMedia[]>(`/media?bankId=${encodeURIComponent(item.dataset.id)}&cardId=${encodeURIComponent(item.card.id)}`)).then(media => setLoaded({ ownerId, media })).catch(() => setError(true)); } }}>我的历史录音{open ? ' · 收起' : ''}</Button>{open ? error ? <AppText variant="caption">历史录音暂时无法读取，请联网后重试。</AppText> : media.length ? media.map(row => <MediaAttachment key={row.id} id={row.id} />) : <AppText variant="caption">暂无已上传的历史录音。</AppText> : null}</View>;
}
const styles = StyleSheet.create({ section: { gap: spacing[4] }, row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] }, tabs: { flexDirection: 'row', backgroundColor: colors.background, borderRadius: radii.xl, padding: spacing[1] }, tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radii.lg }, activeTab: { backgroundColor: colors.card }, center: { alignItems: 'center', gap: spacing[3] }, ringLabel: { position: 'absolute', top: 70, bottom: 70, left: 40, right: 40, alignItems: 'center', justifyContent: 'center', gap: spacing[1] }, note: { paddingVertical: spacing[3], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, gap: spacing[2] }, ask: { minHeight: 44, flexDirection: 'row', gap: spacing[1], alignItems: 'center', paddingHorizontal: spacing[2] } });
