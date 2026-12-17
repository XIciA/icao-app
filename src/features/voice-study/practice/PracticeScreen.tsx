import { DATA_ENVIRONMENT } from '@/config/data-environment';
import { StatusBar } from 'expo-status-bar';
import { PracticeOrb, PracticeStudio, stageBackground, stageMuted } from './PracticeStudio';
import { PracticeReportLayout } from './PracticeReportLayout';
import { historyTitle, PracticeHistory, type HistoryFilter } from './PracticeHistory';
import { useLocalBack } from '@/components/navigation/useLocalBack';
import { useVoiceBillingQuote } from '../voice-billing';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  Alert,
  View,
  Pressable,
  ScrollView,
  StyleSheet,
  AppState,
  ActivityIndicator,
} from 'react-native';
import { useFocusEffect, useRouter as useExitRouter } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import type {
  PracticeReport,
  PracticeReportSummary,
} from '@icao/contracts/voice-practice';
import { Screen, AppText, BottomSheet, Button } from '@/components/ui';
import { EmptyState, InlineLoadingState } from '@/components/states/EmptyState';
import {
  ChevronLeft,
  ChevronDown,
  ClipboardList,
  Mic,
  MicOff,
  ImageIcon,
  History,
  Plus,
  Captions,
  CaptionsOff,
  Phone,
  Play,
  Clock,
  Check,
  RefreshCw,
  X,
} from '@/components/ui/icons';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import {
  classifyRequestError,
  formatInlineRequestError,
  requestErrorActionLabel,
} from '@/platform/request-error';
import { colors, spacing } from '@/theme';
import { hasAiConsent, acceptAiConsent, getLearningReviewPricing } from '@/features/ai/ai-client.native';
import { AI_REVIEW_CONSENT_DESCRIPTION } from '@/features/ai/ai-consent-description';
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
  conversationSnapshot,
} from '../voice-session';
import {
  cancelPracticeReviews,
  enqueuePracticeReview,
  mergePracticeReview,
  watchPracticeReviews,
  type ReviewProgress,
} from './review-queue';
import { PracticeRuntime } from './runtime';
import { PracticeRoundWidget } from './PracticeRoundWidget';
import { PracticeChooser } from './PracticeChooser';
import { PracticeRecorder } from './PracticeRecorder';
import { PracticeReportView } from './PracticeReportView';
import { PracticeSummary } from './PracticeSummary';
import { EXAM_DRAW_CANCELLED, examQuestions, practiceScope, practiceSelection } from './catalog';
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
  | undefined;
type Operation = 'connect' | 'leave' | 'finish' | 'other';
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
  initialHistory?: boolean;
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
  initialHistory,
  initialCategoryId,
  initialTopicId,
}: {
  initialHistory?: boolean;
  initialCategoryId?: string;
  initialTopicId?: string;
}) {
  const initial = useRef({initialHistory,initialCategoryId,initialTopicId}).current;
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
      conversationSnapshot,
      conversationSnapshot,
    ),
    router = useAppRouter();
  const exitRouter = useExitRouter();
  const exitDispatched = useRef(false);
  const [sheet, setSheet] = useState<Sheet>(initialHistory ? 'history' : undefined),
    [selectedTopics, setSelectedTopics] = useState<string[]>([]),
    [captions, setCaptions] = useState<'all' | 'mine' | 'off'>('all'),
    [picture, setPicture] = useState(true),
    [pending, setPending] = useState<Operation>(),
    [retrySave, setRetrySave] = useState<'leave' | 'finish'>(),
    [error, setError] = useState(''),
    [errorCause, setErrorCause] = useState<unknown>(),
    [closingHistory, setClosingHistory] = useState(false),
    [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all'),
    [history, setHistory] = useState<PracticeReportSummary[]>([]),
    [historyLoading, setHistoryLoading] = useState(false),
    [historyError, setHistoryError] = useState<unknown>(),
    [historyDetail, setHistoryDetail] = useState<PracticeReport>(),
    [historyDetailId, setHistoryDetailId] = useState<string>(),
    [historyReview, setHistoryReview] = useState<ReviewProgress>(),
    [historyDetailLoading, setHistoryDetailLoading] = useState(false),
    [historyDetailError, setHistoryDetailError] = useState<unknown>(),
    [historyDeleteBusy, setHistoryDeleteBusy] = useState(false),
    [historyDeleteError, setHistoryDeleteError] = useState<unknown>(),
    [retry, setRetry] = useState<string>(),
    [deleteId, setDeleteId] = useState<string>(),
    [connectedAt, setConnectedAt] = useState<number>(),
    [seconds, setSeconds] = useState(900),
    [examStep, setExamStep] = useState<'drawing' | 'creating'>();
  const [layout, setLayout] = useState({ width: 0, height: 0 });
  const billing = useVoiceBillingQuote(sheet === 'consent');
  const mounted = useRef(true),
    voiceStartGeneration = useRef(0),
    working = useRef<{ kind: Operation } | undefined>(undefined),
    deleting = useRef(false),
    ownsVoice = useRef(!initialHistory),
    expiring = useRef(false),
    chat = useRef<ScrollView>(null),
    following = useRef(true),
    examDraw = useRef<AbortController | undefined>(undefined),
    historyRequestSeq = useRef(0);
  const reviewPrompt = useRef(0);
  const busy = !!pending,
    canCancel = pending === 'connect' || (!busy && voice.status === 'connecting'),
    active = voice.status === 'connected' || voice.status === 'connecting',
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
  async function run(fn: () => Promise<unknown>, kind: Operation = 'other') {
    if (working.current && !(kind === 'leave' && working.current.kind === 'connect')) return;
    // Back can interrupt permission prompts and network waits. A late response
    // from the interrupted operation must not unlock a pending save or exit.
    const operation = { kind };
    working.current = operation;
    setPending(kind);
    setRetrySave(undefined);
    setError('');
    setErrorCause(undefined);
    try {
      await fn();
    } catch (e) {
      // A user-cancelled exam draw is not an error; the sheet is already closed.
      if (mounted.current && working.current === operation && !(e instanceof Error && e.message === EXAM_DRAW_CANCELLED)) {
        setErrorCause(e);
        setError(formatPracticeError(e));
      }
    } finally {
      if (working.current === operation) {
        working.current = undefined;
        if (mounted.current) setPending(undefined);
      }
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
    setHistoryLoading(false);
    setSheet('history-detail');
    setHistoryDetailId(id);
    setHistoryReview(cur => historyDetailId === id ? cur : undefined);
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
  useEffect(() => {
    if (!historyDetailId) return;
    return watchPracticeReviews(historyDetailId, progress => {
      setHistoryReview(progress);
    });
  }, [historyDetailId]);
  async function requestReview(report: PracticeReport, attemptId?: string) {
    const token = ++reviewPrompt.current;
    const seq = historyRequestSeq.current;
    const stillCurrent = voiceStartGuard();
    const valid = () => token === reviewPrompt.current && stillCurrent() && seq === historyRequestSeq.current &&
      (sheet === 'history-detail' || (runtime.snapshot().report?.id === report.id &&
        runtime.snapshot().report?.revision === report.revision));
    try {
      const [pricing, consent] = await Promise.all([getLearningReviewPricing(), hasAiConsent()]);
      if (!valid()) return;
      const count = attemptId ? 1 : report.attempts.filter(a => !a.analysis).length;
      const rate = pricing.costs.opi_refinement;
      const scope = attemptId ? '只生成本次回答的点评' : count ? `补齐 ${count} 条点评并生成 1 份总评` : '生成 1 份总评';
      let accepted = false;
      Alert.alert(attemptId ? '生成本次点评？' : '继续生成本轮点评？',
        `${scope}。按当前 AI 点数规则，${attemptId ? '本次点评' : '每条点评和每份总评各'} ${rate} 点，预计消耗 ${rate * (count + (attemptId ? 0 : 1))} 点。\n${AI_REVIEW_CONSENT_DESCRIPTION}`, [
        { text: '取消', style: 'cancel' },
        { text: consent ? '继续生成' : '同意并生成', onPress: async () => {
          if (accepted || !valid()) return;
          accepted = true;
          try {
            if (!consent) await acceptAiConsent();
            if (valid()) await enqueuePracticeReview(report, attemptId);
          } catch {
            if (valid()) Alert.alert('未能生成点评', '请检查 AI 授权或网络后重试。');
          }
        } },
      ]);
    } catch {
      if (valid()) Alert.alert('暂时无法读取 AI 点数规则', '未提交点评，请稍后重试。');
    }
  }
  function backToHistoryList() {
    historyRequestSeq.current += 1;
    setHistoryDetailLoading(false);
    setHistoryDetail(undefined);
    setHistoryDetailId(undefined);
    setHistoryReview(undefined);
    setHistoryDetailError(undefined);
    setSheet('history');
  }
  function closeHistory() {
    if (historyDeleteBusy) return;
    historyRequestSeq.current += 1;
    setHistoryLoading(false);
    setHistoryDetailLoading(false);
    setHistoryDetail(undefined);
    setHistoryDetailId(undefined);
    setHistoryReview(undefined);
    setHistoryDetailError(undefined);
    setHistoryError(undefined);
    setHistoryDeleteError(undefined);
    setDeleteId(undefined);
    setHistoryFilter('all');
    if (!ownsVoice.current) setClosingHistory(true);
    else setSheet(undefined);
  }
  function promptDeleteHistory(targetId: string) {
    if (!targetId || historyDeleteBusy) return;
    const liveReport = runtime.snapshot().report;
    if (liveReport && !liveReport.endedAt && liveReport.id === targetId) return;
    if (!ownsVoice.current && history.find(item => !item.endedAt)?.id === targetId) return;
    const target = history.find((item) => item.id === targetId);
    if (!target) return;
    const label = historyTitle(target);
    const seq = historyRequestSeq.current;
    const stillCurrent = voiceStartGuard();
    Alert.alert(
      '删除这份报告？',
      `「${label}」的全部录音、转写和建议将被删除，且不可恢复。`,
      [
        { text: '取消', style: 'cancel' },
        { text: '删除整份报告', style: 'destructive', onPress: () => { if (stillCurrent() && seq === historyRequestSeq.current) void confirmDeleteHistory(targetId); } },
      ],
    );
  }
  async function confirmDeleteHistory(targetId: string) {
    if (!targetId || historyDeleteBusy) return;
    const liveReport = runtime.snapshot().report;
    if (liveReport && !liveReport.endedAt && liveReport.id === targetId) return;
    if (!ownsVoice.current && history.find(item => !item.endedAt)?.id === targetId) return;
    if (deleting.current || !mounted.current) return;
    deleting.current = true;
    const seq = ++historyRequestSeq.current;
    setHistoryLoading(false);
    setDeleteId(targetId);
    setHistoryDeleteBusy(true);
    setHistoryDeleteError(undefined);
    try {
      await deletePracticeReport(targetId);
      cancelPracticeReviews(targetId);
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
      void openHistory();
    } catch (e) {
      if (!mounted.current || seq !== historyRequestSeq.current) return;
      setHistoryDeleteError(e);
    } finally {
      deleting.current = false;
      if (mounted.current) setHistoryDeleteBusy(false);
    }
  }
  async function pause(retryAction?: 'leave' | 'finish') {
    if (!(await stopVoiceSession())) {
      if (mounted.current) setRetrySave(retryAction);
      throw new Error('录音尚未保存，请重试后再继续');
    }
  }
  async function ensure(stillCurrent = () => mounted.current) {
    if (!runtime.snapshot().report || runtime.snapshot().report?.endedAt) {
      clearVoiceConversation();
      const questions = selectedTopics.length ? await practiceSelection(selectedTopics) : [];
      if (!stillCurrent()) return;
      if (selectedTopics.length) await runtime.create('icao4', 'list', questions, selectedTopics);
      else await runtime.create('icao4', 'free', questions);
    }
  }
  async function resumeFromHistory(id: string) {
    // Restore the selected queue only. Microphone/billing still require "继续练习".
    if (working.current || active || historyDetail?.id !== id || historyDetail.endedAt || (r && !r.endedAt)) return;
    const seq = ++historyRequestSeq.current;
    working.current = { kind: 'other' };
    setPending('other');
    try {
      const latest = await runtime.open(id);
      if (!mounted.current || seq !== historyRequestSeq.current) return;
      ownsVoice.current = true;
      if (!latest.endedAt) clearVoiceConversation();
      setHistoryDetail(undefined);
      setHistoryDetailId(undefined);
      setHistoryReview(undefined);
      setSheet(undefined);
    } catch (e) {
      if (mounted.current && seq === historyRequestSeq.current) setHistoryDetailError(e);
    } finally {
      working.current = undefined;
      if (mounted.current) setPending(undefined);
    }
  }
  useEffect(() => {
    mounted.current = true;
    if (initial.initialHistory) {
      void openHistory();
    } else {
      clearVoiceConversation();
      // Ordinary entry always lands in the topic chooser. Only a targeted
      // question route may create a queue before the learner presses Start.
      const category = initial.initialCategoryId;
      if (category) void run(async () => {
        const stillCurrent = voiceStartGuard();
        const qs = await practiceScope(category, initial.initialTopicId);
        if (stillCurrent()) await runtime.create('icao4', 'list', qs);
      }, 'connect');
    }
    return () => {
      mounted.current = false;
      historyRequestSeq.current += 1;
      voiceStartGeneration.current += 1;
      examDraw.current?.abort();
      if (ownsVoice.current) void stopVoiceSession().then((saved) => {
        if (saved && !mounted.current) runtime.dispose();
      });
      else runtime.dispose();
    };
  }, [runtime, initial]);
  useFocusEffect(
    useCallback(() => {
      exitDispatched.current = false;
      function refresh() {
        const current = runtime.snapshot().report;
        if (ownsVoice.current && current) void run(() => runtime.open(current.id));
      }
      refresh();
      const listener = AppState.addEventListener('change', (v) => {
        if (v === 'background') voiceStartGeneration.current += 1;
        if (v === 'active') refresh();
      });
      return () => {
        voiceStartGeneration.current += 1;
        listener.remove();
        if (ownsVoice.current) void stopVoiceSession();
      };
    }, [runtime]),
  );
  useEffect(() => {
    setConnectedAt(voice.status === 'connected' && !exam && ownsVoice.current ? Date.now() : undefined);
  }, [voice.status, exam, initial]);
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
      if (!left && !expiring.current && working.current?.kind !== 'finish' && working.current?.kind !== 'leave') {
        expiring.current = true;
        void pause()
          .then(() => runtime.finish())
          .then(() => setSheet((cur) => (cur === 'history' || cur === 'history-detail' ? cur : undefined)))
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
    void stopVoiceSession().then(saved=>{if(saved&&mounted.current)setSheet((cur) => (cur === 'history' || cur === 'history-detail' ? cur : undefined));});
  },[r?.endedAt]);
  // Audio preparation can finish after the learner has left. A pending start
  // cannot grant consent to a replacement account or reopen a stopped call.
  function voiceStartGuard() {
    const generation = voiceStartGeneration.current;
    const owner = getNativeCommerceEnvironmentState();
    return () => {
      const latest = getNativeCommerceEnvironmentState();
      return mounted.current && generation === voiceStartGeneration.current
        && latest.status === 'active' && latest.accountId === owner.accountId && latest.generation === owner.generation;
    };
  }
  async function connect(consentGranted = false, guard = voiceStartGuard()) {
    // A resumed exam may expire while the audio permission dialog is open.
    // Never apply its consent to a replacement free practice session.
    const stillCurrent = () => {
      if (!guard()) return false;
      const current = runtime.snapshot().report;
      return (!r || current?.id === r.id) && !current?.endedAt &&
        (!current?.deadline || Date.parse(current.deadline) > Date.now());
    };
    if (!stillCurrent()) return;
    if (consentGranted) {
      await prepareVoiceSessionAudio();
      if (!stillCurrent()) return;
      await acceptAiConsent();
    }
    if (!stillCurrent()) return;
    await ensure(stillCurrent);
    if (!stillCurrent()) return;
    await runtime.prepareConversation();
    if (!stillCurrent()) return;
    runtime.authorizeConversation();
    setSheet(undefined);
    await startVoiceSession('practice', billing.quote);
  }
  async function finish() {
    await pause('finish');
    if (runtime.snapshot().report) await runtime.finish();
    setSheet(undefined);
  }
  function requestFinish() {
    if (!r || working.current || expiring.current || r.endedAt) return;
    if (!exam) { void run(finish, 'finish'); return; }
    const stillCurrent = voiceStartGuard();
    let decided = false;
    Alert.alert('结束本次模拟考试？', '结束后不能继续作答，已完成的回答会保留。', [
      { text: '继续作答', style: 'cancel', onPress: () => { decided = true; } },
      { text: '确认结束', style: 'destructive', onPress: () => {
        const latest = runtime.snapshot().report;
        if (decided || !stillCurrent() || expiring.current || latest?.id !== r.id || latest.endedAt) return;
        decided = true;
        void run(finish, 'finish');
      } },
    ]);
  }
  function requestLeave() {
    if (exitDispatched.current) return;
    void run(async () => {
      const leaving = ++voiceStartGeneration.current;
      setSheet(undefined);
      // stopVoiceSession also invalidates a pending socket or microphone start.
      await pause('leave');
      if (!mounted.current || leaving !== voiceStartGeneration.current) return;
      if (runtime.snapshot().report?.endedAt) {
        clearVoiceConversation();
        runtime.reset();
        setSelectedTopics([]);
        return;
      }
      exitDispatched.current = true;
      if (exitRouter.canGoBack()) exitRouter.back();
      else exitRouter.replace('/(tabs)');
    }, 'leave');
  }
  async function requestStart() {
    // Prepare browser playback in the click gesture; only first-time consent
    // needs a second interaction. The actual capture still starts in connect.
    const stillCurrent = voiceStartGuard();
    await prepareVoiceSessionAudio();
    if (!stillCurrent()) return;
    if (DATA_ENVIRONMENT === 'testing' && await hasAiConsent()) await connect(false, stillCurrent);
    else if (stillCurrent()) setSheet('consent');
  }
  function cancelExamDraw() {
    examDraw.current?.abort();
    setSheet(undefined);
  }
  /**
   * Cancellation boundary: until the server create request is sent (saving the
   * current answer, drawing questions) cancel/close/leave withdraw the exam and
   * nothing is created. Sending create commits it: the cancel control is removed,
   * and an exam created after the user left stays in history with its running
   * timer until resumed or expired; cancel does not revoke it.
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
  function reportView(queue = false) {
    return r ? (
      <PracticeReportView
        report={r}
        queue={queue}
        busy={busy}
        disableAudioPlayback={active}
        analyzing={analyzing}
        onAnalyze={(id) => {
          void requestReview(r, id);
        }}
        onChoose={(id) => {
          void run(async () => {
            const stillCurrent = voiceStartGuard();
            await pause();
            if (!stillCurrent() || runtime.snapshot().report?.id !== r.id) return;
            await runtime.choose(id);
            if (!stillCurrent()) return;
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
  const detailWithReviews = historyDetail && mergePracticeReview(historyDetail, historyReview?.result);
  const historyPage = sheet === 'history' || sheet === 'history-detail';
  useLocalBack(Boolean(!closingHistory && historyPage && (ownsVoice.current || sheet !== 'history')), () => {
    if (historyDeleteBusy || busy) return;
    if (sheet === 'history-detail') backToHistoryList();
    else closeHistory();
  }, sheet);
  // Remove the detail back handler before dismissing the dedicated history route.
  useEffect(() => {
    if (!closingHistory || exitDispatched.current) return;
    exitDispatched.current = true;
    if (exitRouter.canGoBack()) exitRouter.back();
    else exitRouter.replace('/(tabs)/discover');
  }, [closingHistory, exitRouter]);
  if (historyPage) return <Screen scroll contentStyle={sheet === 'history-detail' ? StyleSheet.flatten([s.historyPage, s.historyDetail]) : s.historyPage}>
    <StatusBar style="dark" />
          {sheet === 'history' ? (
            <>
              <View style={s.header}>
                <Pressable accessibilityRole="button" accessibilityLabel="关闭历史报告" disabled={historyDeleteBusy} style={[s.icon, historyDeleteBusy && s.controlDisabled]} onPress={closeHistory}>
                  <ChevronLeft size={20} color={colors.foreground} />
                </Pressable>
                <AppText style={s.headerTitle}>AI 口语对练历史报告</AppText>
                <Pressable accessibilityRole="button" accessibilityLabel="刷新历史报告" disabled={historyLoading || historyDeleteBusy} style={[s.icon, (historyLoading || historyDeleteBusy) && s.controlDisabled]} onPress={() => void openHistory()}>
                  <RefreshCw size={18} color={colors.foreground} />
                </Pressable>
              </View>
              {historyDeleteError && classifyRequestError(historyDeleteError).category !== 'cancelled' ? (
                <View style={s.inlineErrorBanner}>
                  <AppText accessibilityRole="alert" color={colors.destructive} variant="caption">
                    {formatPracticeError(historyDeleteError, '删除失败，请重试')}
                  </AppText>
                  <View style={s.errorActions}>
                    {renderRequestErrorAction(
                      historyDeleteError,
                      deleteId ? () => { void confirmDeleteHistory(deleteId); } : undefined,
                    )}
                  </View>
                </View>
              ) : null}
              {historyLoading && !history.length ? (
                <InlineLoadingState label="正在读取历史报告" />
              ) : null}
              {historyError && classifyRequestError(historyError).category !== 'cancelled' ? (
                <View style={s.inlineErrorBanner}>
                  <AppText accessibilityRole="alert" color={colors.destructive} variant="caption">
                    {formatPracticeError(historyError, '历史报告暂时无法加载，请重试')}
                  </AppText>
                  {renderRequestErrorAction(historyError, () => { void openHistory(); })}
                </View>
              ) : null}
              {history.length ? (
                <PracticeHistory items={history} filter={historyFilter} onFilter={setHistoryFilter}
                  currentId={!ownsVoice.current ? history.find(item => !item.endedAt)?.id : r && !r.endedAt ? r.id : undefined}
                  deletingId={historyDeleteBusy ? deleteId : undefined}
                  busy={historyDeleteBusy}
                  onOpen={id => void openHistoryDetail(id)}
                  onDelete={promptDeleteHistory} />
              ) : !historyLoading && !historyError ? (
                <EmptyState icon={ClipboardList} title="还没有历史报告" description="完成自由练习或模拟考试后，报告会自动保存在这里。" />
              ) : null}
            </>
          ) : null}
          {sheet === 'history-detail' ? (
            <>
              <View style={s.progress}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="返回历史列表"
                  disabled={busy}
                  style={s.icon}
                  onPress={backToHistoryList}
                >
                  <ChevronLeft size={22} color={colors.foreground} />
                </Pressable>
                <AppText variant="sectionTitle" style={{ flex: 1 }}>
                  {historyDetail?.mode === 'exam' ? '模拟考试报告' : '历史对练报告'}
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="关闭历史报告"
                  disabled={busy}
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
              {detailWithReviews && !historyDetailError ? (
                <>
                  {!active && !detailWithReviews.endedAt && (!r || r.endedAt) ? (
                    <Button disabled={busy} onPress={() => void resumeFromHistory(detailWithReviews.id)}>
                      {busy ? '正在恢复练习…' : '继续这次练习'}
                    </Button>
                  ) : null}
                  <PracticeReportLayout summary={<>
                    <PracticeSummary
                      report={detailWithReviews}
                      analyzing={historyReview?.analyzing ?? []}
                      summarizing={!!historyReview?.summarizing}
                      readOnly
                    />
                    {historyReview?.error ? <AppText accessibilityRole="alert" color={colors.destructive}>{historyReview.error}</AppText> : null}
                    {!active && detailWithReviews.endedAt && !detailWithReviews.overall && detailWithReviews.attempts.length > 0
                      && !historyReview?.analyzing.length && !historyReview?.summarizing ? (
                      <Button variant="outline" onPress={() => void requestReview(detailWithReviews)}>继续生成点评与总评</Button>
                    ) : null}
                  </>}>
                  <PracticeReportView
                    report={detailWithReviews}
                    analyzing={[]}
                    readOnly
                    disableAudioPlayback={active}
                  />
                  </PracticeReportLayout>
                </>
              ) : null}
            </>
          ) : null}
  </Screen>;
  const studio = !r && !active;
  const dark = !r?.endedAt;
  const issue = error || reportError || (voice.status === 'error' ? voice.message : '');
  const errorAction = retrySave ? (
    <Button variant="secondary" size="sm" disabled={busy} onPress={retrySave === 'leave' ? requestLeave : requestFinish}>
      {retrySave === 'leave' ? '重试保存并返回' : '重试保存并结束'}
    </Button>
  ) : renderRequestErrorAction(
    error ? errorCause : voice.status === 'error' ? voice.errorCause : undefined,
    error ? undefined : voice.status === 'error' ? () => void run(requestStart, 'connect') : undefined,
  );
  const stateText = busy ? '正在处理…' : voice.status === 'connecting' ? '正在连接'
    : !active ? '准备开始' : voice.muted ? '麦克风已静音' : voice.phase === 'speaking' ? 'ICAO 考官提问中'
    : voice.phase === 'thinking' ? '正在准备追问…' : '正在聆听你的回答…';
  return (
    <Screen canvas={dark ? stageBackground : colors.card}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <View testID="practice-page" style={s.page} onLayout={e => setLayout(e.nativeEvent.layout)}>
        <View style={s.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="返回" disabled={busy && !canCancel}
            style={[s.icon, dark && s.darkControl, busy && !canCancel && s.controlDisabled]} onPress={requestLeave}>
            <ChevronLeft size={20} color={dark ? 'white' : colors.foreground} />
          </Pressable>
          <View style={s.titleSpace}>
            {r?.endedAt || studio ? <AppText style={s.headerTitle} color={dark ? 'white' : colors.foreground}>
              {r?.endedAt ? '对练报告' : 'AI 口语对练'}
            </AppText> : <Pressable accessibilityRole="button" accessibilityLabel={voice.phase === 'speaking' ? '点按打断考官' : stateText}
              onPress={() => { if (voice.phase === 'speaking') interruptVoiceResponse(); }}
              style={[s.statusPill, exam && s.examPill]}>
              <View style={[s.dot, exam && s.examDot]} />
              <AppText style={s.statusText} color={exam ? '#FF9F0A' : '#30D158'}>{exam ? '模拟考试' : '自由练习'}</AppText>
              {exam ? <AppText style={s.statusText} color="#FF9F0A">{minutesSeconds(seconds)}</AppText>
                : connectedAt != null && <CallTime since={connectedAt} />}
            </Pressable>}
          </View>
          <View style={s.headerActions}>
            {dark && !studio && <>
              {current?.image && <Pressable accessibilityRole="button" accessibilityLabel={picture ? '隐藏题目图片' : '显示题目图片'}
                accessibilityState={{ selected: picture }} style={[s.icon, s.darkControl]} onPress={() => setPicture(v => !v)}>
                <ImageIcon size={18} color={picture ? 'white' : stageMuted} />
              </Pressable>}
              <Pressable accessibilityRole="button"
                accessibilityLabel={'字幕：' + (captions === 'all' ? '全部（考官与我）' : captions === 'mine' ? '仅我的' : '关闭') + '，点按切换'}
                style={[s.icon, s.darkControl]} onPress={() => setCaptions(v => v === 'all' ? 'mine' : v === 'mine' ? 'off' : 'all')}>
                {captions === 'off' ? <CaptionsOff size={19} color={stageMuted} /> : <Captions size={19} color="white" />}
                {captions === 'mine' && <AppText variant="micro" color="white" style={s.captionBadge}>我</AppText>}
              </Pressable>
            </>}
            <Pressable accessibilityRole="button" accessibilityLabel="历史报告" disabled={busy} style={[s.icon, dark && s.darkControl]} onPress={() => void openHistory()}>
              <History size={19} color={dark ? 'white' : colors.foreground} />
            </Pressable>
          </View>
        </View>
        {r?.endedAt ? (
          <View style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={s.summary}>
            <PracticeReportLayout summary={<><PracticeSummary report={r} analyzing={analyzing} summarizing={summarizing} onSummarize={() => void requestReview(r)} />
            {error || reportError ? (
              <View style={s.errorBox}>
                <AppText color={colors.destructive}>{error || reportError}</AppText>
                {error ? renderRequestErrorAction(errorCause) : null}
              </View>
            ) : null}
            </>}>
              {reportView()}
            </PracticeReportLayout>
          </ScrollView>
          <View style={s.reportFooter}><Button disabled={busy} onPress={() => { void run(async () => {
            await pause(); clearVoiceConversation(); runtime.reset(); setSelectedTopics([]); setSheet(undefined);
          }); }}>开始新的对练</Button></View>
          </View>
        ) : studio ? (
          <PracticeStudio selected={selectedTopics} onSelect={setSelectedTopics} busy={busy} onStart={() => void run(requestStart, 'connect')} onExam={() => setSheet('exam')}>
            {issue ? <AppText style={s.errorText} accessibilityRole="alert">{issue}</AppText> : null}
            {errorAction}
          </PracticeStudio>
        ) : <View style={s.call}>
        <ScrollView
          ref={chat}
          style={{ flex: 1 }}
          contentContainerStyle={s.chat}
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
          <View style={s.hero}>
            <PracticeOrb speaking={active && !voice.muted && (voice.phase === 'speaking' || voice.recording)} />
            <AppText style={s.state}>{stateText}</AppText>
            {current && <AppText style={s.topic}>{[current.category, current.topic].filter(Boolean).join(' · ')}</AppText>}
            {voice.phase === 'speaking' && <AppText style={s.topic}>轻点上方状态可打断考官</AppText>}
            {issue && !retrySave ? <AppText style={s.errorText} accessibilityRole="alert">{issue}</AppText> : null}
            {!retrySave && errorAction}
          </View>
          {picture && current?.image && <SharedMaterial bankId="opi" uri={current.image} label={current.imageAlt} />}
          {captions !== 'off' ? (() => {
            const visibleMessages = voice.messages.filter(m => captions === 'all' || m.role === 'you');
            return visibleMessages.map((m, index) => {
              const isYou = m.role === 'you';
              const sameAsPrev = index > 0 && visibleMessages[index - 1].role === m.role;
              return (
                <View key={m.role + ':' + m.id} style={[s.bubbleRow, isYou ? s.bubbleRowYou : s.bubbleRowTeacher, sameAsPrev ? s.bubbleFollowUp : null]}>
                  {!sameAsPrev ? (
                    <AppText style={[s.captionTitle, isYou ? s.captionTitleYou : s.captionTitleTeacher]}>
                      {isYou ? '我' : '考官'}
                    </AppText>
                  ) : null}
                  <View style={[s.bubble, isYou ? s.bubbleYou : s.bubbleTeacher]}>
                    <AppText style={s.captionText}>{m.text}</AppText>
                  </View>
                </View>
              );
            });
          })() : <AppText style={s.topic}>字幕已关闭</AppText>}
        </ScrollView>
        {retrySave && <View style={s.saveRetry}>
          <AppText style={s.errorText} accessibilityRole="alert">{issue}</AppText>
          {errorAction}
        </View>}
        {active && voice.recording && !voice.muted && voice.phase === 'listening' && <MicrophoneLevel />}
        <View style={s.turnSlot}>
          {active && voice.recording && voice.phase === 'listening' && !voice.muted && (
            <Pressable accessibilityRole="button" style={s.finishUtterance} onPress={completeVoiceUtterance}>
              <Check color="white" size={14} /><AppText style={s.turnLabel}>我说完了</AppText>
            </Pressable>
          )}
        </View>
        {active ? <>
          <View style={s.controls}>
            <View style={s.controlGroup}>
              <Pressable accessibilityRole="button" accessibilityLabel={voice.muted ? '开启麦克风' : '静音麦克风'} accessibilityState={{ selected: voice.muted }}
                disabled={busy || voice.status === 'connecting'} style={[s.control, !voice.muted && s.liveControl]} onPress={() => void run(toggleVoiceMute)}>
                {voice.muted ? <MicOff size={25} color="#11131A" /> : <Mic size={25} color="white" />}
              </Pressable>
              <AppText style={s.dockLabel}>{voice.muted ? '已静音' : '麦克风开'}</AppText>
            </View>
            <View style={s.controlGroup}>
              <Pressable accessibilityRole="button" accessibilityLabel={canCancel ? '取消连接并返回' : '结束本轮'} disabled={!canCancel && (busy || !r)}
                style={({ pressed }) => [s.control, s.endControl, !canCancel && (busy || !r) && s.controlDisabled, pressed && s.controlPressed]}
                onPress={canCancel ? requestLeave : requestFinish}>
                <View pointerEvents="none" style={s.hangup}>
                  <Phone size={23} color="#FFFFFF" strokeWidth={2} />
                </View>
              </Pressable>
              <AppText style={s.dockLabel}>{canCancel ? '取消连接' : '结束本轮'}</AppText>
            </View>
          </View>
          <AppText style={s.dockHint}>{voice.muted ? '轻点麦克风开口作答，右上角切换字幕' : '说完可点「我说完了」立即交由考官追问'}</AppText>
        </> : <View style={s.idleControls}>
          <Button style={{ flex: 1 }} disabled={busy || (!!exam && seconds === 0)} accessibilityLabel="开始练习" leading={<Play size={16} color="white" />} onPress={() => void run(requestStart, 'connect')}>继续练习</Button>
          {!exam && !voice.messages.length && !r?.attempts.length && <Button variant="secondary" disabled={busy} accessibilityLabel="开始模考" leading={<Clock size={16} color={colors.foreground} />} onPress={() => setSheet('exam')}>开始模考</Button>}
          {r && (voice.messages.length || r.attempts.length || exam) ? <Button variant="secondary" disabled={busy} accessibilityLabel="结束本轮" onPress={requestFinish}>结束本轮</Button> : null}
        </View>}
        </View>}
        {layout.width > 0 && !studio && !r?.endedAt ? <PracticeRoundWidget width={layout.width} height={layout.height} done={done} total={visible.length} examPosition={exam ? Math.max(1, visible.findIndex(q => q.id === current?.id) + 1) : undefined} onPress={() => { if (!busy) setSheet('report'); }} /> : null}
      </View>
      <BottomSheet
        visible={!!sheet}
        scrollable={sheet !== 'add'}
        onClose={() => {
          if (examDraw.current) cancelExamDraw();
          else if (sheet === 'consent' && canCancel) requestLeave();
          else if (!busy) setSheet(undefined);
        }}
        accessibilityLabel="对练面板"
        dismissOnHandleDrag
      >
        <View style={{ gap: spacing[4] }}>
          {sheet === 'report' ? (
            <>
              <View style={s.progress}>
                <AppText variant="sectionTitle" style={s.queueTitle}>本轮记录与题单</AppText>
                <Pressable accessibilityRole="button" accessibilityLabel="收起本轮记录" style={s.icon} onPress={() => setSheet(undefined)}>
                  <ChevronDown size={22} color={colors.foreground} />
                </Pressable>
              </View>
              <View style={s.progress}>
                <AppText variant="caption" color={colors.mutedForeground} style={s.queueTitle}>
                  {exam ? '15 分钟 OPI 模拟考试 · 共 ' + visible.length + ' 题' : '已练 ' + done + ' / ' + visible.length + ' 题'}
                </AppText>
                {exam ? <AppText style={s.examLock}>模考不可加题</AppText> :
                  <Pressable accessibilityRole="button" accessibilityLabel="添加题目" style={s.addQuestion}
                    disabled={busy} onPress={() => setSheet('add')}>
                    <Plus size={15} color={colors.primary} />
                    <AppText variant="caption" color={colors.primary}>添加题目</AppText>
                  </Pressable>}
              </View>
              {!exam && visible.some(q => q.id !== current?.id) && <AppText variant="caption" color={colors.mutedForeground}>
                {active ? '轻点其他题目可切题。通话将暂停，点「继续练习」接着答。' : '轻点其他题目可切题，点右侧箭头查看详情。'}
              </AppText>}
              {error ? <AppText accessibilityRole="alert" color={colors.destructive}>{error}</AppText> : null}
              {reportView(true)}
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
                麦克风声音和练习内容会发送至豆包实时语音服务。通话中的新回答将逐题生成点评，结束后汇总。模考结束后生成点评。点评和总评会分别消耗 AI 点数，历史未评回答须另行确认。
                录音及报告仅你可见，可跨端查看和删除。
              </AppText>
              <AppText variant="caption">{AI_REVIEW_CONSENT_DESCRIPTION}</AppText>
              <AppText>{billing.message}</AppText>
              {renderRequestErrorAction(billing.errorCause, billing.retry)}
              <Button
                disabled={busy || !billing.ready}
                onPress={() => {
                  void run(() => connect(true), 'connect');
                }}
              >
                同意并开始
              </Button>
              {canCancel && <Button variant="secondary" onPress={requestLeave}>取消连接并返回</Button>}
            </>
          ) : null}
          {sheet === 'exam' ? (
            <>
              <AppText variant="sectionTitle">15 分钟 OPI 模拟考试</AppText>
              <View style={s.sheetCard}>
                <View style={s.sheetLine}>
                  <AppText variant="cardTitle">ICAO 全真模考</AppText>
                  <AppText style={s.examBadge}>15 分钟 · 10 题</AppText>
                </View>
                <AppText style={s.sheetBody}>
                  从全部有权限的 OPI 题库抽取 10 道题，按顺序作答。离线、切后台或退出仍继续计时，可从历史报告恢复。可重听当前题，纠错和讲解在结束后查看。
                </AppText>
                <View style={s.sheetLine}>
                  <AppText style={s.sheetKey}>考题数量</AppText>
                  <AppText style={s.sheetValue}>10 道 OPI 真题</AppText>
                </View>
                <View style={s.sheetLine}>
                  <AppText style={s.sheetKey}>额度消耗</AppText>
                  <AppText style={s.sheetValue}>连接前确认实时对练费率</AppText>
                </View>
              </View>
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
              ) : !examStep && <Button variant="secondary" disabled={busy} onPress={() => setSheet(undefined)}>暂不开始</Button>}
            </>
          ) : null}
          {error ? (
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
function minutesSeconds(seconds: number) {
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
}

/** Presentation only. Server metering and the exam deadline have their own clocks. */
function CallTime({ since }: { since: number }) {
  const [elapsed, setElapsed] = useState(() => Math.max(0, Math.floor((Date.now() - since) / 1000)));
  useEffect(() => {
    const timer = setInterval(() => setElapsed(Math.max(0, Math.floor((Date.now() - since) / 1000))), 1000);
    return () => clearInterval(timer);
  }, [since]);
  return <AppText style={s.statusText} color="#30D158">{minutesSeconds(elapsed)}</AppText>;
}

const readLevel = () => voiceSnapshot().level;
function MicrophoneLevel() {
  const level = useSyncExternalStore(subscribeVoiceSession, readLevel, readLevel);
  const [samples, setSamples] = useState<number[]>(() => Array(26).fill(0));
  useEffect(() => {
    setSamples(prev => [...prev.slice(1), Math.min(1, Math.max(0, level))]);
  }, [level]);
  return <View style={s.wave} pointerEvents="none">
    {samples.map((value, index) => <View key={index} style={[s.waveBar, { height: 3 + value * 21 }]} />)}
  </View>;
}
const s = StyleSheet.create({
  wave: { height: 26, alignItems: 'center', justifyContent: 'center', gap: 3, flexDirection: 'row' },
  waveBar: { width: 3, borderRadius: 2, backgroundColor: '#60A5FA' },
  sheetCard: { padding: 16, borderRadius: 18, gap: 12, backgroundColor: '#F5F5F7' },
  sheetLine: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  sheetBody: { fontSize: 14.5, lineHeight: 23.2, color: '#3A3A3C' },
  sheetKey: { fontSize: 14, lineHeight: 20, color: '#6E6E73' },
  sheetValue: { fontSize: 14, lineHeight: 20, color: '#1D1D1F', fontWeight: '600' },
  examBadge: { borderRadius: 999, paddingVertical: 4, paddingHorizontal: 9, overflow: 'hidden', fontSize: 12, lineHeight: 16, color: '#0066D6', backgroundColor: 'rgba(0,122,255,0.11)', fontWeight: '500' },
  page: { flex: 1, minHeight: 0 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, minHeight: 56, paddingVertical: 6 },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  darkControl: { borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.16)', borderWidth: 0.5 },
  titleSpace: { flex: 1, minWidth: 120, alignItems: 'center' },
  headerTitle: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  summary: { gap: 16, paddingVertical: 14, width: '100%', maxWidth: 940, alignSelf: 'center' },
  reportFooter: { paddingTop: 12, paddingBottom: 24, width: '100%', maxWidth: 680, alignSelf: 'center' },
  turnSlot: { alignItems: 'center', minHeight: 34 },
  turnLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: 'white' },
  finishUtterance: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 6, minHeight: 34, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)' },
  call: { width: '100%', maxWidth: 520, flex: 1, alignSelf: 'center', gap: 12, paddingBottom: 24 },
  chat: { gap: 4, paddingTop: 42, paddingBottom: 20, flexGrow: 1 },
  hero: { alignItems: 'center', justifyContent: 'center', flexGrow: 1, gap: 10, paddingVertical: 12 },
  state: { fontSize: 20, fontWeight: '600', color: 'white', letterSpacing: -0.4, lineHeight: 26, textAlign: 'center' },
  topic: { fontSize: 13.5, color: stageMuted, lineHeight: 20, maxWidth: 300, textAlign: 'center', alignSelf: 'center' },
  errorText: { color: '#FF9B93', textAlign: 'center' },
  saveRetry: { alignItems: 'center', gap: 8 },
  empty: { gap: 16, paddingVertical: 32, alignItems: 'center' },
  statusPill: { minHeight: 28, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 11, borderRadius: 999, backgroundColor: 'rgba(48,209,88,0.16)' },
  statusText: { fontSize: 13, lineHeight: 18, fontWeight: '600', fontVariant: ['tabular-nums'] },
  examPill: { backgroundColor: 'rgba(255,159,10,0.18)' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#30D158' },
  examDot: { backgroundColor: '#FF9F0A' },
  captionBadge: { position: 'absolute', right: 0, bottom: 0 },
  bubbleRow: { width: '100%', gap: 4, marginTop: 8 },
  bubbleRowTeacher: { alignItems: 'flex-start' },
  bubbleRowYou: { alignItems: 'flex-end' },
  bubbleFollowUp: { marginTop: 2 },
  bubble: { maxWidth: '84%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, flexShrink: 1 },
  bubbleTeacher: { alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 0.5, borderColor: 'rgba(255,255,255,0.14)', borderBottomLeftRadius: 6 },
  bubbleYou: { alignSelf: 'flex-end', backgroundColor: '#006EE6', borderBottomRightRadius: 6 },
  captionTitle: { fontSize: 11.5, fontWeight: '600', letterSpacing: 0.3, lineHeight: 15 },
  captionTitleTeacher: { color: 'rgba(235,235,245,0.58)', paddingLeft: 4 },
  captionTitleYou: { color: 'rgba(138,196,255,0.9)', paddingRight: 4, textAlign: 'right' },
  captionText: { color: '#FFFFFF', fontSize: 15.5, lineHeight: 22.5, flexShrink: 1 },
  idleControls: { flexDirection: 'row', gap: 12 },
  controlGroup: { alignItems: 'center', gap: 7 },
  controls: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', gap: 46 },
  control: { alignItems: 'center', justifyContent: 'center', width: 66, height: 66, borderRadius: 33, backgroundColor: 'white', boxShadow: '0px 8px 24px rgba(0,0,0,0.28)' },
  liveControl: { backgroundColor: colors.primary, boxShadow: '0px 8px 26px rgba(0,122,255,0.42)' },
  endControl: { backgroundColor: '#FF3B30' },
  controlDisabled: { opacity: 0.45 },
  controlPressed: { opacity: 0.82, transform: [{ scale: 0.96 }] },
  hangup: { alignItems: 'center', height: 26, justifyContent: 'center', width: 26, transform: [{ rotate: '135deg' }] },
  dockLabel: { fontSize: 11.5, lineHeight: 16, color: 'rgba(235,235,245,0.72)', fontWeight: '500' },
  dockHint: { textAlign: 'center', fontSize: 12.5, lineHeight: 18, color: 'rgba(235,235,245,0.52)' },
  queueTitle: { flex: 1, minWidth: 0 },
  addQuestion: { flexDirection: 'row', gap: 4, borderRadius: 999, backgroundColor: colors.primary08, paddingHorizontal: 13, alignItems: 'center', minHeight: 36 },
  examLock: { color: '#935300', backgroundColor: '#FFF3DD', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6, fontSize: 12, lineHeight: 16, overflow: 'hidden' },
  progress: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  historyPage: { width: '100%', alignSelf: 'center', maxWidth: 680, gap: 16, paddingBottom: 32 },
  historyDetail: { maxWidth: 940 },
  inlineErrorBanner: { backgroundColor: 'rgba(215,0,21,0.08)', borderRadius: 14, gap: 8, paddingHorizontal: 14, paddingVertical: 12 },
  errorBox: { gap: 8, alignItems: 'flex-start' },
  errorActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
});
