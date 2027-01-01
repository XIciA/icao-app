import { readStudyDisplayPreferences, saveStudyDisplayPreferences, studyDisplayPreferenceOwner, DEFAULT_STUDY_DISPLAY_PREFERENCES } from '../platform/study-display-preferences';
import { retainStudyForLogin, peekStudyLogin, finishStudyLogin } from '../recording/login-continuation.native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { captureLearningWriteContext, assertLearningWriteContext, inLocalLearningWorkspace } from '@/features/sync/learning-sync.native';
import { registerMockReport } from '@/features/mock-exam/report-runtime';
import type { ReportPreview } from '@/features/mock-exam/ai-report';
import { scoreListeningExam, type ListeningExamResult } from '@/features/mock-exam/listening-exam';
import { resolveListeningExamRange } from '@/features/mock-exam/listening-session.native';

import { sqliteLearningStore, type LearningStore, migrateLegacyCardState } from '../platform/learning-store.native';
import { loadLearningRecordRecordings, saveLearningRecordRecordings } from '../platform/learning-record-storage.native';
import type {
  CardLearningState,
  LearningRecord,
  QuestionBankCategory,
  QuestionBankDataset,
  QuestionBankStudyItem,
  QuestionBankStudyPackage,
  QuestionBankStudyRecordDescriptor,
  QuestionBankTopic,
  StudyBehavior,
  StudyConsoleTab,
  StudyToolMode,
} from '../types';
import { captureStudyReview, getStudyReview, wasAnswered } from '../lib/study-review.native';
import { getStudyBehavior } from '../lib/study-behavior';
import { withStudyMaterials } from '../lib/study-materials.native';
import { recordingRepository } from '../recording/recording-repository';
import type { RecordingAsset } from '../recording/types';

type SaveFailure = { cardId: string; message: string };

type LegacyStudySessionOptions = {
  dataset: QuestionBankDataset;
  category: QuestionBankCategory;
  topic: QuestionBankTopic;
  initialCardId?: string;
  store?: LearningStore;
};

type PackageStudySessionOptions = {
  studyPackage: QuestionBankStudyPackage;
  store?: LearningStore;
};

export type UseStudySessionOptions = (LegacyStudySessionOptions | PackageStudySessionOptions) & { loginResume?: string; accountId?: string };

const EMPTY_STUDY_BEHAVIOR: StudyBehavior = {
  taskKind: 'recording',
  workbenchTabs: [],
  reviewKind: 'none',
  generatedAudio: false,
  transcriptLabel: '音频原文',
  referenceLabel: '参考答案',
};

function createEmptyCardState(): CardLearningState {
  return {
    visited: false,
    completed: false,
    note: '',
    updatedAt: new Date().toISOString(),
  };
}

function sourceKey(item: QuestionBankStudyItem) {
  return `${item.dataset.id}\u0000${item.category.id}\u0000${item.topic.id}`;
}

async function hydratePersistentStates(store: LearningStore, items: readonly QuestionBankStudyItem[]) {
  const topics = new Map<string, QuestionBankTopic>();
  items.forEach((item) => {
    const key = sourceKey(item);
    const selected = topics.get(key) ?? { ...item.topic, cards: [] };
    if (!selected.cards.some(card => card.id === item.card.id)) selected.cards.push(item.card);
    topics.set(key, selected);
  });
  const loaded = new Map(await Promise.all(Array.from(topics, async ([key, topic]) => (
    [key, await store.getTopicStates(topic)] as const
  ))));

  return Object.fromEntries(items.flatMap((item) => {
    const state = loaded.get(sourceKey(item))?.[item.card.id];
    return state ? [[item.id, state]] : [];
  }));
}

export function preferredWorkbenchTab(tabs: StudyConsoleTab[]) {
  return tabs.includes('reference') ? 'reference' : tabs[0] ?? 'notes';
}

export function useStudySession(options: UseStudySessionOptions) {
  const packageInput = 'studyPackage' in options ? options.studyPackage : undefined;
  const readOnlySnapshot = packageInput?.readOnlySnapshot;
  const readOnly = Boolean(readOnlySnapshot);
  const reviewCandidate = packageInput?.studyReviewRecord ?? packageInput?.listeningReviewRecord;
  const historyReview = useMemo(() => reviewCandidate
    ? getStudyReview(reviewCandidate) : undefined, [reviewCandidate]);
  const historyRecord = historyReview ? reviewCandidate : undefined;
  const legacyDataset = 'studyPackage' in options ? undefined : options.dataset;
  const legacyCategory = 'studyPackage' in options ? undefined : options.category;
  const legacyTopic = 'studyPackage' in options ? undefined : options.topic;
  const initialCardId = 'studyPackage' in options ? options.studyPackage.initialItemId : options.initialCardId;
  const store = options.store ?? sqliteLearningStore;
  const loginKey = legacyDataset && legacyTopic ? `${legacyDataset.id}/${legacyTopic.id}` : packageInput ? `package/${packageInput.id}` : '';
  const [loginResume] = useState(() => readOnly ? undefined : peekStudyLogin(options.loginResume, loginKey, options.accountId));
  useEffect(() => { if (!readOnly) finishStudyLogin(options.loginResume); }, [options.loginResume, readOnly]);
  const writeContext = useRef(captureLearningWriteContext()).current;
  const persistentStates = useRef<Record<string, CardLearningState>>({});
  const savingReport = useRef<Promise<LearningRecord | undefined> | undefined>(undefined);
  const savingCheckpoint = useRef<Promise<void> | undefined>(undefined);
  const legacyItems = useMemo<QuestionBankStudyItem[]>(() => {
    if (!legacyDataset || !legacyCategory || !legacyTopic) return [];
    return legacyTopic.cards.map((card) => ({
      id: card.id,
      dataset: legacyDataset,
      category: legacyCategory,
      topic: legacyTopic,
      card,
    }));
  }, [legacyCategory, legacyDataset, legacyTopic]);
  const items = useMemo(
    () => (packageInput?.items ?? legacyItems).map(withStudyMaterials),
    [legacyItems, packageInput],
  );
  const progressMode = readOnly ? 'session-only' : packageInput?.progressMode ?? 'persistent';
  const recordDescriptor = useMemo<QuestionBankStudyRecordDescriptor | undefined>(() => {
    if (!packageInput) return undefined;
    return historyRecord ? { ...packageInput.record, id: undefined, recordType: 'session', mockExam: undefined } : packageInput.record;
  }, [historyRecord, packageInput]);
  const examMode = recordDescriptor?.recordType === 'mock_exam' && !historyRecord;
  const rememberPosition = progressMode === 'persistent' && !historyRecord && !examMode && (!packageInput || packageInput.resumePractice === true);
  const retainMockRecordings = (Platform.OS !== 'web' || historyRecord?.hasMockReport) && (examMode || historyRecord?.recordType === 'mock_exam' || historyRecord?.source === 'mock-exam');
  const listeningRange = useMemo(() => resolveListeningExamRange(packageInput), [packageInput]);
  const startingIndex = Math.max(0, initialCardId ? items.findIndex((item) => packageInput ? item.id === initialCardId : item.card.id === initialCardId) : 0);
  const initialItem = items[startingIndex];
  const initialBehavior = useMemo(
    () => initialItem ? getStudyBehavior(initialItem.dataset) : EMPTY_STUDY_BEHAVIOR,
    [initialItem],
  );
  const configuredStartedAt = packageInput?.startedAt;
  const configuredStartedAtMillis = configuredStartedAt ? Date.parse(configuredStartedAt) : Number.NaN;
  const startedAt = useRef(loginResume?.startedAt ?? (Number.isFinite(configuredStartedAtMillis) ? configuredStartedAtMillis : Date.now())).current;
  const sessionId = useRef(
    loginResume?.sessionId ?? packageInput?.id ?? `study-${startedAt.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  ).current;
  const sessionStartedAt = useRef(
    Number.isFinite(configuredStartedAtMillis) && configuredStartedAt
      ? configuredStartedAt
      : new Date(startedAt).toISOString(),
  ).current;
  const finishedAt = useRef<string | undefined>(undefined);
  const committedReport = useRef<LearningRecord | undefined>(undefined);
  const practiceStarted = useRef(loginResume?.practiceStarted ?? false);
  const listeningResult = useRef<ListeningExamResult | undefined>(loginResume?.listeningResult);
  const [states, setStates] = useState<Record<string, CardLearningState>>({});
  const statesRef = useRef(states);
  const attemptStates = useRef<Record<string, CardLearningState>>({});
  const [hydrated, setHydrated] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState<string>();
  const [saveFailure, setSaveFailure] = useState<SaveFailure>();
  const pendingProgress = useRef(new Map<string, Promise<void>>());
  const failedProgress = useRef(new Set<string>());
  const progressRetryDelay = useRef(1000);
  const [currentIndex, setCurrentIndex] = useState(startingIndex);
  const committedIndex = useRef(startingIndex);
  const [visitedIndexes, setVisitedIndexes] = useState<Set<number>>(() => new Set([startingIndex]));
  const [completedCardIds, setCompletedCardIds] = useState<Set<string>>(() => new Set());
  const [revealed, setRevealed] = useState(false);
  const [autoReveal, setAutoReveal] = useState(false);
  const [autoPlay, setAutoPlay] = useState(true);
  const [showTranslation, setShowTranslation] = useState(true);
  const [preferenceError, setPreferenceError] = useState<string>();
  const preferenceOwner = useRef(studyDisplayPreferenceOwner()).current;
  const displayPreferences = useRef({ ...DEFAULT_STUDY_DISPLAY_PREFERENCES });
  const updateDisplayPreferences = useCallback((patch: Partial<typeof displayPreferences.current>) => {
    displayPreferences.current = { ...displayPreferences.current, ...patch };
    setPreferenceError(undefined);
    if (readOnly) return;
    void saveStudyDisplayPreferences(displayPreferences.current, preferenceOwner).catch(() => setPreferenceError('学习设置未保存，请重试。'));
  }, [preferenceOwner, readOnly]);
  const [activeTab, setActiveTab] = useState<StudyConsoleTab>(() => preferredWorkbenchTab(initialBehavior.workbenchTabs));
  const [toolMode, setToolModeState] = useState<StudyToolMode>();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const answersRef = useRef(answers);
  const [recordings, setRecordings] = useState<Record<string, RecordingAsset>>(loginResume?.recordings ?? {});
  const recordingsRef = useRef(recordings);
  const [feedbackCardIds, setFeedbackCardIds] = useState<Set<string>>(() => new Set(loginResume?.feedbackCardIds));
  const [playRequestToken, setPlayRequestToken] = useState(0);
  const [report, setReport] = useState<LearningRecord>();

  answersRef.current = answers;
  statesRef.current = states;
  recordingsRef.current = recordings;

  const item = items[currentIndex];
  const card = item?.card;
  const behavior = useMemo(
    () => item ? getStudyBehavior(item.dataset) : EMPTY_STUDY_BEHAVIOR,
    [item],
  );
  const cardState = item ? states[item.id] : undefined;

  useEffect(() => {
    let active = true;
    setHydrated(false);
    setLoadError(undefined);

    const hydrate = (saved: Record<string, CardLearningState>) => {
      if (!active) return;
      persistentStates.current = saved;
      // Ordinary choice practice resumes its last selection; exams and session-only
      // packages keep fresh attempts. Speaking answers remain session-owned.
      const choiceStates = !examMode && progressMode === 'persistent' ? Object.fromEntries(items.flatMap(entry =>
        entry.dataset.id === 'listening' && saved[entry.id] ? [[entry.id, { ...saved[entry.id] }]] : [])) : {};
      // Reauthentication resumes the live edits, even when their source was a historical report.
      const initialStates = readOnlySnapshot?.states ?? loginResume?.states ?? historyReview?.states ?? choiceStates;
      answersRef.current = { ...(readOnlySnapshot?.answers ?? loginResume?.answers ?? historyReview?.answers ?? {}) };
      if (readOnlySnapshot) { recordingsRef.current = readOnlySnapshot.recordings ?? {}; setRecordings(recordingsRef.current); }
      setAnswers(answersRef.current);
      statesRef.current = initialStates;
      setStates(initialStates);
      attemptStates.current = loginResume?.attemptStates ? { ...loginResume.attemptStates } : historyReview
        ? Object.fromEntries(Object.entries(historyReview.states).map(([id, state]) => [id, { ...state, visited: false }]))
        : {};
      // Resume only ordinary topic practice. Explicit question links, exams and
      // historical packages retain their own ordering and entry semantics.
      let resumeIndex = loginResume?.currentItemId ? Math.max(0, items.findIndex(item => item.id === loginResume.currentItemId)) : startingIndex;
      if (!loginResume && rememberPosition && !initialCardId) {
        let latest = 0;
        items.forEach((entry, index) => {
          const previous = saved[entry.id];
          // Older clients saved visited/updatedAt before lastVisitedAt existed.
          // Preserve their best available position on the first upgraded session.
          const timestamp = Date.parse(previous?.lastVisitedAt ?? (previous?.visited ? previous.updatedAt : '') ?? '');
          if (Number.isFinite(timestamp) && timestamp > latest) { latest = timestamp; resumeIndex = index; }
        });
      }
      committedIndex.current = resumeIndex;
      setCurrentIndex(resumeIndex);
      setVisitedIndexes(new Set([resumeIndex, ...items.flatMap((item, index) => loginResume?.visitedItemIds?.includes(item.id) ? [index] : [])]));
      const completed = readOnly ? initialStates : attemptStates.current;
      setCompletedCardIds(new Set(Object.keys(completed).filter(id => completed[id].completed)));
      setRevealed(readOnly || !examMode && (displayPreferences.current.autoReveal || Boolean(initialStates[items[resumeIndex]?.id]?.selectedChoiceIndex !== undefined)));
      setAutoReveal(readOnly || !examMode && displayPreferences.current.autoReveal);
      setAutoPlay(!readOnly && displayPreferences.current.autoPlay);
      setShowTranslation(displayPreferences.current.showTranslation !== false);
      setPlayRequestToken(!readOnly && (examMode || (!historyRecord && displayPreferences.current.autoPlay)) ? 1 : 0);
      setActiveTab(preferredWorkbenchTab(initialBehavior.workbenchTabs));
      setHydrated(true);
    };
    if (progressMode === 'session-only') {
      hydrate({});
      return () => { active = false; };
    }
    void Promise.all([
      hydratePersistentStates(store, items),
      readStudyDisplayPreferences(preferenceOwner),
      historyRecord && retainMockRecordings
        ? inLocalLearningWorkspace(writeContext, () => loadLearningRecordRecordings(historyRecord.id))
        : Promise.resolve(undefined),
    ]).then(([saved, preferences, savedRecordings]) => {
      if (!active) return;
      displayPreferences.current = preferences;
      if (savedRecordings) {
        recordingsRef.current = Object.fromEntries(items.flatMap(entry => {
          const asset = savedRecordings[entry.id];
          return asset?.cardId === entry.card.id ? [[entry.id, asset]] : [];
        }));
        setRecordings(recordingsRef.current);
      }
      hydrate(saved);
    }).catch(() => {
      if (!active) return;
      setLoadError('学习进度读取失败，请重试。');
      setHydrated(true);
    });
    return () => { active = false; };
  }, [historyRecord, historyReview, initialBehavior, initialCardId, items, loadAttempt, rememberPosition, progressMode, startingIndex, store, loginResume, retainMockRecordings, writeContext, examMode, preferenceOwner, readOnly, readOnlySnapshot]);

  const resolveItem = useCallback((itemOrCardId: string) => {
    if (item && (item.id === itemOrCardId || item.card.id === itemOrCardId)) return item;
    return items.find((candidate) => candidate.id === itemOrCardId)
      ?? items.find((candidate) => candidate.card.id === itemOrCardId);
  }, [item, items]);

  const saveProgress = useCallback((id: string, progress: CardLearningState) => {
    const target = resolveItem(id);
    if (readOnly || !target) return Promise.resolve();
    const operation = store.saveCardState(target.topic.id, target.card.id, progress, target.dataset.id, writeContext)
      .then(() => {
        if (pendingProgress.current.get(id) !== operation) return;
        failedProgress.current.delete(id);
        if (!failedProgress.current.size) { setSaveFailure(undefined); progressRetryDelay.current = 1000; }
      }, () => {
        if (pendingProgress.current.get(id) !== operation) return;
        failedProgress.current.add(id);
        setSaveFailure({ cardId: id, message: '保存失败，内容仍保留在当前页面。' });
      }).finally(() => {
        if (pendingProgress.current.get(id) === operation) pendingProgress.current.delete(id);
      });
    pendingProgress.current.set(id, operation);
    return operation;
  }, [resolveItem, store, writeContext, readOnly]);

  const flushProgress = useCallback(async () => {
    if (readOnly) return;
    assertLearningWriteContext(writeContext);
    await Promise.all(pendingProgress.current.values());
    await Promise.all([...failedProgress.current].map(id => saveProgress(id, persistentStates.current[id])));
    await Promise.all(pendingProgress.current.values());
    assertLearningWriteContext(writeContext);
    if (failedProgress.current.size) throw new Error('learning_progress_save_failed');
  }, [saveProgress, writeContext, readOnly]);

  const persistCard = useCallback((itemOrCardId: string, patch: Partial<CardLearningState>) => {
    const target = resolveItem(itemOrCardId);
    if (readOnly || !target) return undefined;
    assertLearningWriteContext(writeContext);
    const current = statesRef.current[target.id] ?? createEmptyCardState();
    const next = migrateLegacyCardState({
      ...current,
      ...patch,
      visited: current.visited || Boolean(patch.visited) || Object.keys(patch).length > 0,
      updatedAt: new Date().toISOString(),
    });
    {
      const attempt = attemptStates.current[target.id] ?? createEmptyCardState();
      attemptStates.current[target.id] = { ...attempt, ...patch, visited: true, updatedAt: next.updatedAt };
    }
    const nextStates = { ...statesRef.current, [target.id]: next };
    statesRef.current = nextStates;
    setStates(nextStates);
    if (progressMode === 'persistent') {
      const previous = persistentStates.current[target.id];
      const progress = { ...previous, ...next, completed: Boolean(previous?.completed || next.completed) };
      persistentStates.current[target.id] = progress;
      void saveProgress(target.id, progress);
    }
    return next;
  }, [progressMode, resolveItem, saveProgress, writeContext, readOnly]);

  useEffect(() => {
    if (readOnly || !hydrated || loadError || !item) return;
    if (historyRecord) {
      attemptStates.current[item.id] = { ...(statesRef.current[item.id] ?? createEmptyCardState()), visited: true };
    } else {
      persistCard(item.id, { visited: true, ...(rememberPosition ? { lastVisitedAt: new Date().toISOString() } : {}) });
    }
  }, [historyRecord, hydrated, item, loadError, rememberPosition, persistCard, readOnly]);

  const retrySave = useCallback(() => {
    void flushProgress().catch(() => undefined);
  }, [flushProgress]);

  useEffect(() => {
    if (!saveFailure) return;
    const timer = setTimeout(() => {
      progressRetryDelay.current = Math.min(progressRetryDelay.current * 2, 30000);
      retrySave();
    }, progressRetryDelay.current);
    return () => clearTimeout(timer);
  }, [saveFailure, retrySave]);

  const markCompleted = useCallback((itemOrCardId: string) => {
    const target = resolveItem(itemOrCardId);
    if (readOnly || !target || (historyRecord && !practiceStarted.current)) return;
    setCompletedCardIds((current) => new Set(current).add(target.id));
    persistCard(target.id, { completed: true });
  }, [historyRecord, persistCard, resolveItem, readOnly]);

  const revealCurrent = useCallback((persistAcrossCards = false) => {
    if (!item || examMode) return;
    if (persistAcrossCards) { setAutoReveal(true); updateDisplayPreferences({ autoReveal: true }); }
    setRevealed(true);
    markCompleted(item.id);
  }, [examMode, item, markCompleted, updateDisplayPreferences]);

  const collapseAnswers = useCallback(() => {
    setAutoReveal(false);
    setRevealed(false);
    updateDisplayPreferences({ autoReveal: false });
  }, [updateDisplayPreferences]);

  const toggleAnswers = useCallback(() => {
    setActiveTab(preferredWorkbenchTab(behavior.workbenchTabs));
    if (revealed) collapseAnswers();
    else revealCurrent(true);
  }, [behavior.workbenchTabs, collapseAnswers, revealCurrent, revealed]);

  const setToolMode = useCallback((mode?: StudyToolMode) => {
    if (examMode || (readOnly && mode === 'highlight')) return;
    setToolModeState(mode);
    if (mode === 'highlight' && !revealed) revealCurrent(false);
  }, [examMode, revealCurrent, revealed, readOnly]);

  const goTo = useCallback((nextIndex: number, requestAutoPlay = true) => {
    if (nextIndex < 0 || nextIndex >= items.length || nextIndex === currentIndex) return;
    if (examMode && (nextIndex !== committedIndex.current + 1 || (committedIndex.current === listeningRange?.endIndex && !listeningResult.current))) return;
    committedIndex.current = nextIndex;
    const nextItem = items[nextIndex];
    const nextBehavior = getStudyBehavior(nextItem.dataset);
    setCurrentIndex(nextIndex);
    setVisitedIndexes((current) => new Set(current).add(nextIndex));
    if (requestAutoPlay && (examMode || autoPlay)) setPlayRequestToken((current) => current + 1);
    setToolModeState(undefined);
    setActiveTab(preferredWorkbenchTab(nextBehavior.workbenchTabs));
    setRevealed(examMode ? false : autoReveal || statesRef.current[nextItem.id]?.selectedChoiceIndex !== undefined);
    if (!examMode && autoReveal) markCompleted(nextItem.id);
  }, [autoReveal, autoPlay, currentIndex, examMode, items, listeningRange, markCompleted]);

  const chooseOption = useCallback((choiceIndex: number, revealAnswer = true) => {
    if (readOnly || !item || (examMode && (currentIndex !== committedIndex.current || (item.dataset.id === 'listening' && listeningResult.current)))) return;
    if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= (item.card.choices?.length ?? 0)) return;
    practiceStarted.current = true;
    persistCard(item.id, { selectedChoiceIndex: choiceIndex, completed: true });
    setCompletedCardIds((current) => new Set(current).add(item.id));
    if (!examMode && revealAnswer) setRevealed(true);
  }, [currentIndex, examMode, item, persistCard, readOnly]);

  const recordAnswer = useCallback(async (recording: RecordingAsset) => {
    if (readOnly || !item) return;
    assertLearningWriteContext(writeContext);
    // Use the synchronous ref so a duplicate callback cannot win before React renders.
    if (examMode) {
      const accepted = recordingsRef.current[item.id];
      if (accepted?.id === recording.id) return accepted;
      if (accepted || currentIndex !== committedIndex.current) throw new Error('mock_answer_locked');
    }
    if (historyRecord && retainMockRecordings && !historyRecord.hasMockReport) {
      const retained = await inLocalLearningWorkspace(writeContext, () => saveLearningRecordRecordings(
        historyRecord.id, { ...recordingsRef.current, [item.id]: recording },
        () => assertLearningWriteContext(writeContext), true,
      ));
      recording = retained[item.id];
      // A completed write belongs to the old workspace even if logout just began.
      try { assertLearningWriteContext(writeContext); } catch { return recording; }
    }
    practiceStarted.current = true;
    const previous = recordingsRef.current[item.id];
    const nextRecordings = { ...recordingsRef.current, [item.id]: recording };
    recordingsRef.current = nextRecordings;
    setRecordings(nextRecordings);
    // An AI review checkpoint may start before React renders this replacement recording.
    answersRef.current = { ...answersRef.current, [item.id]: '' };
    setAnswers(answersRef.current);
    persistCard(item.id, { recorded: true, recordingDurationMillis: recording.durationMillis, completed: true });
    setCompletedCardIds((current) => new Set(current).add(item.id));
    if (!examMode) setRevealed(true);
    if (!examMode && behavior.workbenchTabs.includes('mine')) setActiveTab('mine');
    if (previous && previous.id !== recording.id && !(historyRecord?.hasMockReport && previous.persistentPath)) recordingRepository.discard(previous);
    return recording;
  }, [behavior.workbenchTabs, currentIndex, examMode, item, persistCard, historyRecord, retainMockRecordings, writeContext, readOnly]);

  const clearRecording = useCallback(async () => {
    if (readOnly || examMode || !item) return;
    const previous = recordingsRef.current[item.id];
    const nextRecordings = { ...recordingsRef.current };
    delete nextRecordings[item.id];
    if (historyRecord && retainMockRecordings && !historyRecord.hasMockReport) {
      await inLocalLearningWorkspace(writeContext, () => saveLearningRecordRecordings(
        historyRecord.id, nextRecordings, () => assertLearningWriteContext(writeContext), true,
      ));
    }
    practiceStarted.current = true;
    recordingsRef.current = nextRecordings;
    setRecordings(nextRecordings);
    if (previous && !(historyRecord?.hasMockReport && previous.persistentPath)) recordingRepository.discard(previous);
    const answered = Boolean(answersRef.current[item.id]?.trim()) || statesRef.current[item.id]?.selectedChoiceIndex !== undefined;
    persistCard(item.id, { recorded: false, completed: answered });
    if (!answered) setCompletedCardIds((current) => { const next = new Set(current); next.delete(item.id); return next; });
  }, [examMode, item, persistCard, historyRecord, retainMockRecordings, writeContext, readOnly]);

  const updateAnswer = useCallback((text: string) => {
    if (readOnly || !item || text === (answersRef.current[item.id] ?? '')) return;
    practiceStarted.current = true;
    persistCard(item.id, { visited: true });
    answersRef.current = { ...answersRef.current, [item.id]: text };
    setAnswers(answersRef.current);
  }, [item, persistCard, readOnly]);

  const markFeedback = useCallback(() => {
    if (readOnly || !item) return;
    practiceStarted.current = true;
    persistCard(item.id, { visited: true });
    setFeedbackCardIds((current) => new Set(current).add(item.id));
  }, [item, persistCard, readOnly]);

  const saveReport = useCallback(async (
    reason: 'abort' | 'complete',
    metrics?: { annotationCount?: number; noteCount?: number; sessionRecap?: LearningRecord['sessionRecap']; mockReport?: ReportPreview },
    checkpoint = false,
  ) => {
    if (readOnly || (historyRecord && !practiceStarted.current)) return undefined;
    assertLearningWriteContext(writeContext);
    if (!hydrated || loadError || !items.length) return undefined;
    if (committedReport.current) return committedReport.current;
    await flushProgress();
    const sessionItemIds = new Set(
      historyRecord ? items.map(entry => entry.id) : Array.from(visitedIndexes).flatMap((index) => items[index]?.id ?? []),
    );
    const sessionStates = Object.entries(statesRef.current).filter(([itemId]) => sessionItemIds.has(itemId));
    const legacyAnnotationCount = sessionStates.reduce(
      (count, [, state]) => count + (state.tagIds?.length ?? 0) + (state.highlights?.length ?? 0),
      0,
    );
    const legacyNoteCount = sessionStates.filter(([, state]) => state.note.trim()).length;
    const updatedAt = new Date().toISOString();
    if (!checkpoint) finishedAt.current ??= updatedAt;
    const descriptor = recordDescriptor ?? {
      bankId: legacyDataset?.id ?? 'mock_exam',
      bankTitle: legacyDataset?.title ?? '',
      categoryTitle: legacyCategory?.name ?? '',
      topicTitle: legacyTopic?.name ?? '',
      recordType: 'session' as const,
    };
    const isExam = descriptor.recordType === 'mock_exam';
    const selectedItems = isExam || historyRecord ? items : items.filter((entry) => attemptStates.current[entry.id]?.visited);
    const studyReview = captureStudyReview(selectedItems, attemptStates.current, answersRef.current);
    if (!studyReview && isExam) throw new Error('mock_exam_review_unavailable');
    if (!studyReview) return undefined;
    const answeredCount = selectedItems.filter((entry) => wasAnswered(studyReview, entry.id)).length;
    const correctCount = selectedItems.filter(({ id, card }) => card.correctChoiceIndex !== undefined
      && studyReview.states[id]?.selectedChoiceIndex === card.correctChoiceIndex).length;
    const nextReport: LearningRecord = {
      schemaVersion: 5,
      id: descriptor.id ?? `session-${sessionId}`,
      sessionId,
      bankId: descriptor.bankId,
      bankTitle: descriptor.bankTitle,
      categoryTitle: descriptor.categoryTitle,
      topicTitle: descriptor.topicTitle,
      completedCount: answeredCount,
      answeredCount,
      studiedCount: selectedItems.filter((entry) => attemptStates.current[entry.id]?.visited).length,
      totalCount: selectedItems.length,
      correctCount,
      sessionRecap: metrics?.sessionRecap,
      annotationCount: metrics?.annotationCount ?? legacyAnnotationCount,
      noteCount: metrics?.noteCount ?? legacyNoteCount,
      feedbackCount: feedbackCardIds.size,
      durationSeconds: Math.max(1, Math.round((Date.now() - startedAt) / 1000)),
      reason,
      createdAt: finishedAt.current ?? updatedAt,
      updatedAt,
      recordType: descriptor.recordType ?? (descriptor.mockExam ? 'mock_exam' : 'session'),
      ...(descriptor.mockExam ? { mockExam: { ...descriptor.mockExam, ...(listeningResult.current ? { listeningResult: listeningResult.current } : {}) } } : {}),
      studyReview,
      source: descriptor.source ?? (isExam ? 'mock-exam' : 'question-bank'),
      ...(descriptor.hotspot ? { hotspot: descriptor.hotspot } : {}),
    };
    if (retainMockRecordings && !historyRecord?.hasMockReport && Object.keys(recordingsRef.current).length) {
      const retained = await inLocalLearningWorkspace(writeContext, () => saveLearningRecordRecordings(
        nextReport.id, recordingsRef.current, () => assertLearningWriteContext(writeContext),
      ));
      // Preserve references for retry if saving the report itself fails.
      if (!historyRecord) {
        recordingsRef.current = retained;
        setRecordings(retained);
      }
    }
    await store.addRecord(nextReport, writeContext);
    if (checkpoint) return nextReport;
    let finalReport = nextReport;
    if (metrics?.mockReport && isExam && !historyRecord) {
      try {
        const registered = await registerMockReport(nextReport, metrics.mockReport, recordingsRef.current, writeContext);
        finalReport = registered ? { ...nextReport, hasMockReport: true }
          : { ...nextReport, mockReportError: '没有可评分的录音，本次未扣点。' };
      } catch {
        // Exam history must remain usable even if AI or local media storage is unavailable.
        finalReport = { ...nextReport, mockReportError: '考试已保存，评分未启动，本次未扣点。' };
      }
    }
    committedReport.current = finalReport;
    setReport(finalReport);
    recordingRepository.cleanupSession(sessionId);
    return finalReport;
  }, [feedbackCardIds.size, historyRecord, items, legacyCategory?.name, legacyDataset?.id, legacyDataset?.title, legacyTopic?.name, recordDescriptor, sessionId, startedAt, store, visitedIndexes, writeContext, hydrated, loadError, flushProgress, retainMockRecordings, readOnly]);

  const saveCheckpoint = useCallback((): Promise<void> => {
    if (committedReport.current || savingReport.current) return Promise.reject(new Error('study_checkpoint_unavailable'));
    if (savingCheckpoint.current) return savingCheckpoint.current;
    practiceStarted.current = true;
    const operation = saveReport('abort', undefined, true).then(record => {
      if (!record) throw new Error('study_checkpoint_unavailable');
    });
    savingCheckpoint.current = operation;
    void operation.finally(() => { if (savingCheckpoint.current === operation) savingCheckpoint.current = undefined; }).catch(() => undefined);
    return operation;
  }, [saveReport]);

  const finish = useCallback((reason: 'abort' | 'complete', metrics?: { annotationCount?: number; noteCount?: number; sessionRecap?: LearningRecord['sessionRecap']; mockReport?: ReportPreview }) => {
    if (savingReport.current) return savingReport.current;
    const operation = savingCheckpoint.current
      ? savingCheckpoint.current.catch(() => undefined).then(() => saveReport(reason, metrics))
      : saveReport(reason, metrics);
    savingReport.current = operation;
    void operation.finally(() => { if (savingReport.current === operation) savingReport.current = undefined; }).catch(() => undefined);
    return operation;
  }, [saveReport]);
  const saveListeningResult = useCallback(async () => {
    if (!examMode || !listeningRange || committedIndex.current !== listeningRange.endIndex) return undefined;
    if (savingReport.current) return savingReport.current;
    if (committedReport.current) return committedReport.current;
    listeningResult.current ??= scoreListeningExam(listeningRange, statesRef.current);
    // A late listening checkpoint must never replace the completed multi-section paper.
    const previous = savingCheckpoint.current;
    const save = () => saveReport(listeningRange.endIndex === items.length - 1 ? 'complete' : 'abort', undefined, true);
    const result = previous ? previous.catch(() => undefined).then(save) : save();
    const pending = result.then(() => undefined, () => undefined);
    savingCheckpoint.current = pending;
    try { return await result; }
    finally { if (savingCheckpoint.current === pending) savingCheckpoint.current = undefined; }
  }, [examMode, items.length, listeningRange, saveReport]);

  useEffect(() => () => { if (!readOnly) recordingRepository.cleanupSession(sessionId); }, [sessionId, readOnly]);
  const prepareLogin = useCallback(async (returnPath?: string) => {
    if (readOnly) return '';
    // An untouched review already has a parent record. A login alone is not a new attempt.
    if (!historyRecord || practiceStarted.current) await saveCheckpoint();
    return retainStudyForLogin({ key: loginKey, sessionId, startedAt,
      accountId: options.accountId, currentItemId: items[committedIndex.current]?.id,
      visitedItemIds: [...visitedIndexes].flatMap(index => items[index]?.id ?? []),
      studyPackage: packageInput, returnPath,
      attemptStates: { ...attemptStates.current }, practiceStarted: practiceStarted.current,
      listeningResult: listeningResult.current, feedbackCardIds: [...feedbackCardIds],
      states: { ...statesRef.current }, answers: { ...answersRef.current }, recordings: { ...recordingsRef.current } }, recordingRepository);
  }, [loginKey, saveCheckpoint, sessionId, startedAt, options.accountId, items, visitedIndexes, packageInput, readOnly, historyRecord, feedbackCardIds]);

  return {
    readOnly,
    examMode,
    behavior,
    historyRecord,
    historyReview,
    sessionId,
    sessionStartedAt,
    hydrated,
    loadError,
    retryHydration: () => setLoadAttempt((current) => current + 1),
    items,
    item,
    states,
    card,
    cardState,
    currentIndex,
    visitedIndexes,
    // Presentation only: cumulative visits must not import past answers into this attempt.
    learnedIndexes: new Set(items.flatMap((entry, index) =>
      persistentStates.current[entry.id]?.visited || states[entry.id]?.visited ? [index] : [])),
    completedCardIds,
    revealed,
    autoReveal,
    autoPlay,
    preferenceError,
    showTranslation,
    setShowTranslation: (enabled: boolean) => { setShowTranslation(enabled); updateDisplayPreferences({ showTranslation: enabled }); },
    setMemorizeMode: (enabled: boolean) => enabled ? revealCurrent(true) : collapseAnswers(),
    setAutoPlay: (enabled: boolean) => { setAutoPlay(enabled); updateDisplayPreferences({ autoPlay: enabled }); },
    activeTab,
    setActiveTab,
    toolMode,
    setToolMode,
    answers,
    answerText: item ? answers[item.id] ?? '' : '',
    recordings,
    recording: item ? recordings[item.id] : undefined,
    playRequestToken,
    report,
    saveFailure,
    persistCard,
    retrySave,
    markCompleted,
    revealCurrent,
    collapseAnswers,
    toggleAnswers,
    goTo,
    chooseOption,
    recordAnswer,
    clearRecording,
    updateAnswer,
    markFeedback,
    finish,
    saveCheckpoint,
    flushProgress,
    prepareLogin,
    saveListeningResult,
  };
}
