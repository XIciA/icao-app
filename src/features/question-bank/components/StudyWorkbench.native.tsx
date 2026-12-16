import { useAuth } from '@/features/auth/AuthProvider';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { trackProductClick } from '@/platform/product-clicks.native';
import type { LearningReviewSource } from '@icao/contracts/learning-ai';
import type { TranscribeReviewResult } from '@icao/contracts/commerce-rules';
import { LearningReviewConsent } from '@/features/ai/LearningReviewConsent';
import { StudyCardPager } from './StudyCardPager';
import { studyMaterial, studySurface } from './study-material';
import { FeedbackReviewContent, hasReview, type FeedbackReview } from './LearningAnalysisView';
import { randomUUID } from 'expo-crypto';
import { usePathname } from 'expo-router';
import {
  Fragment,
  forwardRef,
  type ReactNode,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { BookOpenCheck, MessageSquareText, NotebookPen } from '@/components/ui/icons';
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { GestureDetector, type GestureType } from 'react-native-gesture-handler';

import { GuideAnchor, useGuide, useGuideAvailability, useGuideTarget } from '@/features/usage-guide/GuideBindings';
import { AppText } from '@/components/ui';
import {
  acceptAiConsent, hasAiConsent, getLearningReviewPricing, learningReviewCost, reviewLearningAnswer, lookupAiOperation,
  type LearningReviewPricing,
} from '@/features/ai/ai-client.native';
import { toAiOperationFailure, type AiCapability } from '@/features/ai/ai-operation-failure.native';
import { savePendingAiOperation, completePendingAiOperation, abandonPendingAiOperation } from '@/features/ai/ai-operation-recovery.native';
import { recordSafeDiagnosticEvent } from '@/platform/diagnostics/safe-diagnostic-store';
import { colors, radii, spacing } from '@/theme';

import { captureLearningWriteContext } from '@/features/sync/learning-sync.native';
import { sqliteLearningStore, type LearningStore } from '../platform/learning-store.native';
import type { LearningRecord, QuestionBankId, StudyConsoleTab, StudyReviewKind } from '../types';
import { useNoteDraft } from '../hooks/useNoteDraft';

const labels: Record<StudyConsoleTab, string> = { mine: '我的回答', reference: '参考答案', notes: '我的笔记' };
const AUTO_SAVE_DELAY_MS = 600;

function stableResultId(sessionId: string, cardKey: string) {
  let hash = 2166136261;
  const value = `${sessionId}:${cardKey}`;
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  return `ai-${sessionId}-${(hash >>> 0).toString(36)}`;
}

type AutoSaveSnapshot = {
  cardKey: string;
  fingerprint: string;
  record: Omit<LearningRecord, 'updatedAt'>;
};

type CardFeedback = {
  inherited?: boolean;
  recordingToken?: string;
  edited?: boolean;
  aiReview?: FeedbackReview;
  aiOperation?: LearningRecord['aiOperation'];
  rawTranscript?: string;
  analyzedTranscript?: string;
};
export type StudyWorkbenchFeedbackCache = { sessionId: string; cards: Map<string, CardFeedback> };

function initialCardFeedback(feedback?: LearningRecord['aiResult']): CardFeedback {
  return {
    inherited: true,
    aiReview: feedback && hasReview(feedback)
      ? { grammar: feedback.grammar, polishedText: feedback.polishedText, analysis: feedback.analysis, display: feedback.display } : undefined,
    rawTranscript: feedback?.rawTranscript,
    analyzedTranscript: feedback?.analyzedTranscript ?? feedback?.display?.answerText ?? feedback?.transcript,
  };
}

// Unknown outcomes retain their key; a known rejected/released task can start anew.
function resetFailedOperation(failure: ReturnType<typeof toAiOperationFailure>) {
  return failure.status !== undefined && failure.status >= 400 && failure.status < 500
    && ![408, 429].includes(failure.status) && failure.code !== 'ai_operation_in_progress';
}

type Props = {
  readOnly?: boolean;
  cardKey: string;
  sourceCardId?: string;
  reviewSource?: LearningReviewSource;
  newRecordingToken?: string;
  sessionId: string;
  sessionStartedAt: string;
  bankId: QuestionBankId;
  bankTitle: string;
  categoryTitle: string;
  topicTitle: string;
  tabs: StudyConsoleTab[];
  activeTab: StudyConsoleTab;
  referenceLabel: string;
  answerText: string;
  initialFeedback?: LearningRecord['aiResult'];
  feedbackCacheRef?: { current: StudyWorkbenchFeedbackCache | undefined };
  questionText: string;
  reviewKind: StudyReviewKind;
  recordingUri?: string;
  referenceContent: ReactNode;
  noteText: string;
  saveError?: string;
  editingTab?: 'mine' | 'notes';
  swipeGesture: GestureType;
  learningStore?: Pick<LearningStore, 'addRecord'>;
  persistAiResult?: boolean;
  onTabChange: (tab: StudyConsoleTab) => void;
  onEditingTabChange: (tab?: 'mine' | 'notes') => void;
  onAnswerChange: (text: string) => void;
  onNoteChange: (text: string) => void | Promise<boolean>;
  onRetrySave: () => void;
  onFeedback: () => void;
  onNoteCompleted?: () => void;
  onBeforeAiOperation?: () => Promise<void>;
  onBeforeLogin?: () => Promise<string>;
};

export type StudyWorkbenchHandle = {
  reviewFromVoice: () => Promise<string>;
  flushAutoSave: () => Promise<boolean>;
};

export const StudyWorkbench = forwardRef<StudyWorkbenchHandle, Props>(function StudyWorkbench(props, ref) {
  const router = useRouter();
  const auth = useAuth();
  const ownerId = auth.account?.accountId;
  const guide = useGuide();
  const pathname = usePathname();
  const {
    readOnly = false,
    activeTab,
    answerText,
    initialFeedback,
    feedbackCacheRef,
    bankId,
    bankTitle,
    cardKey,
    categoryTitle,
    editingTab,
    learningStore = sqliteLearningStore,
    persistAiResult = true,
    noteText,
    onAnswerChange,
    onEditingTabChange,
    onFeedback,
    onBeforeAiOperation,
    onBeforeLogin,
    onNoteChange,
    onRetrySave,
    onTabChange,
    recordingUri,
    referenceContent,
    referenceLabel,
    reviewKind,
    saveError,
    sessionId,
    sessionStartedAt,
    sourceCardId = cardKey,
    reviewSource,
    newRecordingToken,
    swipeGesture,
    tabs,
    topicTitle,
  } = props;
  const noteDraft = useNoteDraft(`${sessionId}:${bankId}:${cardKey}`, noteText, editingTab === 'notes', onNoteChange, saveError);
  // The screen may retain this cache while a collapsed card unmounts its workbench.
  const feedbackCacheOwner = useRef<StudyWorkbenchFeedbackCache>(feedbackCacheRef?.current ?? { sessionId, cards: new Map() });
  const [feedbackCache, setFeedbackCache] = useState(feedbackCacheOwner.current);
  const feedback = (feedbackCache.sessionId === sessionId ? feedbackCache.cards.get(cardKey) : undefined) ?? initialCardFeedback(initialFeedback);
  const aiReview = feedback.analyzedTranscript && feedback.analyzedTranscript !== answerText ? undefined : feedback.aiReview;
  const updateFeedback = useCallback((patch: Partial<CardFeedback>) => {
    const current = feedbackCacheOwner.current;
    const cards = new Map(current.sessionId === sessionId ? current.cards : undefined);
    cards.set(cardKey, { ...(cards.get(cardKey) ?? initialCardFeedback(initialFeedback)), ...patch });
    const next = { sessionId, cards };
    feedbackCacheOwner.current = next;
    if (feedbackCacheRef) feedbackCacheRef.current = next;
    setFeedbackCache(next);
  }, [cardKey, feedbackCacheRef, initialFeedback, sessionId]);
  const [failureRetryable, setFailureRetryable] = useState(false);
  const [failureNeedsDiagnostic, setFailureNeedsDiagnostic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [failureDiagnosticId, setFailureDiagnosticId] = useState<string>();
  const [autoSaveError, setAutoSaveError] = useState<string>();
  const [showConsent, setShowConsent] = useState(false);
  const [pricing, setPricing] = useState<LearningReviewPricing>();
  const [answerInputHeight, setAnswerInputHeight] = useState(68);
  const [noteInputHeight, setNoteInputHeight] = useState(68);
  const [saveRevision, setSaveRevision] = useState(0);
  const activeRequest = useRef<AbortController | undefined>(undefined);
  const reviewOperationId = useRef<string | undefined>(undefined);
  const [needsReview, setNeedsReview] = useState(false);
  const actionRef = useRef<() => Promise<string | undefined>>(async () => undefined);
  const answerInputRef = useRef<TextInput>(null);
  const noteInputRef = useRef<TextInput>(null);
  const currentCardKey = useRef(cardKey);
  const writeContext = useRef(captureLearningWriteContext()).current;
  const dirty = useRef(false);
  const latestSnapshot = useRef<AutoSaveSnapshot | undefined>(undefined);
  const lastSavedFingerprints = useRef(new Map<string, string>());
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const consentResolver = useRef<((accepted: boolean) => void) | undefined>(undefined);

  currentCardKey.current = cardKey;

  const resultId = stableResultId(sessionId, cardKey);
  // Share one snapshot builder between render and an immediately completed voice
  // review: its result must be persisted even before React commits the new feedback.
  function createSnapshot(text: string, value: CardFeedback): AutoSaveSnapshot {
    const savedReview = value.inherited || (value.analyzedTranscript && value.analyzedTranscript !== text) ? undefined : value.aiReview;
    const savedRawTranscript = value.inherited ? undefined : value.rawTranscript;
    const savedAnalyzedTranscript = value.inherited ? undefined : value.analyzedTranscript;
    const fingerprint = JSON.stringify({
      answerText: text,
      aiReview: savedReview,
      aiOperation: value.aiOperation,
      rawTranscript: savedRawTranscript,
      analyzedTranscript: savedAnalyzedTranscript,
    });
    return {
      cardKey,
      fingerprint,
      record: {
        schemaVersion: 5,
        id: resultId,
        sessionId,
        cardId: sourceCardId,
        bankId,
        bankTitle,
        categoryTitle,
        topicTitle,
        completedCount: 1,
        totalCount: 1,
        correctCount: 0,
        feedbackCount: savedReview ? 1 : 0,
        durationSeconds: Math.max(0, Math.round((Date.now() - Date.parse(sessionStartedAt)) / 1000)),
        reason: 'complete',
        createdAt: sessionStartedAt,
        recordType: 'ai_result',
        aiOperation: value.aiOperation,
        aiResult: {
          questionId: sourceCardId,
          transcript: text,
          itemId: cardKey,
          analyzedTranscript: savedAnalyzedTranscript,
          rawTranscript: savedRawTranscript,
          grammar: savedReview?.grammar,
          polishedText: savedReview?.polishedText,
          analysis: savedReview?.analysis,
          display: savedReview?.display,
        },
      },
    };
  }
  latestSnapshot.current = createSnapshot(answerText, feedback);

  const markDirty = useCallback(() => {
    dirty.current = true;
    setAutoSaveError(undefined);
    setSaveRevision((value) => value + 1);
  }, []);

  const persistCurrent = useCallback(() => {
    if (readOnly || !persistAiResult) {
      dirty.current = false;
      setAutoSaveError(undefined);
      return Promise.resolve(true);
    }
    const saveLatest = async () => {
      while (true) {
        const snapshot = latestSnapshot.current;
        if (!dirty.current || !snapshot) return true;
        if (lastSavedFingerprints.current.get(snapshot.record.id) === snapshot.fingerprint) {
          dirty.current = false;
          return true;
        }

        const savedFingerprint = snapshot.fingerprint;
        try {
          await learningStore.addRecord({ ...snapshot.record, updatedAt: new Date().toISOString() }, writeContext);
          lastSavedFingerprints.current.set(snapshot.record.id, savedFingerprint);
          if (latestSnapshot.current?.cardKey === snapshot.cardKey && latestSnapshot.current.fingerprint === savedFingerprint) {
            dirty.current = false;
            setAutoSaveError(undefined);
            return true;
          }
        } catch {
          lastSavedFingerprints.current.delete(snapshot.record.id);
          if (currentCardKey.current === snapshot.cardKey) setAutoSaveError('自动保存失败');
          return false;
        }
      }
    };
    const operation = saveQueue.current.then(saveLatest, saveLatest);
    saveQueue.current = operation.then(() => undefined, () => undefined);
    return operation;
  }, [learningStore, persistAiResult, writeContext, readOnly]);

  const flushAutoSave = useCallback(async () => {
    activeRequest.current?.abort();
    return persistCurrent();
  }, [persistCurrent]);

  useImperativeHandle(ref, () => ({ flushAutoSave, reviewFromVoice: async () => {
    const result = await actionRef.current();
    if (!result) return '评分未完成或已取消，请处理页面提示后重试；不要编造评分。';
    if (!await flushAutoSave()) throw new Error('voice_answer_save_failed');
    return result;
  } }), [flushAutoSave]);

  useEffect(() => {
    const controller = activeRequest.current;
    if (controller) controller.abort();
    activeRequest.current = undefined;
    setError(undefined);
    setFailureDiagnosticId(undefined);
    setAutoSaveError(undefined);
    setBusy(false);
    setNeedsReview(false);
    reviewOperationId.current = undefined;
    completePendingConsent();
    setAnswerInputHeight(68);
    setNoteInputHeight(68);
    dirty.current = false;
  }, [cardKey, sessionId, ownerId]);

  function completePendingConsent() {
    consentResolver.current?.(false);
    consentResolver.current = undefined;
    setShowConsent(false);
  }

  useEffect(() => {
    activeRequest.current?.abort();
  }, [recordingUri]);

  useEffect(() => () => {
    const controller = activeRequest.current;
    activeRequest.current = undefined;
    controller?.abort();
    consentResolver.current?.(false);
    consentResolver.current = undefined;
  }, []);

  useEffect(() => {
    if (!newRecordingToken || feedbackCacheOwner.current.cards.get(cardKey)?.recordingToken === newRecordingToken) return;
    activeRequest.current?.abort();
    reviewOperationId.current = undefined;
    setNeedsReview(false);
    setError(undefined);
    completePendingConsent();
    updateFeedback({ recordingToken: newRecordingToken, edited: false, aiReview: undefined, rawTranscript: undefined, analyzedTranscript: undefined, aiOperation: undefined });
  }, [newRecordingToken, cardKey, updateFeedback]);

  useEffect(() => {
    if (!dirty.current || saveRevision === 0) return;
    const timeout = setTimeout(() => { void persistCurrent(); }, AUTO_SAVE_DELAY_MS);
    return () => clearTimeout(timeout);
  }, [persistCurrent, saveRevision]);

  const requestAiConsent = useCallback(() => new Promise<boolean>((resolve) => {
    consentResolver.current?.(false);
    consentResolver.current = resolve;
    setShowConsent(true);
  }), []);

  const completeAiConsent = useCallback((accepted: boolean) => {
    const resolve = consentResolver.current;
    consentResolver.current = undefined;
    setShowConsent(false);
    resolve?.(accepted);
  }, []);

  const changeAnswer = useCallback((text: string) => {
    if (text === answerText) return;
    updateFeedback({ inherited: false, edited: true, aiReview: undefined, aiOperation: undefined, analyzedTranscript: undefined });
    setError(undefined);
    setFailureDiagnosticId(undefined);
    reviewOperationId.current = undefined;
    onAnswerChange(text);
    setNeedsReview(true);
    markDirty();
  }, [answerText, markDirty, onAnswerChange, updateFeedback]);

  const beginOperation = useCallback(async (operationId: string, inputTranscript?: string) => {
    const request = activeRequest.current;
    if (!request) throw new Error('request_aborted');
    if (!await persistCurrent()) throw new Error('learning_save_failed');
    await onBeforeAiOperation?.();
    const snapshot = latestSnapshot.current;
    if (!snapshot || snapshot.cardKey !== cardKey || currentCardKey.current !== cardKey || activeRequest.current !== request || request.signal.aborted) throw new Error('request_aborted');
    const operation = await savePendingAiOperation(snapshot.record, operationId, writeContext, inputTranscript);
    if (currentCardKey.current !== cardKey || activeRequest.current !== request || request.signal.aborted) throw new Error('request_aborted');
    updateFeedback({ aiOperation: operation });
  }, [cardKey, onBeforeAiOperation, persistCurrent, updateFeedback, writeContext]);

  const login = useLoginEntry();
  const preparingLogin = useRef(false);
  const canReview = !readOnly && auth.canAccessApp && reviewKind !== 'none';
  useEffect(() => {
    setPricing(undefined);
    if (!canReview) return;
    const controller = new AbortController();
    void getLearningReviewPricing(controller.signal).then(value => {
      if (!controller.signal.aborted) setPricing(value);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [canReview, ownerId, sessionId]);

  const cached = aiReview?.display?.status === 'completed' ? aiReview : undefined;
  const useRecording = Boolean(recordingUri && !feedback.edited
    && (!answerText.trim() || feedback.recordingToken || aiReview?.display?.basis === 'audio'));
  const cost = pricing && reviewSource && (!ownerId || pricing.accountId === ownerId)
    ? learningReviewCost(pricing.costs, reviewSource.bankId, useRecording ? 'audio' : 'text') : undefined;

  function voiceFeedback(review: FeedbackReview) {
    if (review.display?.status === 'unclear') return '没听清这次回答，请重新录音。';
    const content = review.display?.blocks ?? { grammar: review.grammar, polishedText: review.polishedText, analysis: review.analysis };
    return `评分分析已完成，以下为实际结果，请据此简短反馈，不添加不存在的分数：${JSON.stringify(content).slice(0, 6000)}`;
  }

  async function reviewAnswer(): Promise<string | undefined> {
    if (readOnly || activeRequest.current || preparingLogin.current || reviewKind === 'none') return;
    if (cached) return voiceFeedback(cached);
    if (!answerText.trim() && !useRecording) return;
    const requestCardKey = cardKey;
    setBusy(true); setError(undefined); setFailureDiagnosticId(undefined);
    if (!auth.canAccessApp) {
      preparingLogin.current = true;
      try {
        if (!await persistCurrent()) return;
        const token = await onBeforeLogin?.();
        if (currentCardKey.current !== requestCardKey) return;
        login(`${pathname}?cardId=${encodeURIComponent(sourceCardId)}${token ? `&loginResume=${encodeURIComponent(token)}` : ''}`, '登录后使用 AI 免费体验或会员额度');
      } catch {
        if (currentCardKey.current !== requestCardKey) return;
        setFailureRetryable(true); setFailureNeedsDiagnostic(false);
        setError('学习内容暂未保存，暂时无法登录。请重试，录音与作答仍保留在当前页面。');
      } finally {
        preparingLogin.current = false;
        if (currentCardKey.current === requestCardKey) setBusy(false);
      }
      return;
    }
    const controller = new AbortController();
    const valid = () => !controller.signal.aborted && activeRequest.current === controller && currentCardKey.current === requestCardKey;
    activeRequest.current = controller;
    const operation = reviewOperationId;
    if (!operation.current && feedback.aiOperation?.status === 'pending') operation.current = feedback.aiOperation.operationId;
    let result: TranscribeReviewResult | undefined;
    try {
      if (!reviewSource || reviewSource.bankId !== bankId) throw new Error('ai_insufficient_material');
      if (operation.current) {
        const previous = await lookupAiOperation(operation.current, controller.signal);
        if (!valid()) return;
        if (previous.state === 'completed') {
          if (!('review' in previous.result)) throw new Error('ai_operation_idempotency_conflict');
          result = previous.result;
        } else if (previous.state === 'pending') throw new Error('ai_operation_in_progress');
        else if (previous.state === 'released') {
          await abandonPendingAiOperation(resultId, operation.current, writeContext);
          if (!valid()) return;
          operation.current = undefined;
          updateFeedback({ aiOperation: undefined });
        }
      }
      if (!result) {
        // Show the current cost before sending any audio, including when a price changed while practicing.
        const current = await getLearningReviewPricing(controller.signal);
        if (!valid()) return;
        setPricing(current);
        const latestCost = learningReviewCost(current.costs, reviewSource.bankId, useRecording ? 'audio' : 'text');
        if (latestCost !== cost) throw new Error('ai_pricing_changed');
        if (current.available < latestCost) throw new Error('insufficient_ai_points');
        const accepted = await hasAiConsent();
        if (!valid()) return;
        if (!accepted) {
          if (!await requestAiConsent() || !valid()) return;
          await acceptAiConsent();
          if (!valid()) return;
        }
        operation.current ??= randomUUID();
        await beginOperation(operation.current, useRecording ? undefined : answerText);
        if (!valid()) return;
        result = await reviewLearningAnswer({
          source: reviewSource, questionId: sourceCardId,
          ...(useRecording ? { recordingUri } : { transcript: answerText }),
        }, controller.signal, operation.current);
      }
      if (!valid() || !operation.current) return;
      // A submitted text answer always belongs to the learner. Never replace it with generated wording.
      const text = useRecording ? result.transcript : answerText;
      const review = result.review;
      const saved = await completePendingAiOperation(resultId, operation.current, { ...result, transcript: text }, writeContext);
      if (!saved || !valid()) return;
      if (useRecording) onAnswerChange(text);
      updateFeedback({ inherited: false, aiOperation: saved.aiOperation,
        aiReview: { grammar: review.grammar, polishedText: review.polishedText, analysis: review.analysis, display: review.display },
        analyzedTranscript: text, rawTranscript: undefined });
      latestSnapshot.current = createSnapshot(text, feedbackCacheOwner.current.cards.get(cardKey)!);
      setNeedsReview(false);
      if (review.display?.status !== 'unclear') onFeedback();
      markDirty();
      return voiceFeedback(review);
    } catch (error) {
      if (!valid()) return;
      const capability: AiCapability = reviewKind === 'opi-analysis' ? 'polish' : 'grammar';
      const failure = toAiOperationFailure(error, capability);
      if (failure.cancelled) return;
      if (operation.current && failure.code !== 'ai_operation_in_progress') {
        try {
          const recovery = await lookupAiOperation(operation.current, controller.signal);
          if (!valid()) return;
          if (recovery.state === 'released' || (recovery.state === 'missing' && resetFailedOperation(failure))) {
            await abandonPendingAiOperation(resultId, operation.current, writeContext);
            if (!valid()) return;
            operation.current = undefined;
            updateFeedback({ aiOperation: undefined });
          }
        } catch { /* Preserve the operation key when its outcome is unknown. */ }
      }
      if (!valid()) return;
      void recordSafeDiagnosticEvent({ feature: 'ai', correlationId: failure.diagnosticId, stage: failure.stage,
        code: failure.code, level: 'error', capability: failure.capability, httpStatus: failure.status,
        requestId: failure.requestId, retryable: failure.retryable });
      setFailureDiagnosticId(failure.diagnosticId); setFailureRetryable(failure.retryable);
      setFailureNeedsDiagnostic(!['insufficient_ai_points', 'ai_pricing_changed'].includes(failure.code));
      setError(failure.userMessage);
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = undefined;
        if (currentCardKey.current === requestCardKey) setBusy(false);
      }
    }
  }
  actionRef.current = reviewAnswer;

  const title = activeTab === 'reference' ? referenceLabel : labels[activeTab];
  const reviewLabel = 'AI评分';
  const editableTab = activeTab === 'mine' || activeTab === 'notes' ? activeTab : undefined;
  const editing = Boolean(editableTab && editingTab === editableTab);
  const editAccessibilityLabel = editing ? `完成${title}` : `编辑${title}`;

  function finishEditing(completeNote = false) {
    answerInputRef.current?.blur();
    noteInputRef.current?.blur();
    Keyboard.dismiss();
    onEditingTabChange(undefined);
    if (completeNote && activeTab === 'notes' && noteDraft.text.trim()) {
      void Promise.resolve(onNoteChange(noteDraft.text)).then(saved => { if (saved !== false && currentCardKey.current === cardKey) props.onNoteCompleted?.(); });
    }
    if (activeTab === 'mine') void persistCurrent();
  }

  function selectTab(tab: StudyConsoleTab) {
    finishEditing();
    onTabChange(tab);
  }

  function openAiDiagnosticFeedback() {
    if (!failureDiagnosticId) return;
    router.push({
      pathname: '/info/[slug]',
      params: {
        slug: 'feedback',
        source: reviewSource ? 'study' : 'profile',
        sourceRoute: pathname,
        ...(reviewSource ? {
          bankId: reviewSource.bankId,
          categoryId: reviewSource.categoryId,
          topicId: reviewSource.topicId,
          cardId: sourceCardId,
          bankVersion: String(reviewSource.version),
          bankChecksum: reviewSource.checksum,
        } : {}),
        feature: 'ai',
        correlationId: failureDiagnosticId,
      },
    });
  }

  const aiBusy = busy;
  useGuideTarget('study-review', showConsent ? 'study-ai-consent' : 'sentence-review', showConsent ? '阅读数据处理说明，自行选择是否使用本次 AI 评分。' : undefined);
  useGuideAvailability('study', guide?.step !== 'study-review' ? undefined : busy ? '正在评分，可稍候，也可暂不评分继续教学。' : error ? 'AI 暂未完成，可重试或暂不评分继续教学。已有内容会保留。' : undefined, busy ? 'waiting' : 'unavailable');
  const showRetry = activeTab === 'mine' ? Boolean(autoSaveError) : activeTab === 'notes' ? Boolean(saveError) : false;
  const showReviewAction = activeTab === 'mine' && reviewKind !== 'none';
  const reviewDisabled = readOnly || (!answerText.trim() && !useRecording) || editing || busy || Boolean(cached);
  const editDisabled = readOnly || busy;
  const showAiRegion = busy || Boolean(error || aiReview);
  const reviewCost = !cached && cost !== undefined ? ` · ${cost} 点` : '';

  return (
    <Fragment>
      <GestureDetector gesture={swipeGesture}>
      <View>
        {editing && activeTab === 'notes' ? <GuideAnchor id="sentence-note" /> : null}
        <View style={styles.header} testID="study-workbench-header">
          <View style={styles.headerTitle}>
            {activeTab === 'mine' ? <MessageSquareText color={colors.primary} size={16} testID="study-workbench-title-icon-mine" /> : activeTab === 'reference' ? <BookOpenCheck color={colors.primary} size={16} testID="study-workbench-title-icon-reference" /> : <NotebookPen color={colors.primary} size={16} testID="study-workbench-title-icon-notes" />}
            <AppText numberOfLines={1} style={styles.headerTitleText} variant="button">{title}</AppText>
          </View>
          {editableTab ? <View style={styles.headerActions}>
            <Pressable
              accessibilityLabel={editAccessibilityLabel}
              accessibilityRole="button"
              accessibilityState={{ disabled: editDisabled }}
              disabled={editDisabled}
              hitSlop={4}
              onPress={() => editing ? finishEditing(true) : onEditingTabChange(editableTab)}
              style={({ pressed }) => [styles.editAction, pressed && !editDisabled ? styles.pressed : null, editDisabled ? styles.headerActionDisabled : null]}
              testID="study-workbench-primary-action"
            >
              {!editing ? <GuideAnchor id="sentence-note" /> : null}<AppText color={colors.primary} style={styles.actionLabel}>{editing ? '完成' : '编辑'}</AppText>
            </Pressable>
            {showReviewAction ? <Pressable
              accessibilityLabel={reviewLabel}
              accessibilityHint={reviewCost ? `预计消耗 ${cost} 点` : undefined}
              accessibilityRole="button"
              accessibilityState={{ disabled: reviewDisabled }}
              disabled={reviewDisabled}
              hitSlop={4}
              onPress={() => { trackProductClick('analysis'); void reviewAnswer(); }}
              style={({ pressed }) => [styles.reviewAction, pressed && !reviewDisabled ? styles.pressed : null, reviewDisabled ? styles.headerActionDisabled : null]}
              testID="study-workbench-review-action"
            >
              <GuideAnchor id="sentence-review" /><AppText color="#FFFFFF" style={styles.actionLabel}>{cached ? '已评分' : reviewLabel}{reviewCost}</AppText>
            </Pressable> : null}
          </View> : null}
        </View>

        <View style={styles.content} testID="study-workbench-content">
          {activeTab === 'mine' ? <View>
            <View style={[styles.responseSection, showAiRegion && !editing && styles.withFeedback]}>
              {editing ? <TextInput accessibilityLabel="我的回答" autoFocus multiline onBlur={() => { onEditingTabChange(undefined); void persistCurrent(); }} onChangeText={changeAnswer} onContentSizeChange={({ nativeEvent }) => setAnswerInputHeight(Math.max(68, Math.ceil(nativeEvent.contentSize.height)))} placeholder="输入回答" placeholderTextColor={colors.mutedForeground} ref={answerInputRef} scrollEnabled={false} style={[styles.input, styles.bodyText, { color: colors.foreground, height: answerInputHeight }]} textAlignVertical="top" value={answerText} /> : <View accessibilityLabel="我的回答内容" style={showAiRegion ? undefined : styles.input}><AppText style={styles.bodyText} color={answerText ? colors.foreground : colors.mutedForeground}>{answerText || (showAiRegion ? '' : recordingUri ? '点击 AI 评分查看回答' : '录音或编辑回答')}</AppText></View>}
              {needsReview && !aiReview && answerText.trim() ? <AppText variant="micro">回答已修改，再次评分将基于文字。</AppText> : null}
              {autoSaveError ? <AppText accessibilityLiveRegion="assertive" color={colors.destructive} variant="micro">{autoSaveError}</AppText> : null}
            </View>
            {showAiRegion ? <View style={styles.aiRegion} testID="study-workbench-ai-region">
              {busy ? <View style={styles.waiting} accessibilityLiveRegion="polite"><ActivityIndicator color={colors.primary}/><AppText color={colors.mutedForeground}>正在评分…</AppText></View> : error ? <>
                <AppText accessibilityLiveRegion="assertive" color={colors.destructive}>{error}</AppText>
                <View style={styles.aiErrorButtons}>
                  {failureRetryable ? <Pressable accessibilityLabel="重试 AI评分" accessibilityRole="button" onPress={() => { trackProductClick('analysis'); void reviewAnswer(); }} style={({ pressed }) => [styles.aiRetry, pressed ? styles.pressed : null]} testID="study-workbench-ai-retry"><AppText color={colors.primary} variant="caption">重试</AppText></Pressable> : null}
                  {failureNeedsDiagnostic ? <Pressable accessibilityLabel="提交 AI 诊断" accessibilityRole="button" onPress={openAiDiagnosticFeedback} style={({ pressed }) => [styles.aiRetry, pressed ? styles.pressed : null]}><AppText color={colors.primary} variant="caption">提交诊断</AppText></Pressable> : null}
                </View>
              </> : aiReview ? <FeedbackReviewContent result={aiReview} answer={answerText} /> : null}
            </View> : null}
          </View> : activeTab === 'reference' ? <View style={styles.referenceSection}>{referenceContent}</View> : <View style={styles.responseSection}>
            {editing ? <TextInput key={`${sessionId}:${cardKey}`} accessibilityLabel="我的笔记" autoFocus multiline onBlur={() => onEditingTabChange(undefined)} onChangeText={noteDraft.change} onContentSizeChange={({ nativeEvent }) => setNoteInputHeight(Math.max(68, Math.ceil(nativeEvent.contentSize.height)))} placeholder="记录要点" placeholderTextColor={colors.mutedForeground} ref={noteInputRef} scrollEnabled={false} style={[styles.input, styles.bodyText, { color: colors.foreground, height: noteInputHeight }]} textAlignVertical="top" value={noteDraft.text} /> : <View accessibilityLabel="我的笔记内容" style={styles.input}><AppText style={styles.bodyText} color={noteDraft.text ? colors.foreground : colors.mutedForeground}>{noteDraft.text || '记录这道题的关键词、易错点或复盘想法'}</AppText></View>}
            {saveError ? <AppText accessibilityLiveRegion="assertive" color={colors.destructive} variant="micro">{saveError}</AppText> : null}
          </View>}
        </View>

        <StudyCardPager
          kind="workbench"
          activeIndex={Math.max(0, tabs.indexOf(activeTab))}
          items={tabs.map(id => ({ id, label: id === 'reference' ? referenceLabel : labels[id] }))}
          onChange={index => selectTab(tabs[index])}
        >
          {showRetry || aiBusy ? <View style={styles.actions}>
            {showRetry ? <Pressable accessibilityLabel="重试保存" accessibilityRole="button" onPress={() => activeTab === 'mine' ? void persistCurrent() : onRetrySave()} style={styles.action}><AppText color={colors.destructive} variant="micro">重试</AppText></Pressable> : null}
            {aiBusy ? <Pressable accessibilityLabel="取消当前 AI 操作" accessibilityRole="button" onPress={() => activeRequest.current?.abort()} style={styles.action}><AppText color={colors.mutedForeground} variant="micro">取消</AppText></Pressable> : null}
          </View> : null}
        </StudyCardPager>
      </View>
      </GestureDetector>
      <LearningReviewConsent visible={showConsent} onChoice={completeAiConsent} />
    </Fragment>
  );
});

const styles = StyleSheet.create({
  header: { alignItems: 'center', flexDirection: 'row', gap: 8, justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 16, paddingBottom: 8 },
  headerTitle: { ...studyMaterial.heading, flex: 1 },
  headerTitleText: studyMaterial.headingText,
  headerActions: { alignItems: 'center', flexDirection: 'row', flexShrink: 0, gap: 6 },
  reviewAction: { ...studyMaterial.blueControl, alignItems: 'center', justifyContent: 'center', minHeight: 30, paddingHorizontal: 12 },
  editAction: { alignItems: 'center', backgroundColor: 'rgba(0,122,255,0.10)', borderRadius: radii.full, justifyContent: 'center', minHeight: 30, paddingHorizontal: 12 },
  actionLabel: { fontSize: 12.5, fontWeight: '600', lineHeight: 17 },
  headerActionDisabled: { opacity: 0.45 },
  content: { paddingHorizontal: 0 },
  responseSection: { gap: 8, minHeight: 88, paddingHorizontal: 18, paddingTop: 4, paddingBottom: 12 },
  referenceSection: { minHeight: 88, paddingHorizontal: 18, paddingTop: 4, paddingBottom: 12 },
  bodyText: { fontSize: 15, lineHeight: 24 },
  input: { backgroundColor: 'transparent', borderRadius: 0, borderWidth: 0, minHeight: 68, padding: 0 },
  withFeedback: { minHeight: 0 },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  aiRegion: { backgroundColor: studySurface, borderRadius: 14, gap: 10, marginHorizontal: 18, paddingHorizontal: 14, paddingVertical: 12 },
  aiErrorButtons: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  aiRetry: { alignItems: 'center', alignSelf: 'flex-start', borderRadius: radii.full, justifyContent: 'center', minHeight: 36, paddingHorizontal: spacing[2] },
  actions: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end' },
  action: { alignItems: 'center', borderRadius: radii.full, justifyContent: 'center', minHeight: 44, paddingHorizontal: spacing[2.5] },
  pressed: { opacity: 0.72 },
});
