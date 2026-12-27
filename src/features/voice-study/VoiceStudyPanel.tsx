import { useVoiceBillingQuote } from './voice-billing';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, usePathname } from 'expo-router';
import { AppText, BottomSheet, Button } from '@/components/ui';
import { ArrowLeft, Mic, MicOff, X, ChevronRight } from '@/components/ui/icons';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { destinationWithQuery, safeAppDestination } from '@/features/auth/guest-access';
import { colors, radii, spacing } from '@/theme';
import { classifyRequestError, requestErrorActionLabel } from '@/platform/request-error';
import { useQuestionBank } from '@/features/question-bank/hooks/useQuestionBank.native';
import { acceptAiConsent, hasAiConsent } from '@/features/ai/ai-client.native';
import { AI_REVIEW_CONSENT_DESCRIPTION } from '@/features/ai/ai-consent-description';
import { conversationSnapshot, interruptVoiceResponse, prepareVoiceSessionAudio, startVoiceSession, stopVoiceSession, subscribeVoiceSession, toggleVoiceMute, voiceSnapshot } from './voice-session';

function MicrophoneMeter() {
  const state = useSyncExternalStore(subscribeVoiceSession, voiceSnapshot, voiceSnapshot);
  return <View accessibilityLabel="麦克风音量" style={styles.meter}>{[0.5, 0.8, 1, 0.8, 0.5].map((scale, i) => <View key={i} style={[styles.bar, { height: 6 + (state.muted ? 0 : state.level) * 38 * scale }]} />)}</View>;
}

export function VoiceCallSurface({ mode = 'free', compact = false, consentRequestKey, scenarioLabel, onSelectScenario, onEnded, ready = true, onRestart, returnDestination, fallbackDestination }: { ready?: boolean; onRestart?: () => Promise<void>; scenarioLabel?: string; onSelectScenario?: (categoryId?: string, topicId?: string) => Promise<void>; onEnded?: () => Promise<void>; mode?: 'free' | 'opi'; compact?: boolean; consentRequestKey?: string; returnDestination?: string; fallbackDestination?: string }) {
  const state = useSyncExternalStore(subscribeVoiceSession, conversationSnapshot, conversationSnapshot);
  const [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [errorCause, setErrorCause] = useState<unknown>(undefined);
  const billing = useVoiceBillingQuote(confirm);
  const [captions, setCaptions] = useState(true), [scenarios, setScenarios] = useState(false), [categoryId, setCategoryId] = useState<string>();
  const [label, setLabel] = useState(scenarioLabel ?? (mode === 'opi' ? 'OPI 对练' : '自由对话'));
  const bank = useQuestionBank('opi');
  const router = useAppRouter();
  const pathname = usePathname();
  const params = useLocalSearchParams();
  const list = useRef<ScrollView>(null), follow = useRef(true);
  const active = state.status === 'connected' || state.status === 'connecting';
  const handledConsentRequest = useRef<string | undefined>(undefined);
  useFocusEffect(useCallback(() => () => { void stopVoiceSession(); }, []));
  useEffect(() => {
    if (mode !== 'opi' || !consentRequestKey || active || handledConsentRequest.current === consentRequestKey) return;
    handledConsentRequest.current = consentRequestKey; setConfirm(true);
  }, [mode, consentRequestKey, active]);
  const routeDestination =
    pathname && pathname !== '/'
      ? safeAppDestination(destinationWithQuery(pathname, params ?? {}))
      : undefined;
  const destination =
    safeAppDestination(returnDestination) ??
    routeDestination ??
    safeAppDestination(fallbackDestination) ??
    '/content/voice-study';
  function navigate(target: Parameters<typeof router.replace>[0]) {
    if (typeof router.push === 'function') router.push(target);
    else if (typeof router.replace === 'function') router.replace(target);
  }
  function goToLogin() {
    setConfirm(false);
    navigate({ pathname: '/auth/[slug]', params: { slug: 'login', next: destination, intent: 'feature' } });
  }
  function goToMembership() {
    setConfirm(false);
    navigate(`/account/membership?next=${encodeURIComponent(destination)}` as never);
  }
  function renderRequestErrorAction(cause: unknown, onRetry?: () => void) {
    if (!cause) return null;
    const classified = classifyRequestError(cause);
    if (classified.action === 'login') {
      return <Button size="sm" variant="outline" onPress={goToLogin}>{requestErrorActionLabel('login')!}</Button>;
    }
    if (classified.action === 'membership') {
      return <Button size="sm" variant="outline" onPress={goToMembership}>{requestErrorActionLabel('membership')!}</Button>;
    }
    if (classified.action === 'retry' && classified.retryable && onRetry) {
      return <Button size="sm" variant="outline" onPress={onRetry}>{requestErrorActionLabel('retry')!}</Button>;
    }
    return null;
  }
  async function connect() {
    setBusy(true); setError(''); setErrorCause(undefined);
    try { await prepareVoiceSessionAudio(); if (!await hasAiConsent()) await acceptAiConsent(); setConfirm(false); await startVoiceSession(mode, billing.quote); }
    catch (err) { setErrorCause(err); setError('暂时无法开启语音，请检查登录状态后重试。'); }
    finally { setBusy(false); }
  }
  async function end() {
    try { if (!await stopVoiceSession()) return false; await onEnded?.(); setEnded(true); return true; }
    catch { setError('回答暂未保存，请重试结束。'); return false; }
  }
  async function leave() {
    if (!await end()) return;
    if (router.canGoBack()) router.back();
    else if (mode === 'opi') router.replace({ pathname: '/question-bank/[bankId]', params: { bankId: 'opi' } });
    else router.replace('/(tabs)/discover');
  }
  const selectedScenario = useRef<{categoryId?:string;topicId?:string;label:string}>({label:scenarioLabel??'自由对话'});
  const committedLabel=useRef(scenarioLabel??(mode==='opi'?'OPI 对练':'自由对话'));
  const selecting=useRef(false);
  const [retryScenario,setRetryScenario]=useState(false);
  const [ended, setEnded] = useState(false);
  const selectionChanged = useRef(false);
  async function applyScenario(choice=selectedScenario.current) {
    if (!onSelectScenario || selecting.current) return;
    selecting.current=true;setScenarios(false);setBusy(true);setError('');setRetryScenario(false);
    try {
      if (!await end()) { setRetryScenario(true);setLabel(committedLabel.current);return; }
      await onSelectScenario(choice.categoryId,choice.topicId);
      committedLabel.current=choice.label;setLabel(choice.label);selectionChanged.current=false;
      if(!choice.categoryId)setCategoryId(undefined);
    } catch { setError('情景暂时无法加载，请重试。');setLabel(committedLabel.current);setRetryScenario(true); }
    finally { selecting.current=false;setBusy(false); }
  }
  async function closeScenarios() {
    setScenarios(false);
    if(selectionChanged.current)await applyScenario();
  }
  const category = bank.status === 'ready' ? bank.data.categories.find(item => item.id === categoryId) : undefined;
  const changeScenario = (choice:{categoryId?:string;topicId?:string;label:string}) => { selectedScenario.current=choice;selectionChanged.current=true;setLabel(choice.label); };
  return <View style={[styles.page, compact && styles.compact]}>
    <View style={styles.header}>
      <Pressable accessibilityLabel="返回" onPress={() => { void leave(); }} style={styles.icon}><ArrowLeft size={24} color={colors.foreground} /></Pressable>
      <Pressable accessibilityLabel="选择情景" disabled={!onSelectScenario || busy} onPress={() => { selectionChanged.current = false; setScenarios(true); }} style={styles.scenario}><AppText variant="button" numberOfLines={1}>{label}</AppText><ChevronRight size={16} color={colors.mutedForeground} /></Pressable>
      <Pressable accessibilityLabel={captions ? '关闭字幕' : '显示字幕'} accessibilityState={{ selected: captions }} onPress={() => setCaptions(value => !value)} style={styles.icon}><AppText style={{ color: captions ? colors.primary : colors.mutedForeground }}>字</AppText></Pressable>
    </View>
    <ScrollView ref={list} style={styles.conversation} contentContainerStyle={{ gap: spacing[5], paddingVertical: spacing[5] }} onScroll={event => { const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent; follow.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 60; }} scrollEventThrottle={100} onContentSizeChange={() => { if (follow.current) list.current?.scrollToEnd({ animated: true }); }}>
      {captions ? state.messages.map(message => <View key={`${message.role}/${message.id}`} style={{ gap: spacing[2] }}>
        <AppText variant="caption" style={{ color: colors.mutedForeground }}>{message.role === 'teacher' ? 'ICAO Teacher' : 'You'}</AppText>
        <AppText style={{ color: message.role === 'teacher' ? colors.foreground : colors.mutedForeground }}>{message.text}</AppText>
      </View>) : null}
      {!active && state.messages.length === 0 ? <AppText variant="caption">准备好后，点击麦克风开始对练。</AppText> : null}
    </ScrollView>
    <View style={styles.status}>
      {active && state.phase === 'speaking' ? <Pressable accessibilityLabel="打断回答" onPress={interruptVoiceResponse} style={styles.icon}><View style={styles.stop} /></Pressable> : <MicrophoneMeter />}
      {retryScenario ? <Button size="sm" variant="ghost" disabled={busy} onPress={() => { void applyScenario(); }}>重试切换情景</Button> : null}
      <AppText variant="caption">{error || (!ready ? '正在准备题目' : busy ? '正在连接' : state.muted && active ? '麦克风已关闭' : state.message || '准备开始')}</AppText>
      {renderRequestErrorAction(error ? errorCause : state.status === 'error' ? state.errorCause : undefined, () => { setConfirm(true); })}
    </View>
    <View style={styles.controls}>
      <Pressable accessibilityLabel={active ? state.muted ? '恢复麦克风' : '静音麦克风' : '开始通话'} disabled={busy || !ready} onPress={() => { if (active) void toggleVoiceMute(); else if (ended && onRestart) void onRestart().catch(() => setError('无法重新开始，请重试。')); else setConfirm(true); }} style={[styles.control, { backgroundColor: colors.card }]}>{state.muted && active ? <MicOff size={30} color={colors.foreground} /> : <Mic size={30} color={colors.primary} />}</Pressable>
      <Pressable accessibilityLabel="结束语音通话" onPress={() => { void end(); }} style={styles.control}><X size={30} color={colors.destructive} /></Pressable>
    </View>
    <BottomSheet visible={scenarios} onClose={() => { void closeScenarios(); }}>
      <View style={{ gap: spacing[3] }}>
        <AppText variant="sectionTitle">选择情景</AppText>
        <Button variant="outline" onPress={() => { const choice={label:'自由对话'};changeScenario(choice);void applyScenario(choice); }}>自由对话</Button>
        {category ? <Button variant="ghost" onPress={() => setCategoryId(undefined)}>返回全部分类</Button> : null}
        <ScrollView style={{ maxHeight: 360 }}>
          {bank.status === 'ready' ? category ? category.topics.map(topic => <Button key={topic.id} variant="ghost" onPress={() => { const choice={categoryId,topicId:topic.id,label:topic.name};changeScenario(choice);void applyScenario(choice); }}>{topic.name}</Button>) : bank.data.categories.map(item => <Button key={item.id} variant="ghost" onPress={() => { changeScenario({categoryId:item.id,label:item.name});setCategoryId(item.id); }}>{item.name}</Button>) : <Button variant="outline" onPress={bank.retry}>{bank.status === 'error' ? '重试加载情景' : '正在加载情景'}</Button>}
        </ScrollView>
      </View>
    </BottomSheet>
    <BottomSheet visible={confirm} onClose={() => { if (!busy) setConfirm(false); }}>
      <View style={{ gap: spacing[3] }}>
        <AppText variant="sectionTitle">开启语音对练</AppText>
        <AppText>通话期间，麦克风声音及当前练习内容将经服务器发送给豆包实时语音服务，用于理解与回复。你可以随时静音或结束通话。</AppText>
        <AppText>{mode === 'free' ? '自由通话不会写入题目学习记录。' : '题目作答的录音和文字会保存在学习记录中。'}</AppText>
        <AppText variant="caption">{AI_REVIEW_CONSENT_DESCRIPTION}</AppText>
        <AppText>{billing.message}</AppText>
        {renderRequestErrorAction(billing.errorCause, billing.retry)}
        <Button disabled={busy || !billing.ready} onPress={() => { void connect(); }}>同意并开始</Button>
        <Button disabled={busy} variant="outline" onPress={() => setConfirm(false)}>暂不开启</Button>
      </View>
    </BottomSheet>
  </View>;
}
const styles = StyleSheet.create({
  page: { flex: 1, minHeight: 480, paddingBottom: spacing[5] }, compact: { minHeight: 500 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[2] },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  scenario: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingHorizontal: spacing[4], paddingVertical: spacing[3], borderRadius: radii.full, backgroundColor: colors.muted, maxWidth: '72%' },
  conversation: { flex: 1 }, status: { alignItems: 'center', justifyContent: 'center', minHeight: 94, gap: spacing[2] },
  controls: { flexDirection: 'row', justifyContent: 'space-evenly', paddingTop: spacing[4] },
  control: { width: 76, height: 76, borderRadius: radii.full, backgroundColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
  meter: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 5 }, bar: { width: 5, borderRadius: radii.full, backgroundColor: colors.mutedForeground },
  stop: { width: 20, height: 20, borderRadius: radii.sm, backgroundColor: colors.mutedForeground },
});

export const VoiceStudyPanel = VoiceCallSurface;
