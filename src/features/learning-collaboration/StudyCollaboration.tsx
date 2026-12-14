import { circumference, ringHit, ringSegments } from './community-ring';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import * as Crypto from 'expo-crypto';
import type { CollaborationQuestion, CommunitySummary } from '@icao/contracts/learning-collaboration';
import { AppText, BottomSheet, Button, Card } from '@/components/ui';
import { HelpCircle, X, Users, Tags, Highlighter, FileText } from '@/components/ui/icons';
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
import { CommunityStatsPopover } from './CommunityStatsPopover';
import { TeachingEmptyState } from './TeachingEmptyState';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { classifyRequestError, formatInlineRequestError } from '@/platform/request-error';

function CommunityLoginButton({ destination }: { destination: string }) {
  const login = useLoginEntry();
  return <Button variant="ghost" onPress={() => login(destination)}>重新登录</Button>;
}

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
    <View style={{ width: 220, height: 220 }}>
      <Svg width={220} height={220} viewBox="0 0 220 220" pointerEvents={web ? 'auto' : 'none'}>
        <Circle cx={110} cy={110} r={82} fill="none" stroke={colors.border} strokeWidth={26} />
        {segments.map(({ color, count, length, offset }) => {
          const active = current.color === color;
          const stroke = segments.length === 1 ? length : length - Math.min(2, length / 10);
          const segment = { cx: 110, cy: 110, r: 82, fill: 'none', stroke: toneColor(color),
            strokeWidth: active ? 32 : 26, strokeDasharray: `${stroke} ${circumference - stroke}`,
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
      <View pointerEvents="none" style={styles.ringLabel}>
        <AppText variant="sectionTitle">{current.count} 人</AppText>
        <AppText variant="caption" color={colors.mutedForeground}>标为{toneName(current.color)}</AppText>
      </View>
      {!web && <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button"
        accessibilityLabel={`共学标签，${toneName(current.color)} ${current.count}人`}
        accessibilityActions={segments.map(row => ({ name: row.color, label: `${toneName(row.color)} ${row.count}人` }))}
        onAccessibilityAction={({ nativeEvent }) => select(nativeEvent.actionName)}
        onPress={({ nativeEvent }) => {
          const { locationX, locationY } = nativeEvent;
          const hit = ringHit(segments, locationX, locationY);
          if (hit) select(hit.color);
          else if (!Number.isFinite(locationX) || Math.hypot(locationX - 110, locationY - 110) < 60) select(current.color);
        }} />}
    </View>
    {segments.some(row => row.length < 44) && <View style={{ ...styles.row, flexWrap: 'wrap', justifyContent: 'center' }}>
      {segments.map(row => <Button key={row.color} variant={row.color === current.color ? 'primary' : 'outline'}
        onPress={() => select(row.color)}>{toneName(row.color)} · {row.count} 人</Button>)}
    </View>}
    {open && <CommunityStatsPopover title={`${toneName(current.color)} · ${current.count} 人`} scope="本题 · 按实际标签分别计数"
      rows={current.labels?.length ? current.labels.map(row => ({ key: row.label, label: row.label, count: row.count, color: toneColor(current.color) }))
        : [{ key: current.color, label: '未提供文字标签', count: current.count, color: toneColor(current.color) }]}
      onClose={() => setOpen(false)} />}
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
export function CommunityCard({ item, embedded = false }: { item: QuestionBankStudyItem; embedded?: boolean }) {
  const { data, error, retry } = useCommunity(item);
  const [tab, setTab] = useState<'tags' | 'highlights' | 'notes'>('tags');
  const Container = embedded ? View : Card;
  const communityError = error !== undefined ? classifyRequestError(error) : undefined;
  const communityErrorMessage = error !== undefined
    ? formatInlineRequestError(error, '共学暂时无法加载，你可以继续学习。') || '共学暂时无法加载，你可以继续学习。'
    : '';
  return <Container style={styles.section}><View style={styles.heading}><Users size={15} color={colors.mutedForeground} /><AppText variant="button">共学</AppText></View>
    <View style={styles.tabs}>{([['tags', '标签'], ['highlights', '高亮'], ['notes', '笔记']] as const).map(([id, title]) => <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: tab === id }} onPress={() => setTab(id)} style={[styles.tab, tab === id && styles.activeTab]}><AppText color={tab === id ? colors.primary : colors.mutedForeground}>{title}</AppText></Pressable>)}</View>
    {error !== undefined ? <><AppText variant="caption">{communityErrorMessage}</AppText>{communityError?.action === 'login' ? <CommunityLoginButton destination={`/question-bank/${item.dataset.id}`} /> : communityError?.action === 'none' ? null : <Button variant="ghost" onPress={retry}>重新加载</Button>}</> : !data ? <ActivityIndicator color={colors.primary} /> : tab === 'tags' ? <CommunityRing key={item.id} tags={data.tags} /> : tab === 'highlights' ? <><HighlightedBlocks question={{ audioText: item.card.audioText ?? '', referenceText: item.card.referenceText, choices: item.card.choices }} highlights={data.highlights} aggregate />{!data.highlights.length ? <TeachingEmptyState embedded icon={Highlighter} title="暂无共学高亮" /> : null}</> : data.notes.length ? data.notes.map(note => <View key={note.id} style={styles.note}><AppText variant="micro" color={colors.mutedForeground}>匿名笔记</AppText><AppText selectable>{note.text}</AppText></View>) : <TeachingEmptyState embedded icon={FileText} title="暂无共学笔记" />}
  </Container>;
}
export function AskTeacherButton({ item, answerText, selectedChoiceIndex, recording }: { item: QuestionBankStudyItem; answerText?: string; selectedChoiceIndex?: number; recording?: RecordingAsset }) {
  const owner = useSyncExternalStore(subscribeNativeCommerceEnvironment, getNativeCommerceEnvironmentState, getNativeCommerceEnvironmentState);
  const { dashboard, refresh, error: dashboardError, errorCause: dashboardErrorCause } = useTeachingDashboard(); const router = useAppRouter(); const login = useLoginEntry();
  const [open, setOpen] = useState(false); const [question, setQuestion] = useState<CollaborationQuestion>(); const [error, setError] = useState(''); const [errorCause, setErrorCause] = useState<unknown>(undefined);
  const [teacherId, setTeacherId] = useState(''); const messageId = useRef(Crypto.randomUUID()); const preparing = useRef(false); const requestVersion = useRef(0);
  useEffect(() => { requestVersion.current += 1; preparing.current = false; setOpen(false); setQuestion(undefined); setError(''); setErrorCause(undefined); return () => { requestVersion.current += 1; }; }, [item.id, owner.accountId, owner.generation]);
  const linked = dashboard?.relations ?? [];
  async function prepare() {
    if (preparing.current) return;
    const owner = getNativeCommerceEnvironmentState();
    if (!owner.accountId || owner.status !== 'active') { login('/teaching?view=account'); return; }
    if (!dashboard) { setOpen(true); setErrorCause(dashboardErrorCause); setError(dashboardError || '正在读取答疑信息，请稍后重试。'); return; }
    if (dashboard.profile?.status !== 'approved') { router.push('/teaching?view=account'); return; }
    if (dashboard.profile.role === 'teacher') { router.push('/teaching?view=questions'); return; }
    if (!linked.length) { setOpen(true); return; }
    const version = ++requestVersion.current; const assertOwner = captureCollaborationOwner(); preparing.current = true; setOpen(true); setQuestion(undefined); setError(''); setErrorCause(undefined); setTeacherId(linked[0]?.teacherId ?? ''); messageId.current = Crypto.randomUUID();
    try { if (recording) await queueStudentRecording(recording, item); await flushStudentRecordings(true); assertOwner(); const next = await captureCollaborationQuestion(item, answerText, selectedChoiceIndex); if (version === requestVersion.current) setQuestion(next); } catch (cause) { if (version === requestVersion.current) { setErrorCause(cause); setError(formatInlineRequestError(cause, '题目状态或录音暂未保存完成，请联网后重试。') || '题目状态或录音暂未保存完成，请联网后重试。'); } } finally { if (version === requestVersion.current) preparing.current = false; }
  }
  const askError = error ? classifyRequestError(errorCause) : undefined;
  return <><Pressable accessibilityLabel="答疑" accessibilityRole="button" hitSlop={5} onPress={() => { void prepare(); }} style={styles.ask}><HelpCircle size={13} color={colors.mutedForeground} /><AppText variant="micro" color={colors.mutedForeground}>答疑</AppText></Pressable><BottomSheet visible={open} onClose={() => setOpen(false)} accessibilityLabel="答疑" dismissOnHandleDrag><View style={styles.row}><AppText variant="sectionTitle">答疑</AppText><Button variant="ghost" size="sm" onPress={() => setOpen(false)}><X size={18} /></Button></View><ScrollView style={{ maxHeight: 560 }} contentContainerStyle={styles.section} keyboardShouldPersistTaps="handled"><AppText variant="caption">同时分享本题的作答、录音、标签、高亮和笔记。</AppText>{!linked.length && dashboard ? <><AppText>尚未分配老师，请联系管理员。</AppText><Button onPress={() => { setOpen(false); router.push('/teaching?view=home'); }}>查看飞猪账号</Button></> : error ? <><AppText>{error}</AppText>{askError?.action === 'login' ? <Button onPress={() => { setOpen(false); login('/teaching?view=account'); }}>重新登录</Button> : askError?.action === 'none' ? null : <Button onPress={() => { void refresh().then(() => prepare()).catch((cause) => { setErrorCause(cause); setError(formatInlineRequestError(cause, '答疑信息暂时无法读取，请重试。') || '答疑信息暂时无法读取，请重试。'); }); }}>重试</Button>}</> : !question ? <ActivityIndicator color={colors.primary} /> : <>{linked.length > 1 ? linked.map(row => <Button key={row.teacherId} variant={teacherId === row.teacherId ? 'primary' : 'outline'} onPress={() => setTeacherId(row.teacherId)}>{row.name}</Button>) : <AppText variant="caption">接收老师：{linked[0].name}</AppText>}<SharedQuestionView question={question} /><AudioMessageComposer label="发送提问" onSubmit={async (text, mediaIds) => { const version = requestVersion.current; const assertOwner = captureCollaborationOwner(); if (recording) await queueStudentRecording(recording, item); await flushStudentRecordings(true); assertOwner(); const latestQuestion = await captureCollaborationQuestion(item, answerText, selectedChoiceIndex); assertOwner(); if (version !== requestVersion.current) throw new Error('题目已切换，请重新提问'); await collaborationRequest('/questions', { method: 'POST', body: { id: messageId.current, teacherId, question: latestQuestion, message: { id: messageId.current, text, mediaIds } } }); await refresh(); setOpen(false); }} /></>}</ScrollView></BottomSheet></>;
}
const styles = StyleSheet.create({ heading: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] }, section: { gap: spacing[4] }, row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] }, tabs: { flexDirection: 'row', backgroundColor: colors.background, borderRadius: radii.xl, padding: spacing[1] }, tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radii.lg }, activeTab: { backgroundColor: colors.card }, center: { alignItems: 'center', gap: spacing[3] }, ringLabel: { position: 'absolute', top: 70, bottom: 70, left: 40, right: 40, alignItems: 'center', justifyContent: 'center', gap: spacing[1] }, note: { paddingVertical: spacing[3], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, gap: spacing[2] }, ask: { backgroundColor: colors.card80, minHeight: 34, flexDirection: 'row', gap: spacing[1], alignItems: 'center', paddingHorizontal: spacing[2], borderWidth: 1, borderColor: colors.border, borderRadius: radii.full } });
