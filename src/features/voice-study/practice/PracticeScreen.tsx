import { DATA_ENVIRONMENT } from '@/config/data-environment';
import { useVoiceBillingQuote } from '../voice-billing';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  View,
  Pressable,
  ScrollView,
  StyleSheet,
  AppState,
  ActivityIndicator,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import type {
  PracticeReport,
  PracticeReportSummary,
} from '@icao/contracts/voice-practice';
import { Screen, AppText, BottomSheet, Button } from '@/components/ui';
import {
  ArrowLeft,
  ChevronDown,
  ClipboardList,
  Mic,
  MicOff,
  ImageIcon,
  History,
  Plus,
  Captions,
  CaptionsOff,
  Headphones,
  MessagesSquare,
  Clock,
  Check,
  X,
} from '@/components/ui/icons';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import {
  classifyRequestError,
  formatInlineRequestError,
  requestErrorActionLabel,
} from '@/platform/request-error';
import { colors, radii, spacing, shadows } from '@/theme';
import { hasAiConsent, acceptAiConsent } from '@/features/ai/ai-client.native';
import {
  getNativeCommerceEnvironmentState,
  subscribeNativeCommerceEnvironment,
} from '@/features/native-commercial-testflight/commerce-environment.native';
import { SharedMaterial } from '@/features/learning-collaboration/SharedQuestionView';
import {
  clearVoiceConversation,
  prepareVoiceSessionAudio,
  startVoiceSession,
  stopVoiceSession,
  toggleVoiceMute,
  interruptVoiceResponse,
  completeVoiceUtterance,
  subscribeVoiceSession,
  voiceSnapshot,
} from '../voice-session';
import { PracticeRuntime } from './runtime';
import { PracticeRoundWidget } from './PracticeRoundWidget';
import { PracticeChooser } from './PracticeChooser';
import { PracticeRecorder } from './PracticeRecorder';
import { PracticeReportView } from './PracticeReportView';
import { PracticeSummary } from './PracticeSummary';
import { EXAM_DRAW_CANCELLED, examQuestions, practiceScope } from './catalog';
import { listPracticeReports, getPracticeReport, deletePracticeReport } from './client';
type Sheet =
  | 'report'
  | 'add'
  | 'custom'
  | 'retry'
  | 'history'
  | 'history-detail'
  | 'exam'
  | 'consent'
  | 'delete'
  | undefined;
function formatPracticeError(error: unknown, fallback = '操作未完成，请重试'): string {
  const classified = classifyRequestError(error);
  if (classified.category === 'cancelled') return '';
  if (classified.category !== 'unknown') {
    return formatInlineRequestError(error, fallback);
  }
  if (
    error instanceof Error
    && /^[\u4e00-\u9fffA-Za-z0-9\s，。！？：；、“”‘’（）·／…—]+$/u.test(error.message)
    && /[\u4e00-\u9fff]/u.test(error.message)
    && !/[a-z0-9]+_[a-z0-9_]+/iu.test(error.message)
  ) {
    return error.message;
  }
  return fallback;
}
export function PracticeScreen(props: {
  initialCategoryId?: string;
  initialTopicId?: string;
}) {
  const owner = useSyncExternalStore(
    subscribeNativeCommerceEnvironment,
    getNativeCommerceEnvironmentState,
    getNativeCommerceEnvironmentState,
  );
  if (owner.status !== 'active') return <Screen><View style={s.empty}><ActivityIndicator accessibilityLabel="正在读取练习记录" color={colors.primary} /></View></Screen>;
  return (
    <OwnedPracticeScreen
      key={`${owner.accountId}:${owner.generation}`}
      {...props}
    />
  );
}
function OwnedPracticeScreen({
  initialCategoryId,
  initialTopicId,
}: {
  initialCategoryId?: string;
  initialTopicId?: string;
}) {
  const initial = useRef({initialCategoryId,initialTopicId}).current;
  const [runtime] = useState(() => new PracticeRuntime());
  const {
    report,
    error: reportError,
    analyzing,
    summarizing,
  } = useSyncExternalStore(
    runtime.subscribe,
    runtime.snapshot,
    runtime.snapshot,
  );
  const voice = useSyncExternalStore(
      subscribeVoiceSession,
      voiceSnapshot,
      voiceSnapshot,
    ),
    router = useAppRouter();
  const [sheet, setSheet] = useState<Sheet>(),
    [captions, setCaptions] = useState<'all' | 'mine' | 'off'>('all'),
    [picture, setPicture] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [errorCause, setErrorCause] = useState<unknown>(),
    [history, setHistory] = useState<PracticeReportSummary[]>([]),
    [historyLoading, setHistoryLoading] = useState(false),
    [historyError, setHistoryError] = useState<unknown>(),
    [historyDetail, setHistoryDetail] = useState<PracticeReport>(),
    [historyDetailId, setHistoryDetailId] = useState<string>(),
    [historyDetailLoading, setHistoryDetailLoading] = useState(false),
    [historyDetailError, setHistoryDetailError] = useState<unknown>(),
    [historyDeleteBusy, setHistoryDeleteBusy] = useState(false),
    [historyDeleteError, setHistoryDeleteError] = useState<unknown>(),
    [retry, setRetry] = useState<string>(),
    [deleteId, setDeleteId] = useState<string>(),
    [seconds, setSeconds] = useState(900),
    [examStep, setExamStep] = useState<'drawing' | 'creating'>();
  const [layout, setLayout] = useState({ width: 0, height: 0 });
  const billing = useVoiceBillingQuote(sheet === 'consent');
  const mounted = useRef(true),
    working = useRef(false),
    expiring = useRef(false),
    chat = useRef<ScrollView>(null),
    following = useRef(true),
    examDraw = useRef<AbortController | undefined>(undefined),
    historyRequestSeq = useRef(0);
  const active = voice.status === 'connected' || voice.status === 'connecting',
    r = report,
    current = r?.questions.find((q) => q.id === r.currentId && !q.removed),
    exam = r?.mode === 'exam' && !r.endedAt;
  const visible =
      r?.questions.filter((q) => !q.removed && q.kind === 'practice') ?? [],
    done = visible.filter((q) =>
      r?.attempts.some((a) => a.questionId === q.id),
    ).length;
  function navigate(target: Parameters<typeof router.replace>[0]) {
    if (typeof router.push === 'function') router.push(target);
    else router.replace(target);
  }
  function goToLogin() {
    navigate({
      pathname: '/auth/[slug]',
      params: { slug: 'login', next: '/content/voice-study', intent: 'feature' },
    });
  }
  function goToMembership() {
    navigate('/account/membership?next=%2Fcontent%2Fvoice-study' as never);
  }
  function renderRequestErrorAction(err: unknown, onRetry?: () => void) {
    if (!err) return null;
    const classified = classifyRequestError(err);
    if (classified.action === 'login') {
      return (
        <Button variant="outline" size="sm" onPress={goToLogin}>
          {requestErrorActionLabel('login')!}
        </Button>
      );
    }
    if (classified.action === 'membership') {
      return (
        <Button variant="outline" size="sm" onPress={goToMembership}>
          {requestErrorActionLabel('membership')!}
        </Button>
      );
    }
    if (classified.action === 'retry' && classified.retryable && onRetry) {
      return (
        <Button variant="outline" size="sm" onPress={onRetry}>
          {requestErrorActionLabel('retry')!}
        </Button>
      );
    }
    return null;
  }
  async function run(fn: () => Promise<unknown>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    setErrorCause(undefined);
    try {
      await fn();
    } catch (e) {
      // A user-cancelled exam draw is not an error; the sheet is already closed.
      if (mounted.current && !(e instanceof Error && e.message === EXAM_DRAW_CANCELLED)) {
        setErrorCause(e);
        setError(formatPracticeError(e));
      }
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function openHistory() {
    const seq = ++historyRequestSeq.current;
    setSheet('history');
    setHistoryError(undefined);
    setHistoryDeleteError(undefined);
    setHistoryLoading(true);
    try {
      const items = await listPracticeReports();
      if (!mounted.current || seq !== historyRequestSeq.current) return;
      setHistory(items);
    } catch (e) {
      if (!mounted.current || seq !== historyRequestSeq.current) return;
      if (classifyRequestError(e).category !== 'cancelled') setHistoryError(e);
    } finally {
      if (mounted.current && seq === historyRequestSeq.current) {
        setHistoryLoading(false);
      }
    }
  }
  async function openHistoryDetail(id: string) {
    const seq = ++historyRequestSeq.current;
    setSheet('history-detail');
    setHistoryDetailId(id);
    setHistoryDetailError(undefined);
    setHistoryDetail((cur) => (cur?.id === id ? cur : undefined));
    setHistoryDetailLoading(true);
    try {
      const detail = await getPracticeReport(id);
      if (!mounted.current || seq !== historyRequestSeq.current) return;
      setHistoryDetail(detail);
    } catch (e) {
      if (!mounted.current || seq !== historyRequestSeq.current) return;
      if (classifyRequestError(e).category !== 'cancelled') setHistoryDetailError(e);
    } finally {
      if (mounted.current && seq === historyRequestSeq.current) {
        setHistoryDetailLoading(false);
      }
    }
  }
  function backToHistoryList() {
    historyRequestSeq.current += 1;
    setHistoryDetailLoading(false);
    setHistoryDetail(undefined);
    setHistoryDetailId(undefined);
    setHistoryDetailError(undefined);
    setSheet('history');
  }
  function closeHistory() {
    historyRequestSeq.current += 1;
    setHistoryLoading(false);
    setHistoryDetailLoading(false);
    setHistoryDetail(undefined);
    setHistoryDetailId(undefined);
    setHistoryDetailError(undefined);
    setHistoryError(undefined);
    setHistoryDeleteError(undefined);
    setDeleteId(undefined);
    setSheet(undefined);
  }
  async function confirmDeleteHistory() {
    const targetId = deleteId;
    if (!targetId || historyDeleteBusy) return;
    const liveReport = runtime.snapshot().report;
    if (liveReport && !liveReport.endedAt && liveReport.id === targetId) return;
    const seq = ++historyRequestSeq.current;
    setHistoryDeleteBusy(true);
    setHistoryDeleteError(undefined);
    try {
      await deletePracticeReport(targetId);
      if (!mounted.current) return;
      const currentReport = runtime.snapshot().report;
      const currentVoice = voiceSnapshot();
      const voiceActive = currentVoice.status === 'connected' || currentVoice.status === 'connecting';
      if (currentReport?.endedAt && currentReport.id === targetId && !voiceActive) {
        runtime.reset();
      }
      setHistory((cur) => cur.filter((item) => item.id !== targetId));
      if (seq !== historyRequestSeq.current) return;
      setDeleteId(undefined);
      setSheet('history');
      setHistoryDeleteBusy(false);
      const items = await listPracticeReports();
      if (!mounted.current || seq !== historyRequestSeq.current) return;
      setHistory(items);
    } catch (e) {
      if (!mounted.current || seq !== historyRequestSeq.current) return;
      setHistoryDeleteError(e);
    } finally {
      if (mounted.current) setHistoryDeleteBusy(false);
    }
  }
  async function pause() {
    if (!(await stopVoiceSession()))
      throw new Error('录音尚未保存，请重试后再继续');
  }
  async function ensure() {
    if (!runtime.snapshot().report || runtime.snapshot().report?.endedAt) {
      clearVoiceConversation();
      await runtime.create('icao4', 'free', []);
    }
  }
  useEffect(() => {
    mounted.current = true;
    clearVoiceConversation();
    void run(async () => {
      const h = await listPracticeReports();
      if (!mounted.current) return;
      setHistory(h);
      if (initial.initialCategoryId) {
        const qs = await practiceScope(initial.initialCategoryId!, initial.initialTopicId);
        await runtime.create('icao4', 'list', qs);
      } else {
        const latest = h.find((v) => !v.endedAt);
        if (latest) {
          await runtime.open(latest.id);
        }
      }
    });
    return () => {
      mounted.current = false;
      examDraw.current?.abort();
      void stopVoiceSession().then((saved) => {
        if (saved) runtime.dispose();
      });
    };
  }, [runtime, initial]); // The route owns one runtime for its entire lifetime.
  useFocusEffect(
    useCallback(() => {
      if(runtime.snapshot().report)void run(()=>runtime.open(runtime.snapshot().report!.id));
      const listener = AppState.addEventListener('change', (v) => {
        if (v === 'active' && runtime.snapshot().report)
          void run(() => runtime.open(runtime.snapshot().report!.id));
      });
      return () => {
        listener.remove();
        void stopVoiceSession();
      };
    }, [runtime]),
  );
  useEffect(() => {
    setPicture(true);
  }, [current?.id]);
  useEffect(() => {
    if (!r?.deadline || r.endedAt) return;
    const tick = () => {
      const left = Math.max(
        0,
        Math.ceil((Date.parse(r.deadline!) - Date.now()) / 1000),
      );
      setSeconds(left);
      if (!left && !expiring.current) {
        expiring.current = true;
        void pause()
          .then(() => runtime.finish())
          .then(() => setSheet((cur) => (cur === 'history' || cur === 'history-detail' || cur === 'delete' ? cur : undefined)))
          .catch(() => { setErrorCause(undefined); setError('模考已到时，录音待保存，请重试结束。'); })
          .finally(() => {
            expiring.current = false;
          });
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [r?.id, r?.deadline, r?.endedAt, runtime]);
  useEffect(()=>{
    if(!r?.endedAt)return;
    void stopVoiceSession().then(saved=>{if(saved&&mounted.current)setSheet((cur) => (cur === 'history' || cur === 'history-detail' || cur === 'delete' ? cur : undefined));});
  },[r?.endedAt]);
  async function connect(consentGranted = false) {
    if (consentGranted) {
      await prepareVoiceSessionAudio();
      await acceptAiConsent();
    }
    await ensure();
    await runtime.prepareConversation();
    setSheet(undefined);
    await startVoiceSession('practice', billing.quote);
  }
  async function finish() {
    await pause();
    if (runtime.snapshot().report) await runtime.finish();
    setSheet(undefined);
  }
  async function requestStart() {
    // Prepare browser playback in the click gesture; only first-time consent
    // needs a second interaction. The actual capture still starts in connect.
    await prepareVoiceSessionAudio();
    if (DATA_ENVIRONMENT === 'testing' && await hasAiConsent()) await connect();
    else setSheet('consent');
  }
  function cancelExamDraw() {
    examDraw.current?.abort();
    setSheet(undefined);
  }
  /**
   * Cancellation boundary: until the server create request is sent (saving the
   * current answer, drawing questions) cancel/close/leave withdraw the exam and
   * nothing is created. Sending create commits it: the cancel control is removed,
   * and an exam created after the user left is the account's open exam, resumed
   * with its running timer on the next visit; cancel does not revoke it.
   */
  async function startExam() {
    const draw = new AbortController();
    const cancelled = () => draw.signal.aborted || !mounted.current;
    examDraw.current = draw;
    setExamStep('drawing');
    try {
      await pause();
      if (cancelled()) throw new Error(EXAM_DRAW_CANCELLED);
      const questions = await examQuestions(Math.random, draw.signal);
      if (cancelled()) throw new Error(EXAM_DRAW_CANCELLED);
      examDraw.current = undefined;
      setExamStep('creating');
      clearVoiceConversation();
      await runtime.create('icao4', 'exam', questions);
      if (mounted.current) setSheet('consent');
    } finally {
      if (examDraw.current === draw) examDraw.current = undefined;
      if (mounted.current) setExamStep(undefined);
    }
  }
  function reportView() {
    return r ? (
      <PracticeReportView
        report={r}
        analyzing={analyzing}
        onAnalyze={(id) => {
          void runtime.analyze(id);
        }}
        onChoose={(id) => {
          void run(async () => {
            await pause();
            await runtime.choose(id);
            setSheet(undefined);
          });
        }}
        onRemove={(id) => {
          void run(async () => {
            await pause();
            await runtime.remove(id);
          });
        }}
        onRetry={(id) => {
          void run(async () => {
            await pause();
            setRetry(id);
            setSheet('retry');
          });
        }}
      />
    ) : (
      <View style={s.empty}>
        <ClipboardList size={32} color={colors.mutedForeground} />
        <AppText variant="cardTitle">开始对练后，记录会出现在这里</AppText>
      </View>
    );
  }
  return (
    <Screen>
      <View testID="practice-page" style={s.page} onLayout={e => setLayout(e.nativeEvent.layout)}>
        <View style={s.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="返回"
            style={s.icon}
            onPress={() => {
              void run(async () => {
                await pause();
                if (runtime.snapshot().report?.endedAt) {
                  clearVoiceConversation(); runtime.reset(); setSheet(undefined);
                } else if (router.canGoBack()) router.back();
                else router.replace('/(tabs)');
              });
            }}
          >
            <ArrowLeft size={24} color={colors.foreground} />
          </Pressable>
          <AppText variant="sectionTitle" style={{ flex: 1, minWidth:100 }}>{r?.endedAt ? '对练报告' : exam ? '模拟考试' : 'AI 对练'}</AppText>
          <View style={s.headerActions}>
          {!r?.endedAt ? <>
          <Pressable accessibilityRole="button"
            accessibilityLabel={`字幕：${captions === 'all' ? '全部（考官与我）' : captions === 'mine' ? '仅我的' : '关闭'}，点按切换`}
            style={s.icon} onPress={() => setCaptions(v => v === 'all' ? 'mine' : v === 'mine' ? 'off' : 'all')}>
            {captions === 'off' ? <CaptionsOff size={23} color={colors.mutedForeground} /> : <Captions size={23} color={colors.primary} />}
            {captions === 'mine' ? <AppText variant="micro" color={colors.primary} style={s.captionBadge}>我</AppText> : null}
          </Pressable>
          {current?.image ? <Pressable
            accessibilityRole="button"
            accessibilityLabel={picture ? "隐藏题目图片" : "显示题目图片"}
            accessibilityState={{ selected: picture }}
            style={s.icon}
            onPress={() => setPicture((v) => !v)}
          >
            <ImageIcon
              size={22}
              color={
                current?.image ? colors.foreground : colors.mutedForeground
              }
            />
          </Pressable> : null}
          </> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="历史报告"
            style={s.icon}
            onPress={() => { void openHistory(); }}
          >
            <History size={22} color={colors.mutedForeground} />
          </Pressable>
          </View>
        </View>
        {r?.endedAt ? (
          <View style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={s.summary}>
            <PracticeSummary report={r} analyzing={analyzing} summarizing={summarizing} onSummarize={() => {void runtime.summarize();}} />
            {error || reportError ? (
              <View style={s.errorBox}>
                <AppText color={colors.destructive}>{error || reportError}</AppText>
                {error ? renderRequestErrorAction(errorCause) : null}
              </View>
            ) : null}
            <AppText variant="sectionTitle">全部记录</AppText>
            {reportView()}
          </ScrollView>
          <View style={s.reportFooter}><Button disabled={busy} onPress={() => { void run(async () => {
            await pause(); clearVoiceConversation(); runtime.reset(); setSheet(undefined);
          }); }}>开始新的对练</Button></View>
          </View>
        ) : <>
        <View style={s.status}>
          <Pressable accessibilityRole="button"
            accessibilityLabel={`${error || reportError || voice.message || '准备开始'}${voice.phase === 'speaking' ? '，点按打断考官' : ''}`}
            onPress={() => { if (voice.phase === 'speaking') interruptVoiceResponse(); }}
            style={[s.statusPill, active && { borderColor: colors.primary }]}>
            {busy || voice.status === 'connecting' || (active && voice.phase === 'thinking') ? <ActivityIndicator size="small" color={colors.primary} /> :
              active && voice.muted ? <MicOff size={16} color={colors.mutedForeground} /> :
              active && voice.phase === 'speaking' ? <View style={s.wave}>{[0.5, 0.8, 1, 0.8, 0.5].map((scale, i) => <View key={i} style={[s.bar, { height: 4 + (0.5 + voice.level * 0.5) * 14 * scale }]} />)}</View> :
              active && voice.message.includes('保存') ? <Check size={16} color={colors.answerCorrect} /> :
              active ? <Mic size={16} color={colors.primary} /> : <View style={s.dot} />}
            <AppText variant="caption" color={error || reportError || voice.status === 'error' ? colors.destructive : colors.foreground}>
              {error || reportError || (voice.status === 'error' ? voice.message : busy ? '正在处理…' : voice.status === 'connecting' ? '正在连接' : active ? exam ? '模拟考试中' : current?.source || current?.category === '自定义' ? '正在按计划提问' : '正在自由提问' : '准备开始')}
              {exam ? ` · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : ''}
            </AppText>
          </Pressable>
        </View>
        {(() => {
          const action = renderRequestErrorAction(
            error ? errorCause : voice.status === 'error' ? voice.errorCause : undefined,
            error ? undefined : voice.status === 'error' ? () => { void run(requestStart); } : undefined,
          );
          return action ? <View style={s.statusAction}>{action}</View> : null;
        })()}
        {picture && current?.image ? (
          <SharedMaterial
            bankId="opi"
            uri={current.image}
            label={current.imageAlt}
          />
        ) : null}
        <ScrollView
          ref={chat}
          style={{ flex: 1 }}
          contentContainerStyle={[s.chat, !voice.messages.length && { flexGrow: 1 }]}
          onScroll={(event) => {
            const { contentOffset, layoutMeasurement, contentSize } =
              event.nativeEvent;
            following.current =
              contentOffset.y + layoutMeasurement.height >=
              contentSize.height - 80;
          }}
          scrollEventThrottle={100}
          onContentSizeChange={() => {
            if (following.current)
              chat.current?.scrollToEnd({ animated: true });
          }}
        >
          {captions !== 'off'
            ? voice.messages.filter(m => captions === 'all' || m.role === 'you').map((m) => (
                <View key={`${m.role}:${m.id}`} style={{ gap: spacing[2] }}>
                  <AppText variant="caption" color={colors.mutedForeground}>
                    {m.role === 'teacher' ? '考官' : '我'}
                  </AppText>
                  <AppText
                    color={
                      m.role === 'teacher'
                        ? colors.foreground
                        : colors.mutedForeground
                    }
                  >
                    {m.text}
                  </AppText>
                </View>
              ))
            : null}
          {!active && !voice.messages.length ? (
            <View style={s.hero}>
              <View style={s.heroIcon}><Headphones size={30} color={colors.primary} /></View>
              <AppText variant="cardTitle">
                准备好就开始
              </AppText>
            </View>
          ) : null}
          {captions === 'off' && voice.messages.length ? <View style={s.empty}><CaptionsOff size={24} color={colors.mutedForeground} /><AppText variant="caption" color={colors.mutedForeground}>字幕已关闭</AppText></View> : null}
        </ScrollView>
        {active && voice.recording && voice.phase === 'listening' && !voice.muted ? (
          <Button variant="ghost" size="sm" style={s.finishUtterance} onPress={completeVoiceUtterance}>我说完了</Button>
        ) : null}
        {active ? <View style={s.controls}>
          <View style={s.controlGroup}>
            <Pressable accessibilityRole="button" accessibilityLabel={voice.muted ? '开启麦克风' : '静音麦克风'} accessibilityState={{ selected: voice.muted }}
              disabled={busy || voice.status === 'connecting'} style={s.control} onPress={() => void run(toggleVoiceMute)}>
              {voice.muted ? <MicOff size={27} color={colors.mutedForeground} /> : <Mic size={27} color={colors.primary} />}
            </Pressable><AppText variant="caption" color={colors.mutedForeground}>{voice.muted ? '已静音' : '麦克风开'}</AppText>
          </View>
          <View style={s.controlGroup}>
            <Pressable accessibilityRole="button" accessibilityLabel="结束本轮" disabled={busy || !r} style={[s.control, s.endControl]} onPress={() => void run(finish)}>
              <MicOff size={27} color={colors.primaryForeground} />
            </Pressable><AppText variant="caption" color={colors.mutedForeground}>结束</AppText>
          </View>
        </View> : <View style={s.idleControls}>
          <Button style={{ flex: 1 }} disabled={busy || (!!exam && seconds === 0)} accessibilityLabel="开始练习" leading={<MessagesSquare size={20} color={colors.primaryForeground} />} onPress={() => void run(requestStart)}>{exam || voice.messages.length ? '继续练习' : '开始练习'}</Button>
          {!exam && !voice.messages.length ? <Button style={{ flex: 1 }} variant="outline" disabled={busy} accessibilityLabel="开始模考" leading={<Clock size={20} color={colors.foreground} />} onPress={() => setSheet('exam')}>开始模考</Button> : null}
          {r && (voice.messages.length || r.attempts.length || exam) ? <Button variant="outline" disabled={busy} accessibilityLabel="结束本轮" onPress={() => void run(finish)}>结束本轮</Button> : null}
        </View>}
        {layout.width > 0 ? <PracticeRoundWidget width={layout.width} height={layout.height} done={done} total={visible.length} onPress={() => setSheet('report')} /> : null}
        </>}
      </View>
      <BottomSheet
        visible={!!sheet}
        scrollable={sheet !== 'add'}
        onClose={() => {
          if (examDraw.current) cancelExamDraw();
          else if (sheet === 'history' || sheet === 'history-detail' || sheet === 'delete') {
            if (!historyDeleteBusy) closeHistory();
          }
          else if (!busy) setSheet(undefined);
        }}
        accessibilityLabel="对练面板"
        dismissOnHandleDrag
      >
        <View style={{ gap: spacing[4] }}>
          {sheet === 'report' ? (
            <>
              <View style={s.progress}>
                <AppText variant="sectionTitle">本轮记录 · 已练 {done} 题</AppText>
                {!exam ? <Pressable accessibilityRole="button" accessibilityLabel="添加题目" style={s.icon} disabled={busy} onPress={() => setSheet('add')}><Plus size={22} color={colors.primary} /></Pressable> : null}
                <Pressable accessibilityRole="button" accessibilityLabel="收起本轮记录" style={s.icon} onPress={() => setSheet(undefined)}>
                  <ChevronDown size={22} color={colors.foreground} />
                </Pressable>
              </View>
              {reportView()}
            </>
          ) : null}
          {sheet === 'add' ? (
            <>
              <PracticeChooser
                existing={r?.questions}
                answeredIds={r?.attempts.map(a => a.questionId)}
                onBack={() => setSheet('report')}
                onCustom={!active ? () => { void run(async () => { await pause(); await ensure(); setSheet('custom'); }); } : undefined}
                onAdd={async (qs) => {
                  await ensure();
                  await runtime.add(qs);
                  setSheet('report');
                }}
              />
            </>
          ) : null}
          {sheet === 'custom' ? (
            <PracticeRecorder
              label="说出你想练习的问题"
              onSave={async (_asset, text) => {
                await runtime.add([
                  {
                    id: randomUUID(),
                    text,
                    category: '自定义',
                    kind: 'practice',
                  },
                ]);
                setSheet(undefined);
              }}
            />
          ) : null}
          {sheet === 'retry' && retry ? (
            <PracticeRecorder
              label="再次回答"
              onSave={async (asset, text) => {
                await runtime.answer(retry, asset, text);
                setSheet(r?.endedAt ? undefined : 'report');
              }}
            />
          ) : null}
          {sheet === 'consent' ? (
            <>
              <AppText variant="sectionTitle">开启语音对练</AppText>
              <AppText>
                麦克风声音和练习内容将发送给豆包实时语音服务。原始回答录音、转写和
                AI
                建议保存在你的私人报告中，可跨端回看并删除，不会自动共享给老师。
              </AppText>
              <AppText>{billing.message}</AppText>
              {renderRequestErrorAction(billing.errorCause, billing.retry)}
              <Button
                disabled={busy || !billing.ready}
                onPress={() => {
                  void run(() => connect(true));
                }}
              >
                同意并开始
              </Button>
            </>
          ) : null}
          {sheet === 'exam' ? (
            <>
              <AppText variant="sectionTitle">15 分钟 OPI 模拟考试</AppText>
              <AppText>
                从全部有权限的 OPI 题库抽取 10
                道题，按顺序作答。离线、切后台或退出仍继续计时，返回后恢复。可重听当前题，纠错和讲解在结束后查看。
              </AppText>
              <Button
                disabled={busy}
                onPress={() => {
                  void run(startExam);
                }}
              >
                {examStep === 'creating' ? '正在创建模考…' : examStep === 'drawing' ? '正在抽题…' : '抽题并开始计时'}
              </Button>
              {examStep === 'drawing' ? (
                <Button variant="outline" onPress={cancelExamDraw}>
                  取消抽题
                </Button>
              ) : null}
            </>
          ) : null}
          {sheet === 'history' ? (
            <>
              <View style={s.progress}>
                <AppText variant="sectionTitle">历史报告</AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="关闭历史报告"
                  style={s.icon}
                  onPress={closeHistory}
                >
                  <X size={22} color={colors.foreground} />
                </Pressable>
              </View>
              {historyLoading && !history.length ? (
                <View style={s.empty}>
                  <ActivityIndicator accessibilityLabel="正在读取历史报告" color={colors.primary} />
                  <AppText variant="caption" color={colors.mutedForeground}>正在读取历史报告</AppText>
                </View>
              ) : null}
              {historyError && classifyRequestError(historyError).category !== 'cancelled' ? (
                <View style={s.errorBox}>
                  <AppText accessibilityRole="alert" color={colors.destructive}>
                    {formatPracticeError(historyError, '历史报告暂时无法加载，请重试')}
                  </AppText>
                  {renderRequestErrorAction(historyError, () => { void openHistory(); })}
                </View>
              ) : null}
              {history.length ? (
                history.map((h) => {
                  const isCurrentActive = Boolean(r && !r.endedAt && h.id === r.id);
                  return (
                    <View key={h.id} style={s.history}>
                      <Button
                        style={{ flex: 1 }}
                        variant="outline"
                        onPress={() => { void openHistoryDetail(h.id); }}
                      >
                        {h.mode === 'exam' ? '模拟考试' : '口语对练'} ·{' '}
                        {new Date(h.createdAt).toLocaleDateString()} ·{' '}
                        {h.answered}/{h.total}
                        {isCurrentActive ? ' · 进行中' : h.endedAt ? '' : ' · 未结束'}
                      </Button>
                      {isCurrentActive ? (
                        <AppText variant="caption" color={colors.mutedForeground}>进行中</AppText>
                      ) : (
                        <Button
                          variant="outline"
                          onPress={() => {
                            setDeleteId(h.id);
                            setHistoryDeleteError(undefined);
                            setSheet('delete');
                          }}
                        >
                          删除
                        </Button>
                      )}
                    </View>
                  );
                })
              ) : !historyLoading && !historyError ? (
                <View style={s.empty}>
                  <ClipboardList size={28} color={colors.mutedForeground} />
                  <AppText variant="cardTitle">还没有历史报告</AppText>
                </View>
              ) : null}
            </>
          ) : null}
          {sheet === 'history-detail' ? (
            <>
              <View style={s.progress}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="返回历史列表"
                  style={s.icon}
                  onPress={backToHistoryList}
                >
                  <ArrowLeft size={22} color={colors.foreground} />
                </Pressable>
                <AppText variant="sectionTitle" style={{ flex: 1 }}>
                  {historyDetail?.mode === 'exam' ? '模拟考试报告' : '历史对练报告'}
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="关闭历史报告"
                  style={s.icon}
                  onPress={closeHistory}
                >
                  <X size={22} color={colors.foreground} />
                </Pressable>
              </View>
              {historyDetailLoading && !historyDetail ? (
                <View style={s.empty}>
                  <ActivityIndicator accessibilityLabel="正在读取历史报告详情" color={colors.primary} />
                  <AppText variant="caption" color={colors.mutedForeground}>正在读取历史报告</AppText>
                </View>
              ) : null}
              {historyDetailError && classifyRequestError(historyDetailError).category !== 'cancelled' ? (
                <View style={s.errorBox}>
                  <AppText accessibilityRole="alert" color={colors.destructive}>
                    {formatPracticeError(historyDetailError, '历史报告暂时无法加载，请重试')}
                  </AppText>
                  <View style={s.errorActions}>
                    {renderRequestErrorAction(
                      historyDetailError,
                      historyDetailId ? () => { void openHistoryDetail(historyDetailId); } : undefined,
                    )}
                    <Button variant="outline" size="sm" onPress={backToHistoryList}>
                      返回历史列表
                    </Button>
                  </View>
                </View>
              ) : null}
              {historyDetail && !historyDetailError ? (
                <>
                  <PracticeSummary
                    report={historyDetail}
                    analyzing={[]}
                    summarizing={false}
                    readOnly
                  />
                  <AppText variant="sectionTitle">全部记录</AppText>
                  <PracticeReportView
                    report={historyDetail}
                    analyzing={[]}
                    readOnly
                    disableAudioPlayback={active}
                  />
                </>
              ) : null}
            </>
          ) : null}
          {sheet === 'delete' ? (
            <>
              <AppText variant="sectionTitle">删除这份报告？</AppText>
              <AppText>这份报告的全部录音、转写和建议将被删除。</AppText>
              {historyDeleteError && classifyRequestError(historyDeleteError).category !== 'cancelled' ? (
                <View style={s.errorBox}>
                  <AppText accessibilityRole="alert" color={colors.destructive}>
                    {formatPracticeError(historyDeleteError, '删除失败，请重试')}
                  </AppText>
                  {renderRequestErrorAction(historyDeleteError)}
                </View>
              ) : null}
              <Button
                variant="destructive"
                disabled={historyDeleteBusy}
                onPress={() => { void confirmDeleteHistory(); }}
              >
                删除整份报告
              </Button>
              <Button
                variant="outline"
                disabled={historyDeleteBusy}
                onPress={() => {
                  setHistoryDeleteError(undefined);
                  setSheet('history');
                }}
              >
                返回
              </Button>
            </>
          ) : null}
          {error && sheet !== 'history' && sheet !== 'history-detail' && sheet !== 'delete' ? (
            <View style={s.errorBox}>
              <AppText accessibilityRole="alert" color={colors.destructive}>
                {error}
              </AppText>
              {renderRequestErrorAction(errorCause)}
            </View>
          ) : null}
        </View>
      </BottomSheet>
    </Screen>
  );
}
const s = StyleSheet.create({
  page: { flex: 1, minHeight: 0 },
  headerActions: { flexDirection:'row', alignItems:'center', marginLeft:'auto' },
  header: {
    flexWrap: 'wrap',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[2],
  },
  icon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summary: { gap: spacing[6], paddingVertical: spacing[5], width: '100%', maxWidth: 800, alignSelf: 'center' },
  reportFooter: { paddingTop: spacing[3], paddingBottom: spacing[6] },
  finishUtterance: { alignSelf: 'center', minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radii.full, paddingHorizontal: spacing[4] },
  chat: { gap: spacing[5], paddingVertical: spacing[6] },
  empty: { gap: spacing[4], paddingVertical: spacing[8], alignItems: 'center' },
  status: { alignItems: 'center', paddingTop: spacing[3], paddingBottom: spacing[4], minHeight: 58 },
  statusPill: { minHeight: 34, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingHorizontal: spacing[4], paddingVertical: spacing[2], borderRadius: radii.full, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.card },
  dot: { width: 7, height: 7, borderRadius: radii.full, backgroundColor: colors.mutedForeground },
  wave: { height: 20, flexDirection: 'row', alignItems: 'center', gap: 2 },
  bar: { width: 2, borderRadius: radii.full, backgroundColor: colors.primary },
  captionBadge: { position: 'absolute', right: 1, bottom: 1 },
  hero: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: spacing[4], paddingBottom: spacing[8] },
  heroIcon: { width: 64, height: 64, borderRadius: radii.full, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.muted },
  idleControls: { flexDirection: 'row', gap: spacing[3], paddingTop: spacing[4], paddingBottom: spacing[8] },
  controlGroup: { alignItems: 'center', gap: spacing[2] },
  endControl: { backgroundColor: colors.destructive, borderColor: colors.destructive },
  progress: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing[2],
    flexWrap: 'wrap',
  },
  controls: {
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    paddingTop: spacing[4], paddingBottom: spacing[8],
  },
  control: {
    width: 60,
    height: 60,
    borderRadius: radii.full,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, ...shadows.floating,
    alignItems: 'center',
    justifyContent: 'center',
  },
  history: { flexDirection: 'row', gap: spacing[2], alignItems: 'center' },
  errorBox: { gap: spacing[2], alignItems: 'flex-start' },
  errorActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2], alignItems: 'center' },
  statusAction: { alignItems: 'center', paddingBottom: spacing[2] },
});
