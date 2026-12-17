import { useLatestAnswerRecording } from '@/features/learning-collaboration/use-latest-answer-recording';
import { useCommunitySetting } from '@/features/learning-collaboration/community-setting';
import { queueStudentRecording } from '@/features/learning-collaboration/recording-archive';
import { openBankTool } from './bank-tools';
import { SentenceExportScreen } from '../export/SentenceExportScreen';
import { StudySettingsSheet, type StudyMoreAction } from './StudySettingsSheet.native';
import { CommunityCard, AskTeacherButton } from '@/features/learning-collaboration/StudyCollaboration';
import { finishVoiceAnswer, deactivateVoiceStudySession, voiceSnapshot } from '@/features/voice-study/voice-session';
import { bindVoiceStudyBridge, getVoiceStudyBridge } from '@/features/voice-study/study-bridge';
import { useWordLookupUpdates } from '@/features/question-bank/static-word-lookup/use-word-lookup';
import { useAuth } from '@/features/auth/AuthProvider';
import { registerSessionRecovery } from '@/features/auth/session-recovery';
import { OfflineBadge } from './OfflineBadge';
import { verifyMockAnswers } from '@/features/mock-exam/report-media';
import { prepareMockReport, type ReportPreview } from '@/features/mock-exam/ai-report';
import { MOCK_EXAM_MODULE_LABELS } from '@/features/mock-exam/rules.native';
import { createSentenceReplayLedger } from '@/features/mock-exam/sentence-replay';
import { annotationBlockText } from '@/features/question-bank/annotations/text-block';
import { listeningAnswerResults } from '../lib/listening-answer-results';
import { GlobalLoadingScreen } from '@/components/states/GlobalLoadingScreen';
import { useRouter as useExitRouter, useFocusEffect, type Href } from 'expo-router';
import { answerCardMarkers } from '../annotations/answer-card-markers.native';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { GuideScrollView } from '@/features/usage-guide/GuideScrollView';
import { GuideAnchor, useGuide, useGuideTarget } from '@/features/usage-guide/GuideBindings';
import { TutorialTarget, useTutorial } from '@/features/usage-guide/TutorialContext';
import { TUTORIAL_STEPS } from '@/features/usage-guide/tutorial-model';
import { annotatedThisSession } from '../lib/session-recap';
import { readAnnotationStore } from '../annotations/annotation-store.native';
import { useSaveAction } from '@/features/vocabulary/use-save-action.native';
import { setClickStudyContext, trackProductClick } from '@/platform/product-clicks.native';
import { usePreventRemove } from '@react-navigation/native';
import { Check, ChevronLeft, ChevronRight, Clock, Flag, Grid3X3, Languages, Star } from '@/components/ui/icons';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, Keyboard, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  ReduceMotion,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenSafeArea as SafeAreaView } from '@/components/platform/ScreenSafeArea';
import { CenteredState } from '@/components/states/CenteredState';
import { contentFailure } from '../lib/content-failure';
import { requestErrorActionLabel, type RequestErrorAction } from '@/platform/request-error';
import { NativeScreenBoundary } from '@/components/states/NativeScreenBoundary.native';
import { AppContentFrame } from '@/components/platform/AppContentFrame';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText, BottomSheet, Button } from '@/components/ui';
import { getCommerceEntitlementSnapshot, subscribeCommerceEntitlementChanges } from '@/features/native-commercial-testflight/commerce-entitlement-events';
import { getEmbeddedQuestionBanks } from '../data/repository.native';
import { contentReleaseOf } from '../data/content-version.native';
import { contentFingerprint } from '../annotations/text';
import { StudyHistoryPersonalContent } from './StudyHistoryPersonalContent.native';
import { colors, motion, radii, spacing } from '@/theme';
import { GlassSurface, glassShell } from '@/components/visual/GlassSurface';
import { categoryName } from '../lib/catalog-browser';
import { studyMaterial, studyInk, studySurface, studyToolLayout } from './study-material';
import { useWordFavorites } from '@/features/vocabulary/progress-store.native';
import { resolveListeningExamRange } from '@/features/mock-exam/listening-session.native';
import { ExamQuestionAudio } from './ExamQuestionAudio.native';
import { annotationToneColors } from '../annotations/colors';
import { questionBankCardTargetKey } from '../annotations/card-index';
import { useQuestionAnnotations } from '../annotations/use-question-annotations-with-save.native';
import type { AnnotationTextBlockId, QuestionBankAnnotationStore } from '../annotations/types';
import { useStudySession } from '../hooks/useStudySession.native';
import { useQuestionBankAsset } from '../hooks/useQuestionBankAsset';
import { QuestionBankAssetResolverContext } from '../hooks/asset-resolver-context';
import { useQuestionBankAudioPreload } from '../hooks/useQuestionBankAudioPreload';
import { resolveWordLookupInteraction, showsWordLookupModeToggle } from '../lib/word-lookup-interaction';
import { getConnectivity, subscribeConnectivity, type Connectivity } from '../platform/network-service';
import { findStaticWordLookup, hasStaticWordLookup, type StaticWordLookupEntry } from '../static-word-lookup/repository';
import type {
  LearningRecord,
  QuestionBankCategory,
  QuestionBankDataset,
  QuestionBankStudyPackage,
  QuestionBankTopic,
} from '../types';
import { boundedHorizontalSwipe, horizontalSwipeDirection } from '../lib/study-gestures';
import { AnnotationFloatingPanel, AnnotationToolbar } from './AnnotationToolbar.native';
import { AnswerCardSheet } from './AnswerCardSheet.native';
import { LookupPronunciation } from './LookupPronunciation';
import { InteractiveStudyText } from './InteractiveStudyText';
import { ImageQuestionCard } from './ImageQuestionCard';
import { StudyAudioPlayer } from './StudyAudioPlayer';
import { StudyCardStack } from './StudyCardStack';
import { StudyReport } from './StudyReport.native';
import { StudyTaskRenderer } from './StudyTaskRenderer.native';
import { StudyWorkbench, type StudyWorkbenchHandle, type StudyWorkbenchFeedbackCache } from './StudyWorkbench.native';
import { Screen } from '@/components/ui/Screen';

type NavigationProps = {
  voiceEntry?: boolean;
  loginResume?: string;
  onReturn?: () => void;
  returnTo?: 'annotations' | 'radio';
  returnHref?: Href;
  returnLabel?: string;
  sourceRoute?: string;
};

type Props = NavigationProps & ({
  dataset: QuestionBankDataset;
  category: QuestionBankCategory;
  topic: QuestionBankTopic;
  initialCardId?: string;
  studyPackage?: never;
} | {
  dataset?: never;
  category?: never;
  topic?: never;
  initialCardId?: never;
  studyPackage: QuestionBankStudyPackage;
});

export function QuestionBankStudyScreen(props: Props) {
  useWordLookupUpdates();
  const fallbackHref: Href = props.returnHref ?? (props.returnTo === 'annotations' ? '/annotations' : props.returnTo === 'radio' ? '/content/radio' : props.dataset ? { pathname: '/question-bank/[bankId]', params: { bankId: props.dataset.id } } : '/(tabs)');
  return <NativeScreenBoundary title={props.studyPackage?.studyReviewRecord ? '学习记录' : props.studyPackage?.record.recordType === 'mock_exam' ? '模拟考试' : '题库学习'} onExit={props.onReturn} fallbackHref={fallbackHref} resetKey={props.studyPackage?.id ?? `${props.dataset?.id}/${props.category?.id}/${props.topic?.id}`}><StudyContent {...props} /></NativeScreenBoundary>;
}

// Display the actual time spent. The existing mock exam has no submission deadline.
function ExamElapsedTime({ startedAt }: { startedAt: string }) {
  const start = Date.parse(startedAt);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Number.isFinite(start) ? Math.max(0, Math.floor((now - start) / 1000)) : 0;
  const label = [Math.floor(seconds / 60), seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
  return <View style={styles.examTimer} accessible accessibilityLabel={'本次用时 ' + label}>
    <Clock color={colors.destructive} size={13} />
    <AppText style={styles.examTimerText}>{label}</AppText>
  </View>;
}

function StudyContent(props: Props) {
  const auth = useAuth();
  const [recoveringLogin, setRecoveringLogin] = useState(false);
  const [voiceFocused, setVoiceFocused] = useState(false);
  const replayLedger = props.studyPackage ? (props.studyPackage.sentenceReplay ??= createSentenceReplayLedger()) : undefined;
  const { onReturn, returnTo, returnHref, returnLabel, sourceRoute } = props;
  const readOnly = Boolean(props.studyPackage?.readOnlySnapshot);
  const router = useRouter();
  const exitRouter = useExitRouter();
  const tutorial = useTutorial();
  const guide = useGuide();
  const pauseGuide = guide?.pause;
  const guideCurrent = guide?.current;
  useFocusEffect(useCallback(() => { setClickStudyContext(props.dataset?.id ?? (props.studyPackage?.record.recordType === 'mock_exam' ? 'mock-exam' : 'study')); return () => setClickStudyContext('study'); }, [props.dataset?.id, props.studyPackage?.record.recordType]));
  const insets = useSafeAreaInsets();
  const { width: viewportWidth } = useAppViewportDimensions();
  const reduceMotion = useReducedMotion();
  const session = useStudySession(props.studyPackage
    ? { studyPackage: props.studyPackage, loginResume: props.loginResume, accountId: auth.account?.accountId }
    : {
      dataset: props.dataset,
      category: props.category,
      topic: props.topic,
      initialCardId: props.initialCardId,
      loginResume: props.loginResume,
      accountId: auth.account?.accountId,
    });
  const tutorialStep = tutorial ? TUTORIAL_STEPS[tutorial.progress.step]?.id : undefined;
  const guiding = Boolean(tutorial && !session.historyRecord && !readOnly);
  const revealForTutorial = session.revealCurrent;
  const setTutorialTool = session.setToolMode;
  const setTutorialTab = session.setActiveTab;
  const wordFavorites = useWordFavorites();
  const sessionWords = useRef(new Set<string>());
  const sessionFavorites = useRef(new Set<string>());
  const initialAnnotations = useRef<QuestionBankAnnotationStore | undefined>(undefined);
  const favoriteSave = useSaveAction();
  const [newRecording, setNewRecording] = useState<{ cardKey: string; token: string }>();
  const [answerCardVisible, setAnswerCardVisible] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [switchingTool, setSwitchingTool] = useState(false);
  const [exporting, setExporting] = useState(false);
  const askTeacher = useRef<(() => void) | null>(null);
  const [connectivity, setConnectivity] = useState<Connectivity>('unknown');
  const [activeHighlightId, setActiveHighlightId] = useState('green');
  const [managingAnnotations, setManagingAnnotations] = useState(false);
  const [annotationPanelTop, setAnnotationPanelTop] = useState<number>();
  const pendingFavoriteTeaching = useRef(false);
  const [lookup, setLookup] = useState<StaticWordLookupEntry>();
  useFocusEffect(useCallback(() => () => setLookup(undefined), []));
  const [finishing, setFinishing] = useState(false);
  const [leavingStudy, setLeavingStudy] = useState(false);
  const [finishError, setFinishError] = useState<string>();
  const [canLeaveWithoutSave, setCanLeaveWithoutSave] = useState(false);
  const [editingWorkbenchTab, setEditingWorkbenchTab] = useState<'mine' | 'notes'>();
  const [swipeBoundaryMessage, setSwipeBoundaryMessage] = useState<string>();
  const [taskInteractionActive, setTaskInteractionActive] = useState(false);
  const [seekInteractionActive, setSeekInteractionActive] = useState(false);
  const [cardTransitionActive, setCardTransitionActive] = useState(false);
  const [questionAudioPauseRequest, setQuestionAudioPauseRequest] = useState(0);
  const [recordingPreviewPauseRequest, setRecordingPreviewPauseRequest] = useState(0);
  const [dismissMediaControlsRequest, setDismissMediaControlsRequest] = useState(0);
  const [readyAudioItemId, setReadyAudioItemId] = useState<string>();
  const [listeningCheckpoint, setListeningCheckpoint] = useState<LearningRecord>();
  const finishInFlight = useRef(false);
  const returningToSource = useRef(false);
  const cardTransitionInFlight = useRef(false);
  const annotationExitGuard = useRef<(() => Promise<boolean>) | undefined>(undefined);
  const exitAnnotationManagement = useCallback(() => annotationExitGuard.current?.() ?? Promise.resolve(true), []);
  const workbenchRef = useRef<StudyWorkbenchHandle>(null);
  const workbenchFeedbackCacheRef = useRef<StudyWorkbenchFeedbackCache | undefined>(undefined);
  const bodyScrollRef = useRef<ScrollView>(null);
  const questionOffsetX = useSharedValue(0);
  const communitySetting = useCommunitySetting();
  const item = session.item;
  const latestAnswer = useLatestAnswerRecording(item, session.recording, !session.examMode && !readOnly && !session.historyRecord && Boolean(session.behavior.recordingMode), session.sessionId);
  const card = item?.card;
  const dataset = item?.dataset;
  const category = item?.category;
  const topic = item?.topic;
  const reviewRelease = contentReleaseOf(topic) ?? contentReleaseOf(dataset);
  const totalItems = session.items.length;
  const entitlement = useSyncExternalStore(subscribeCommerceEntitlementChanges, getCommerceEntitlementSnapshot, getCommerceEntitlementSnapshot);
  const publicCard = item && getEmbeddedQuestionBanks().find((bank) => bank.id === item.dataset.id)?.categories.find((group) => group.id === item.category.id)?.topics.find((group) => group.id === item.topic.id)?.cards.some((entry) => entry.id === item.card.id);
  const membership = entitlement?.snapshot?.membership;
  const historyContentAllowed = !session.historyRecord || Boolean(publicCard || membership?.active);
  const listeningExamRange = useMemo(() => resolveListeningExamRange(props.studyPackage), [props.studyPackage]);
  const examMode = session.examMode;
  const listeningExamActive = examMode;
  const lookupAllowed = !examMode && historyContentAllowed;
  useEffect(() => { if (!lookupAllowed) setLookup(undefined); }, [lookupAllowed]);
  const listeningReviewActive = false;
  const navigationStartIndex = 0;
  const navigationEndIndex = totalItems - 1;
  const navigationItemCount = totalItems;
  const navigationCurrentIndex = session.currentIndex;
  const forceListeningReveal = false;
  const sessionCards = useMemo(() => session.items.map((entry) => entry.card), [session.items]);
  const imageCard = card?.kind === 'image';
  const availableTutorialSteps = session.hydrated && card && dataset && !examMode && !session.historyRecord && !readOnly ? [
    ...(card.audio ? ['study-play'] : []),
    ...(!imageCard ? ['study-reveal'] : []),
    ...(!imageCard && dataset.study.tools.highlights ? ['study-highlight'] : []),
    ...(!imageCard && dataset.study.tools.tags ? ['study-tag'] : []),
    ...(session.behavior.workbenchTabs.includes('notes') ? ['study-note'] : []),
    ...(!imageCard && dataset.study.tools.dictionary && card.audioText ? ['study-lookup', 'study-favorite'] : []),
    ...(session.behavior.workbenchTabs.includes('mine') ? ['study-record', 'study-review'] : []),
    'study-finish',
  ].join(',') : '';
  const offerGuide = guide?.offer;
  useEffect(() => { if (availableTutorialSteps) offerGuide?.('study', availableTutorialSteps.split(',')); }, [availableTutorialSteps, offerGuide]);
  const resolveSharedAsset = props.studyPackage?.readOnlySnapshot?.resolveAsset;
  const scopedAssetResolver = useMemo(() => resolveSharedAsset ? (path: string) => resolveSharedAsset(path, card?.id) : undefined, [resolveSharedAsset, card?.id]);
  const audioAsset = useQuestionBankAsset(historyContentAllowed ? card?.audio : undefined, scopedAssetResolver);
  useQuestionBankAudioPreload(
    readOnly ? [] : sessionCards,
    session.currentIndex,
    !readOnly && Platform.OS === 'web' && readyAudioItemId === item?.id,
  );
  const target = item && card && !imageCard ? {
    bankId: item.dataset.id,
    categoryId: item.category.id,
    topicId: item.topic.id,
    cardId: card.id,
  } : undefined;
  const annotations = useQuestionAnnotations(target, props.studyPackage?.readOnlySnapshot?.annotations);
  useEffect(() => { if (annotations.hydrated && !annotations.loadErrorMessage && !initialAnnotations.current) initialAnnotations.current = JSON.parse(JSON.stringify(annotations.store)); }, [annotations.hydrated, annotations.loadErrorMessage, annotations.store]);
  useGuideTarget('study-reveal', 'sentence-answer', session.revealed ? '原文和翻译已经展开，可以继续。' : undefined, session.revealed);
  const existingHighlight = !!annotations.entry?.highlights.length;
  const existingTag = !!annotations.entry?.tagIds.length;
  const existingNote = !!annotations.entry?.note.trim();
  useGuideTarget('study-highlight', existingHighlight ? 'sentence-text' : 'sentence-highlight-tool', existingHighlight ? '这里已有高亮，可保留并继续，也可以补充标记。' : session.toolMode === 'highlight' ? '选中原文中想记住的词，保存高亮。' : undefined, existingHighlight);
  useGuideTarget('study-tag', 'sentence-tag-tool', existingTag ? '这道题已有标签，可保留并继续。' : undefined, existingTag);
  useGuideTarget('study-note', 'sentence-workbench', existingNote ? '这里已有笔记，可保留并继续，也可以编辑后完成保存。' : '在“我的笔记”中编辑内容，再点完成保存。', existingNote && !editingWorkbenchTab);
  useGuideTarget('study-favorite', 'sentence-favorite', lookup && wordFavorites.isFavorite({word: lookup.word}) ? '这个词已在词本中，可以继续。' : undefined, !!lookup && wordFavorites.isFavorite({word: lookup.word}));
  useEffect(() => {
    if (!guiding || !session.hydrated || !tutorialStep || tutorialStep === 'play' || tutorialStep === 'reveal' || tutorialStep === 'favorite') return;
    revealForTutorial(true);
    setTutorialTool(Platform.OS === 'web' && tutorialStep === 'lookup' ? 'dictionary' : undefined);
    setLookup(undefined);
    setEditingWorkbenchTab(undefined);
    Keyboard.dismiss();
    if (tutorialStep === 'note') setTutorialTab('notes');
    if (tutorialStep === 'record' || tutorialStep === 'review') setTutorialTab('mine');
  }, [guiding, session.hydrated, tutorialStep, revealForTutorial, setTutorialTool, setTutorialTab]);
  useEffect(() => {
    if (tutorial && session.historyRecord && session.hydrated) revealForTutorial(true);
  }, [tutorial, session.historyRecord, session.hydrated, revealForTutorial]);
  const flushAnnotationSaves = annotations.flushPendingSaves;
  const navigateAfterStudy = useCallback(() => {
    if (guideCurrent === 'study') pauseGuide?.();
    if (onReturn) {
      onReturn();
      return;
    }
    if (router.canGoBack()) {
      // This resumes a prevented swipe after saving. It must not be swallowed
      // by the transition/tap gate; leavingStudy dispatches it only once.
      exitRouter.back();
      return;
    }
    if (returnHref) {
      exitRouter.replace(returnHref);
      return;
    }
    if (returnTo === 'annotations') {
      router.replace('/annotations');
      return;
    }
    if (returnTo === 'radio') {
      router.replace('/content/radio');
      return;
    }
    if (dataset) router.replace({ pathname: '/question-bank/[bankId]', params: { bankId: dataset.id } });
    else router.replace('/(tabs)');
  }, [dataset, exitRouter, onReturn, returnHref, returnTo, router, guideCurrent, pauseGuide]);

  usePreventRemove((!exporting || Platform.OS === 'web') && !readOnly && !recoveringLogin && !leavingStudy && (!session.report || Boolean(onReturn && session.historyRecord)), () => {
    if (exporting) setExporting(false);
    else if (settingsVisible) setSettingsVisible(false);
    else if (answerCardVisible) setAnswerCardVisible(false);
    else if (lookup) setLookup(undefined);
    else void leaveStudy();
  });

  const exitDispatched = useRef(false);
  useEffect(() => {
    if (!leavingStudy || exitDispatched.current) return;
    exitDispatched.current = true;
    navigateAfterStudy();
  }, [leavingStudy, navigateAfterStudy]);

  useEffect(() => {
    let active = true;
    void getConnectivity().then((state) => { if (active) setConnectivity(state); });
    const unsubscribe = subscribeConnectivity(setConnectivity);
    return () => { active = false; unsubscribe(); };
  }, []);

  useEffect(() => {
    bodyScrollRef.current?.scrollTo({ animated: false, y: 0 });
    setEditingWorkbenchTab(undefined);
    setTaskInteractionActive(false);
    setSeekInteractionActive(false);
    setDismissMediaControlsRequest((request) => request + 1);
    setSwipeBoundaryMessage(undefined);
    Keyboard.dismiss();
  }, [item?.id]);

  useEffect(() => {
    setListeningCheckpoint(undefined);
  }, [props.studyPackage?.id]);

  useEffect(() => {
    if (!swipeBoundaryMessage) return;
    const timeout = setTimeout(() => setSwipeBoundaryMessage(undefined), 1400);
    return () => clearTimeout(timeout);
  }, [swipeBoundaryMessage]);

  const finishWorkbenchEditing = useCallback(() => {
    setEditingWorkbenchTab(undefined);
    Keyboard.dismiss();
  }, []);

  async function submitListening() {
    if (finishInFlight.current || taskInteractionActive || cardTransitionInFlight.current) return;
    finishInFlight.current = true; setFinishing(true); setFinishError(undefined);
    setCanLeaveWithoutSave(false);
    setQuestionAudioPauseRequest((request) => request + 1);
    try {
      const result = await session.saveListeningResult();
      if (!result) throw new Error('listening_not_ready');
      if (listeningExamRange?.endIndex === totalItems - 1) await session.finish('complete');
      else setListeningCheckpoint(result);
    } catch { setFinishError('成绩暂未保存，请重试。'); setCanLeaveWithoutSave(true); }
    finally { finishInFlight.current = false; setFinishing(false); }
  }

  const handleBodyScrollBegin = useCallback(() => {
    finishWorkbenchEditing();
    setDismissMediaControlsRequest((request) => request + 1);
  }, [finishWorkbenchEditing]);

  const handleQuestionPlaybackStart = useCallback(() => {
    if (guiding) tutorial?.event('play');
    setRecordingPreviewPauseRequest((request) => request + 1);
  }, [guiding, tutorial]);

  const handleQuestionPlayed = useCallback(() => {
    if (!item || readOnly || examMode || session.historyRecord || session.report || !session.hydrated
      || props.studyPackage?.progressMode === 'session-only' || session.cardState?.completed) return;
    session.markCompleted(item.id);
  }, [item, props.studyPackage?.progressMode, session, readOnly, examMode]);

  const handleRecordingPreviewStart = useCallback(() => {
    setQuestionAudioPauseRequest((request) => request + 1);
  }, []);

  const handleRecordingIntent = useCallback(() => {
    trackProductClick('record');
    setQuestionAudioPauseRequest((request) => request + 1);
    setRecordingPreviewPauseRequest((request) => request + 1);
    setDismissMediaControlsRequest((request) => request + 1);
  }, []);

  const workbenchTabs = session.behavior.workbenchTabs;
  const activeWorkbenchTab = session.activeTab;
  const setActiveWorkbenchTab = session.setActiveTab;

  const finishCardTransition = useCallback(() => {
    cardTransitionInFlight.current = false;
    setCardTransitionActive(false);
  }, []);

  const resetQuestionOffset = useCallback(() => {
    questionOffsetX.value = withSpring(0, {
      damping: 22,
      stiffness: 240,
      reduceMotion: ReduceMotion.System,
    });
  }, [questionOffsetX]);

  const enterCard = useCallback((index: number, direction: -1 | 1) => {
    questionOffsetX.value = direction * viewportWidth;
    session.goTo(index);
    questionOffsetX.value = withTiming(0, {
      duration: motion.standard,
      reduceMotion: ReduceMotion.System,
    }, () => {
      runOnJS(finishCardTransition)();
    });
  }, [finishCardTransition, questionOffsetX, session, viewportWidth]);

  const animateCardChange = useCallback((index: number, direction: -1 | 1) => {
    questionOffsetX.value = withTiming(-direction * viewportWidth, {
      duration: motion.quick,
      reduceMotion: ReduceMotion.System,
    }, (finished) => {
      if (finished) runOnJS(enterCard)(index, direction);
      else runOnJS(finishCardTransition)();
    });
  }, [enterCard, finishCardTransition, questionOffsetX, viewportWidth]);

  const goToCard = useCallback(async (index: number, requestedDirection?: -1 | 1) => {
    if (index === session.currentIndex) return true;
    if (examMode && index !== session.currentIndex + 1) return false;
    if (index < 0 || index >= totalItems) return false;
    if (!await exitAnnotationManagement()) return false;
    if (taskInteractionActive || finishInFlight.current || cardTransitionInFlight.current) return false;
    cardTransitionInFlight.current = true;
    setCardTransitionActive(true);
    finishWorkbenchEditing();
    try {
      await finishVoiceAnswer();
      if (!await flushAnnotationSaves()) {
        setFinishError('笔记或标注保存失败，请重试。');
        setCanLeaveWithoutSave(true);
        resetQuestionOffset();
        finishCardTransition();
        return false;
      }
      const saved = await (workbenchRef.current?.flushAutoSave() ?? Promise.resolve(true));
      if (!saved) {
        setFinishError('回答自动保存失败，请重试后继续。');
        resetQuestionOffset();
        finishCardTransition();
        return false;
      }
      setFinishError(undefined);
      const direction = requestedDirection ?? (index > session.currentIndex ? 1 : -1);
      if (reduceMotion) {
        questionOffsetX.value = 0;
        session.goTo(index);
        finishCardTransition();
      } else {
        animateCardChange(index, direction);
      }
      return true;
    } catch {
      setFinishError('回答自动保存失败，请重试后继续。');
      resetQuestionOffset();
      finishCardTransition();
      return false;
    }
  }, [animateCardChange, examMode, exitAnnotationManagement, flushAnnotationSaves, finishCardTransition, finishWorkbenchEditing, questionOffsetX, reduceMotion, resetQuestionOffset, session, taskInteractionActive, totalItems]);

  const collapseWorkbench = useCallback(async () => {
    if (!await exitAnnotationManagement()) return false;
    if (finishInFlight.current || cardTransitionInFlight.current) return false;
    cardTransitionInFlight.current = true;
    setCardTransitionActive(true);
    finishWorkbenchEditing();
    try {
      if (!await flushAnnotationSaves()) {
        setFinishError('笔记或标注保存失败，请重试。');
        setCanLeaveWithoutSave(true);
        return;
      }
      const saved = await (workbenchRef.current?.flushAutoSave() ?? Promise.resolve(true));
      if (!saved) {
        setFinishError('回答自动保存失败，请重试后收起。');
        return false;
      }
      setFinishError(undefined);
      session.collapseAnswers();
      return true;
    } finally {
      finishCardTransition();
    }
  }, [exitAnnotationManagement, finishCardTransition, finishWorkbenchEditing, flushAnnotationSaves, session]);

  const toggleAnswers = useCallback(() => {
    if (session.revealed) {
      void collapseWorkbench();
      return;
    }
    finishWorkbenchEditing();
    session.toggleAnswers();
    if (guiding) tutorial?.event('reveal');
  }, [collapseWorkbench, finishWorkbenchEditing, session, guiding, tutorial]);

  const handleQuestionSwipe = useCallback((translationX: number, velocityX: number) => {
    const result = boundedHorizontalSwipe(navigationCurrentIndex, navigationItemCount, translationX, velocityX);
    if (result.direction === 0) {
      resetQuestionOffset();
      return;
    }
    if (result.boundary) {
      finishWorkbenchEditing();
      setSwipeBoundaryMessage(result.direction < 0 ? '已经是第一题' : '已经是最后一题，请点击完成');
      resetQuestionOffset();
      return;
    }
    void goToCard(navigationStartIndex + result.index, result.direction).then((changed) => {
      if (!changed) resetQuestionOffset();
    });
  }, [finishWorkbenchEditing, goToCard, navigationCurrentIndex, navigationItemCount, navigationStartIndex, resetQuestionOffset]);

  const questionBodyAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: questionOffsetX.value }],
  }));

  const questionSwipeEnabled = !examMode && !managingAnnotations && !editingWorkbenchTab
    && !taskInteractionActive
    && !seekInteractionActive
    && !cardTransitionActive
    && !settingsVisible && !switchingTool && !exporting
    && !answerCardVisible
    && !lookup
    && !finishing
    && session.toolMode !== 'highlight';
  const { questionSwipeGesture, recordingInteractionGesture, workbenchSwipeGesture } = useMemo(() => {
    const questionGesture = Gesture.Pan()
      .enabled(questionSwipeEnabled)
      // Reserve the left edge for the native interactive back gesture.
      .hitSlop({ left: -24 })
      .maxPointers(1)
      .activeOffsetX([-24, 24])
      .failOffsetY([-14, 14])
      .onUpdate(({ translationX }) => {
        const atFirstBoundary = session.currentIndex === navigationStartIndex && translationX > 0;
        const atLastBoundary = session.currentIndex === navigationEndIndex && translationX < 0;
        questionOffsetX.value = atFirstBoundary || atLastBoundary ? translationX * 0.28 : translationX;
      })
      .onEnd(({ translationX, velocityX }) => {
        runOnJS(handleQuestionSwipe)(translationX, velocityX);
      })
      .onFinalize((_event, success) => {
        if (!success) {
          questionOffsetX.value = withSpring(0, {
            damping: 22,
            stiffness: 240,
            reduceMotion: ReduceMotion.System,
          });
        }
      })
      .withTestId('study-question-swipe');
    const consoleGesture = Gesture.Pan()
      .enabled(workbenchTabs.length > 1 && questionSwipeEnabled)
      .maxPointers(1)
      .activeOffsetX([-18, 18])
      .failOffsetY([-14, 14])
      .onEnd(({ translationX, velocityX }) => {
        const activeIndex = Math.max(0, workbenchTabs.indexOf(activeWorkbenchTab));
        // The inner pager wraps like its arrow buttons. Only the outer question list has endpoints.
        const direction = horizontalSwipeDirection(translationX, velocityX, 48, 600);
        if (direction) setActiveWorkbenchTab(workbenchTabs[(activeIndex + workbenchTabs.length + direction) % workbenchTabs.length]);
      })
      .runOnJS(true)
      .withTestId('study-workbench-swipe');
    consoleGesture.blocksExternalGesture(questionGesture);
    const recordingGesture = Gesture.Native().blocksExternalGesture(questionGesture);
    return {
      questionSwipeGesture: questionGesture,
      recordingInteractionGesture: recordingGesture,
      workbenchSwipeGesture: consoleGesture,
    };
  }, [activeWorkbenchTab, handleQuestionSwipe, navigationEndIndex, navigationStartIndex, questionOffsetX, questionSwipeEnabled, session.currentIndex, setActiveWorkbenchTab, workbenchTabs]);

  const selectedTagColors = useMemo(() => (annotations.entry?.tagIds ?? []).flatMap((id) => {
    const definition = annotations.tagDefinitions.find((item) => item.id === id);
    return definition ? [annotationToneColors[definition.color]] : [];
  }), [annotations.entry?.tagIds, annotations.tagDefinitions]);
  const answerCardResults = useMemo(() => examMode ? undefined : listeningAnswerResults(
    session.items, item => session.states[item.id],
  ), [examMode, session.items, session.states]);
  const cardMarkers = useMemo(() => answerCardMarkers(session.items, annotations.store), [session.items, annotations.store]);
  const answerCardTagColors = cardMarkers.map(value => value.tags);
  const answerCardHighlightColors = cardMarkers.map(value => value.highlights);
  const lookupInteraction = lookupAllowed && dataset?.study.tools.dictionary
    ? resolveWordLookupInteraction(Platform.OS, session.toolMode)
    : 'disabled';
  const dictionaryMode = lookupInteraction === 'tap';
  const annotationMode = session.toolMode === 'highlight' || session.toolMode === 'tags'
    ? session.toolMode
    : undefined;
  const annotationPanelWidth = Math.min(viewportWidth - 36, 704);
  const annotationPanelLeft = Math.max(18, (viewportWidth - annotationPanelWidth) / 2);

  function lookupWord(word: string) {
    trackProductClick('dictionary');
    if (!lookupAllowed) return;
    const entry = findStaticWordLookup(word);
    if (entry) { sessionWords.current.add(entry.word); setLookup(entry); if (guiding) tutorial?.event('lookup'); }
  }

  async function changeToolMode(mode: 'dictionary' | 'highlight' | 'tags' | undefined) {
    if (!await exitAnnotationManagement()) return;
    finishWorkbenchEditing();
    session.setToolMode(mode);
  }

  function toggleHighlight(value: { blockId: AnnotationTextBlockId; wordIndex: number; quote: string; sentence: string; sourceText: string }) {
    if (!item || managingAnnotations || !annotations.highlightDefinitions.some((entry) => entry.id === activeHighlightId)) return;
    session.markCompleted(item.id);
    void annotations.toggleHighlight({ ...value, colorId: activeHighlightId }).then(saved => { if (saved && guiding) tutorial?.event('highlight'); });
  }

  function applyHighlightRange(value: { action: 'apply' | 'remove'; blockId: AnnotationTextBlockId; endWordIndex: number; sourceText: string; startWordIndex: number }) {
    if (!item || managingAnnotations || !annotations.highlightDefinitions.some((entry) => entry.id === activeHighlightId)) return;
    session.markCompleted(item.id);
    void annotations.applyHighlightRange({ ...value, colorId: activeHighlightId }).then(saved => { if (saved && guiding && value.action === 'apply') tutorial?.event('highlight'); });
  }

  async function sessionAnnotationMetrics() {
    const current = await readAnnotationStore();
    const targetKeys = new Set(Array.from(session.visitedIndexes).flatMap((index) => {
      const visited = session.items[index];
      return visited ? [questionBankCardTargetKey({
        bankId: visited.dataset.id,
        categoryId: visited.category.id,
        topicId: visited.topic.id,
        cardId: visited.card.id,
      })] : [];
    }));
    const entries = Object.values(current.entries).filter((entry) => targetKeys.has(questionBankCardTargetKey(entry)));
    return {
      sessionRecap: {
        annotatedCardIds: guiding ? entries.filter(entry => entry.note.trim() || entry.tagIds.length || entry.highlights.length).map(entry => entry.cardId) : initialAnnotations.current ? annotatedThisSession(initialAnnotations.current, current, session.items.filter((_entry, index) => session.visitedIndexes.has(index))) : [],
        words: [...sessionWords.current].map(word => ({ word, favorited: (guiding || sessionFavorites.current.has(word)) && wordFavorites.isFavorite({word}) })),
      },
      annotationCount: entries.reduce((count, entry) => count + entry.tagIds.length + entry.highlights.length, 0),
      noteCount: entries.filter((entry) => entry.note.trim()).length,
    };
  }

  const recoverSessionRef = useRef<() => Promise<string | undefined>>(async () => undefined);
  recoverSessionRef.current = async () => {
    if (!item || !session.hydrated || session.loadError || session.report) return undefined;
    if (taskInteractionActive || finishInFlight.current) {
      setFinishError('登录已失效，请先结束当前录音或保存操作，再重试登录。');
      throw new Error('study_recovery_busy');
    }
    try {
      await finishVoiceAnswer();
      finishWorkbenchEditing();
      if (!await flushAnnotationSaves() || !await (workbenchRef.current?.flushAutoSave() ?? Promise.resolve(true))) {
        throw new Error('study_recovery_save_failed');
      }
      const token = await session.prepareLogin(sourceRoute ?? (returnTo === 'annotations' ? '/annotations' : undefined));
      setRecoveringLogin(true);
      const query = new URLSearchParams({ cardId: item.card.id, loginResume: token });
      if (returnTo) query.set('returnTo', returnTo);
      setQuestionAudioPauseRequest(request => request + 1);
      setRecordingPreviewPauseRequest(request => request + 1);
      return `/question-bank/${item.dataset.id}/study/${item.category.id}/${item.topic.id}?${query}`;
    } catch (error) {
      setFinishError('登录已失效，但本次学习尚未保存成功。内容仍在当前页面，请重试保存后再登录。');
      throw error;
    }
  };
  useFocusEffect(useCallback(() => { if (!readOnly) return registerSessionRecovery(() => recoverSessionRef.current()); }, [readOnly]));

  function recoverResource(action: RequestErrorAction) {
    if (action === 'none' || action === 'retry') return;
    void (async () => {
      const destination = sourceRoute ?? (item ? `/question-bank/${item.dataset.id}/study/${item.category.id}/${item.topic.id}` : '/(tabs)');
      if (action === 'login') {
        const hasLiveStudy = !readOnly && session.hydrated && !session.loadError && !session.report;
        const resume = hasLiveStudy ? await recoverSessionRef.current() : destination;
        if (!resume) return;
        router.push({ pathname: '/auth/[slug]', params: { slug: 'login', next: resume ?? destination, intent: 'feature' } });
        return;
      }
      if (!readOnly && session.hydrated && !session.loadError && !session.report) {
        if (taskInteractionActive || finishInFlight.current) throw new Error('study_recovery_busy');
        await finishVoiceAnswer();
        finishWorkbenchEditing();
        if (!await flushAnnotationSaves() || !await (workbenchRef.current?.flushAutoSave() ?? Promise.resolve(true))) throw new Error('study_recovery_save_failed');
        await session.saveCheckpoint();
      }
      if (action === 'membership') router.push({ pathname: '/account/[slug]', params: { slug: 'membership', next: destination } });
      else if (action === 'download' && !readOnly) router.push({ pathname: '/account/[slug]', params: { slug: 'downloads', bank: item?.dataset.id } });
    })().catch(() => setFinishError('本次学习尚未保存成功，内容仍在当前页面，请保存后重试。'));
  }

  async function leaveStudy() {
    if (readOnly) { navigateAfterStudy(); return; }
    try { await finishVoiceAnswer(); } catch { setFinishError('语音回答尚未保存，请重试后返回。'); return; }
    if (!await exitAnnotationManagement()) return;
    if (!session.hydrated || session.loadError || !session.items.length) { setLeavingStudy(true); return; }
    if (examMode) {
      if (taskInteractionActive || finishInFlight.current || cardTransitionInFlight.current) return;
      Alert.alert('退出本次模拟练习？', '提前退出会结束本次练习，已完成的作答会保存到学习记录。', [
        { text: '继续作答', style: 'cancel' },
        { text: '确认退出', style: 'destructive', onPress: () => { void finish('abort'); } },
      ]);
      return;
    }
    if (taskInteractionActive) {
      setFinishError('录音正在保存，请稍候再返回。');
      return;
    }
    if (finishInFlight.current || cardTransitionInFlight.current) return;
    finishInFlight.current = true;
    // Saving a return must not mount the report and install its local back
    // handler while the original pop is being resumed.
    returningToSource.current = true;
    let returned = false;
    setFinishing(true);
    setFinishError(undefined);
    setCanLeaveWithoutSave(false);
    finishWorkbenchEditing();
    try {
      if (!await flushAnnotationSaves()) {
        setFinishError('笔记或标注保存失败，请重试。');
        setCanLeaveWithoutSave(true);
        return;
      }
      const saved = await (workbenchRef.current?.flushAutoSave() ?? Promise.resolve(true));
      if (!saved) {
        setFinishError('回答自动保存失败，请重试后返回。');
        setCanLeaveWithoutSave(true);
        return;
      }
      setQuestionAudioPauseRequest((request) => request + 1);
      setRecordingPreviewPauseRequest((request) => request + 1);
      setDismissMediaControlsRequest((request) => request + 1);
      await session.finish('abort', await sessionAnnotationMetrics());
      returned = true;
      setLeavingStudy(true);
    } catch {
      setFinishError('学习记录保存失败，内容仍保留在当前页面，请重试。');
      setCanLeaveWithoutSave(true);
    } finally {
      if (!returned) returningToSource.current = false;
      finishInFlight.current = false;
      setFinishing(false);
    }
  }


  function confirmExitWithoutSave() {
    if (!canLeaveWithoutSave || finishInFlight.current || taskInteractionActive) return;
    Alert.alert('仍然返回？', '尚未保存的本次作答可能丢失，已保存的学习记录不受影响。', [
      { text: '继续保存', style: 'cancel' },
      { text: '仍然返回', style: 'destructive', onPress: () => { setLeavingStudy(true); } },
    ]);
  }

  async function showMore() {
    if (examMode || readOnly || !historyContentAllowed || taskInteractionActive || finishInFlight.current || cardTransitionInFlight.current) return;
    if (!await exitAnnotationManagement()) return;
    finishWorkbenchEditing();
    if (annotationMode) session.setToolMode(undefined);
    setDismissMediaControlsRequest(request => request + 1);
    setSettingsVisible(true);
  }

  async function openStudyAction(action: StudyMoreAction) {
    if (!item || readOnly || !historyContentAllowed || examMode || finishInFlight.current || cardTransitionInFlight.current) return;
    if (taskInteractionActive || voiceSnapshot().recording) {
      setFinishError('正在录音，请先完成录音并保存。');
      return;
    }
    finishInFlight.current = true;
    setSwitchingTool(true);
    setFinishError(undefined);
    setCanLeaveWithoutSave(false);
    setQuestionAudioPauseRequest(request => request + 1);
    setRecordingPreviewPauseRequest(request => request + 1);
    setDismissMediaControlsRequest(request => request + 1);
    try {
      await finishVoiceAnswer();
      if (!await flushAnnotationSaves()) {
        setFinishError('笔记或标注保存失败，请重试。');
        return;
      }
      if (!await (workbenchRef.current?.flushAutoSave() ?? Promise.resolve(true))) {
        setFinishError('回答自动保存失败，请重试后继续。');
        return;
      }
      // Persist queued progress without closing the session or creating a report.
      await session.flushProgress();
      if (action === 'ask') {
        askTeacher.current?.();
        return;
      }
      if (action !== 'correct') {
        openBankTool(item.dataset.id, action, router.push, () => setExporting(true));
        return;
      }
      const sourceRelease = contentReleaseOf(item.topic) ?? contentReleaseOf(item.dataset);
      router.push({
        pathname: '/info/[slug]',
        params: {
          slug: 'feedback',
          source: 'study',
          sourceRoute: sourceRoute ?? `/question-bank/${item.dataset.id}/study/${item.category.id}/${item.topic.id}`,
          bankId: item.dataset.id,
          categoryId: item.category.id,
          topicId: item.topic.id,
          cardId: item.card.id,
          ...(sourceRelease ? { bankVersion: String(sourceRelease.version), bankChecksum: sourceRelease.checksum } : {}),
        },
      });
    } catch {
      setFinishError('切换未完成，当前题目和作答仍保留，请重试。');
    } finally {
      finishInFlight.current = false;
      setSwitchingTool(false);
    }
  }

  function submitExam(early: boolean) {
    const quote = props.studyPackage?.mockReportQuote;
    if (!examMode || !quote || quote.sessionId !== session.sessionId) {
      void finish(early ? 'abort' : 'complete');
      return;
    }
    const preview = prepareMockReport(quote, verifyMockAnswers(quote.questions, session.recordings));
    if (!early) { void finish('complete', preview); return; }
    const scope = preview.modules.map((row) => MOCK_EXAM_MODULE_LABELS[row.moduleId] + ' ' + row.count + ' 题').join('、');
    Alert.alert('确认提前交卷？', [
      scope || '没有可评分的录音',
      '可评 ' + preview.ready.length + ' 题，跳过 ' + preview.skipped.length + ' 题。',
      '预计最多消耗 ' + preview.points + ' 点。',
    ].join('\n'), [
      { text: '继续考试', style: 'cancel' },
      { text: '确认交卷', onPress: () => void finish('abort', preview) },
    ]);
  }

  async function finish(reason: 'abort' | 'complete', mockReport?: ReportPreview) {
    if (readOnly) { navigateAfterStudy(); return; }
    try { await finishVoiceAnswer(); } catch { setFinishError('语音回答尚未保存，请重试后结束。'); return; }
    if (!await exitAnnotationManagement()) return;
    if (taskInteractionActive) {
      setFinishError('录音正在保存，请稍候再结束。');
      return;
    }
    if (finishInFlight.current || cardTransitionInFlight.current) return;
    finishInFlight.current = true;
    setFinishing(true);
    setFinishError(undefined);
    setCanLeaveWithoutSave(false);
    finishWorkbenchEditing();
    try {
      if (!await flushAnnotationSaves()) {
        setFinishError('笔记或标注保存失败，请重试。');
        setCanLeaveWithoutSave(true);
        return;
      }
      const saved = await (workbenchRef.current?.flushAutoSave() ?? Promise.resolve(true));
      if (!saved) {
        setFinishError('回答自动保存失败，请重试后继续。');
        setCanLeaveWithoutSave(true);
        return;
      }
      setQuestionAudioPauseRequest((request) => request + 1);
      setRecordingPreviewPauseRequest((request) => request + 1);
      setDismissMediaControlsRequest((request) => request + 1);
      const metrics = await sessionAnnotationMetrics();
      const savedRecord = await session.finish(reason, mockReport ? { ...metrics, mockReport } : metrics);
      if (savedRecord && guiding) tutorial?.finish(savedRecord.id);
      if (!savedRecord || session.historyRecord) setLeavingStudy(true);
    } catch {
      setFinishError('学习报告保存失败，请重试。');
      setCanLeaveWithoutSave(true);
    } finally {
      finishInFlight.current = false;
      setFinishing(false);
    }
  }

  useFocusEffect(useCallback(() => {
    if (readOnly) return;
    setVoiceFocused(true);
    return () => { setVoiceFocused(false); void deactivateVoiceStudySession(session.sessionId).catch(() => setFinishError('语音回答尚未保存，请返回练习页面重试保存。')); };
  }, [session.sessionId, readOnly]));
  useEffect(() => {
    if (readOnly || !voiceFocused || finishing || leavingStudy || recoveringLogin || (session.report && !session.historyRecord)) {
      void deactivateVoiceStudySession(session.sessionId).catch(() => setFinishError('语音回答尚未保存，请重试保存。'));
    }
  }, [readOnly, voiceFocused, finishing, leavingStudy, recoveringLogin, session.report, session.historyRecord, session.sessionId]);

  useEffect(() => {
    if (readOnly || !voiceFocused || finishing || leavingStudy || recoveringLogin || (session.report && !session.historyRecord)) return;
    if (!item || !card || examMode || !historyContentAllowed || dataset?.id !== 'opi') return;
    return bindVoiceStudyBridge({
      key: item.id, sessionId: session.sessionId, audioUri: audioAsset.uri,
      context: JSON.stringify({ current: session.currentIndex + 1, total: session.items.length, title: topic?.name, question: card.audioText, reference: card.referenceText }),
      async saveAnswer(asset, transcript) {
        await queueStudentRecording(asset, item);
        if (!await session.recordAnswer(asset)) throw new Error('voice_answer_save_failed');
        setNewRecording({ cardKey: item.id, token: asset.id });
        session.updateAnswer(transcript); await session.saveCheckpoint();
      },
      async execute(action) {
        if (action.action === 'next') {
          const index = session.currentIndex + 1;
          if (!await goToCard(index)) return '当前不能切题，请检查页面提示。';
          const target = session.items[index];
          for (let attempt = 0; attempt < 40 && getVoiceStudyBridge()?.key !== target?.id; attempt++) await new Promise(resolve => setTimeout(resolve, 25));
          return target && getVoiceStudyBridge()?.key === target.id ? `已切换到第${index + 1}题。` : '切题尚未完成，请以当前页面为准重试。';
        }
        if (action.action === 'review') {
          session.revealCurrent();
          // The answer workbench mounts when revealed; keep the action on this
          // question while React commits that existing UI transition.
          for (let attempt = 0; attempt < 40 && !workbenchRef.current && getVoiceStudyBridge()?.key === item.id; attempt++) await new Promise(resolve => setTimeout(resolve, 25));
          if (getVoiceStudyBridge()?.key !== item.id) return '题目已切换，本次评分已取消；不要编造评分。';
          return await workbenchRef.current?.reviewFromVoice() ?? '当前题目的作答区域尚未就绪，请重试评分；不要编造评分。';
        }
        return '当前页面不支持该操作。';
      },
    });
  }, [readOnly, voiceFocused, finishing, leavingStudy, recoveringLogin, item, card, examMode, historyContentAllowed, dataset, session, topic, audioAsset.uri, annotations, goToCard]);

  if (session.report && !session.historyRecord && !returningToSource.current) {
    // A restored package can replace its route in onReturn. Release the report's
    // local back handler before the one-shot navigation effect runs.
    return <StudyReport
      answerScope={!session.examMode ? { items: session.items, current: session.currentIndex } : undefined}
      localReturn={Boolean(onReturn && !leavingStudy)} interaction={dataset?.study.interaction ?? 'speaking'}
      noteCount={session.report.noteCount ?? 0} onReturn={() => setLeavingStudy(true)}
      record={session.report} returnLabel={returnLabel} />;
  }
  if (listeningCheckpoint) return <StudyReport key="listening-checkpoint" record={listeningCheckpoint} noteCount={0} interaction="choices" onReturn={navigateAfterStudy} busy={finishing} error={finishError} onExitWithoutSave={canLeaveWithoutSave ? confirmExitWithoutSave : undefined} onEnd={() => { void leaveStudy(); }} onContinue={() => { if (!finishing && listeningExamRange) { session.goTo(listeningExamRange.endIndex + 1); setListeningCheckpoint(undefined); } }} />;
  if (!session.hydrated) return <Screen><GlobalLoadingScreen /></Screen>;
  if (session.loadError || !item || !card || !dataset || !category || !topic) {
    const failure = contentFailure(session.loadError);
    return (
      <SafeAreaView style={styles.state}>
        <CenteredState
          onReturn={() => { void leaveStudy(); }}
          actionLabel={failure ? requestErrorActionLabel(failure.action) : '重试'}
          onAction={failure?.action === 'none' ? undefined : failure && failure.action !== 'retry' ? () => recoverResource(failure.action) : session.retryHydration}
          kind={failure?.kind ?? 'failure'}
        />
      </SafeAreaView>
    );
  }

  const entry = annotations.entry ? { ...annotations.entry, highlights: annotations.entry.highlights.filter((highlight) => highlight.contentFingerprint === contentFingerprint(annotationBlockText(card, highlight.blockId))) } : undefined;
  const practiceScopeLabel = props.studyPackage?.id.startsWith('scenario-')
    ? props.studyPackage.record.categoryTitle : categoryName(category);
  const audioTitle = props.studyPackage?.record.source === 'hotspot' ? card.taskTitle
    : [dataset.title, practiceScopeLabel, !examMode && `第 ${navigationCurrentIndex + 1} 题`].filter(Boolean).join(' · ');
  const transcript = card.kind === 'image' ? null : (
    <TutorialTarget ids={['text', 'highlight']}><View style={styles.cardContent}>{session.toolMode === 'highlight' ? <GuideAnchor id="sentence-highlight-tool" /> : null}
      <View style={styles.sectionTitle}><Languages color={colors.primary} size={16} /><AppText style={studyMaterial.headingText} variant="button">{session.behavior.transcriptLabel}</AppText></View>
      <InteractiveStudyText key={`${card.id}:question`} activeHighlightId={activeHighlightId} blockId="question" definitions={annotations.highlightDefinitions} dictionaryMode={dictionaryMode} highlightMode={!managingAnnotations && annotations.highlightDefinitions.some((definition) => definition.id === activeHighlightId) && session.toolMode === 'highlight'} highlights={entry?.highlights ?? []} isLookupAvailable={hasStaticWordLookup} lookupEnabled={lookupAllowed && dataset.study.tools.dictionary} lookupInteraction={lookupInteraction} onHighlight={toggleHighlight} onHighlightRange={applyHighlightRange} onLookup={lookupWord} text={card.audioText} />
      {session.showTranslation && card.audioTextZh ? <AppText style={styles.translation}>{card.audioTextZh}</AppText> : null}
    </View></TutorialTarget>
  );
  const referenceContent = card.kind === 'image' || dataset.id === 'listening' || !card.referenceText ? null : (
    <View style={styles.referenceContent}>
      <InteractiveStudyText key={`${card.id}:reference`} activeHighlightId={activeHighlightId} blockId="reference" definitions={annotations.highlightDefinitions} dictionaryMode={dictionaryMode} highlightMode={!managingAnnotations && annotations.highlightDefinitions.some((definition) => definition.id === activeHighlightId) && session.toolMode === 'highlight'} highlights={entry?.highlights ?? []} isLookupAvailable={hasStaticWordLookup} lookupEnabled={lookupAllowed && dataset.study.tools.dictionary} lookupInteraction={lookupInteraction} onHighlight={toggleHighlight} onHighlightRange={applyHighlightRange} onLookup={lookupWord} text={card.referenceText} />
      {session.showTranslation && card.referenceTextZh ? <AppText style={styles.translation}>{card.referenceTextZh}</AppText> : null}
    </View>
  );
  const integratedRecordingLayout = session.behavior.taskKind === 'recording';
  const taskContent = (
    <><StudyTaskRenderer
      memorize={session.autoReveal}
      showTranslation={session.showTranslation}
      readOnly={readOnly}
      highlightMode={!examMode && session.toolMode === 'highlight'}
      renderChoiceText={!examMode && (session.toolMode === 'highlight' || entry?.highlights.some(value => value.blockId.startsWith('choice-'))) ? (text, index) => (<InteractiveStudyText key={`${card.id}:choice-${index}`} activeHighlightId={activeHighlightId} blockId={`choice-${index}`} definitions={annotations.highlightDefinitions} dictionaryMode={dictionaryMode} highlightMode={!managingAnnotations && annotations.highlightDefinitions.some((definition) => definition.id === activeHighlightId) && session.toolMode === 'highlight'} highlights={entry?.highlights ?? []} isLookupAvailable={hasStaticWordLookup} lookupEnabled={lookupAllowed && dataset.study.tools.dictionary} lookupInteraction={lookupInteraction} onHighlight={toggleHighlight} onHighlightRange={applyHighlightRange} onLookup={lookupWord} onWordPress={() => { if (!session.examMode && !listeningReviewActive && session.toolMode !== 'highlight' && !dictionaryMode) session.chooseOption(index); }} text={text} />) : undefined}
      examMode={examMode}
      behavior={session.behavior}
      blockedExternalGesture={questionSwipeGesture}
      card={card}
      interactionGesture={recordingInteractionGesture}
      isLookupAvailable={hasStaticWordLookup}
      key={item.id}
      lookupInteraction={lookupInteraction}
      onChoose={(choiceIndex) => session.chooseOption(choiceIndex, !listeningExamActive)}
      onLookupWord={lookupAllowed ? lookupWord : undefined}
      onClearRecording={session.clearRecording}
      onInteractionChange={setTaskInteractionActive}
      onPreviewPlaybackStart={handleRecordingPreviewStart}
      onRecorded={async (recording) => {
        // Archive an independent durable copy before replacing the previous answer.
        // The recording engine rolls back this new asset if the local commit fails.
        if (!readOnly && !examMode) await queueStudentRecording(recording, item);
        const retained = await session.recordAnswer(recording);
        if (guiding) tutorial?.event('record');
        setNewRecording({ cardKey: item.id, token: recording.id });
        return retained;
      }}
      onRecordingIntent={handleRecordingIntent}
      previewPauseRequest={recordingPreviewPauseRequest}
      recording={latestAnswer.recording}
      choiceReadOnly={readOnly || listeningReviewActive}
      revealed={session.revealed || forceListeningReveal}
      selectedChoiceIndex={session.cardState?.selectedChoiceIndex}
      sessionId={session.sessionId}
      variant={integratedRecordingLayout ? 'integrated' : 'default'}
    />{latestAnswer.error ? <Button size="sm" variant="outline" onPress={latestAnswer.retry}>云端录音未加载，点击重试</Button> : null}</>
  );
  const atNavigationEnd = session.currentIndex === navigationEndIndex;
  const atListeningSubmission = examMode && session.currentIndex === listeningExamRange?.endIndex;
  const footerPrimaryLabel = atListeningSubmission ? '提交听力' : !atNavigationEnd ? '下一题' : examMode ? '确认交卷' : '完成';
  function handleFooterPrimary() {
    if (atListeningSubmission) { void submitListening(); return; }
    if (!atNavigationEnd) { void goToCard(session.currentIndex + 1, 1); return; }
    if (examMode) submitExam(false);
    else void finish('complete');
  }

  const toolLayout = studyToolLayout(viewportWidth);
  const menuAvailable = !readOnly && !examMode && historyContentAllowed;
  const canAsk = menuAvailable && !session.historyRecord;
  const counter = (
    <Pressable accessibilityLabel="打开答题卡" accessibilityRole="button"
      accessibilityState={{ expanded: answerCardVisible }}
      accessibilityValue={{ text: `第 ${navigationCurrentIndex + 1} 题，共 ${navigationItemCount} 题` }}
      hitSlop={5} disabled={taskInteractionActive || finishing || cardTransitionActive}
      onPress={async () => {
        if (!await exitAnnotationManagement()) return;
        finishWorkbenchEditing();
        setAnswerCardVisible(true);
      }}
      style={({ pressed }) => [styles.counterButton, toolLayout.counter, answerCardVisible && styles.toolActive, pressed && styles.counterPressed]}>
      <Grid3X3 color={answerCardVisible ? colors.primary : studyInk} size={14} />
      <AppText color={answerCardVisible ? colors.primary : studyInk} style={[styles.counter, toolLayout.text]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.15}>{navigationCurrentIndex + 1}/{navigationItemCount}</AppText>
    </Pressable>
  );

  return (
    <QuestionBankAssetResolverContext.Provider value={scopedAssetResolver}>
    <SafeAreaView edges={['top']} style={styles.root} accessibilityElementsHidden={exporting} importantForAccessibility={exporting ? 'no-hide-descendants' : 'auto'}>
      <AppContentFrame style={styles.contentFrame}>
      <View style={[styles.topBar, !examMode && studyColumn]}>
        <Pressable accessibilityRole="button" accessibilityLabel={returnLabel ?? (returnTo === 'radio' ? '返回随身听' : returnTo === 'annotations' ? '返回我的标注' : '返回题库目录')}
          disabled={finishing || taskInteractionActive} onPress={() => void leaveStudy()} hitSlop={5}
          style={({ pressed }) => [returnTo === 'radio' && viewportWidth >= 480 ? styles.returnToRadioButton : styles.circleButton, pressed ? styles.topBarPressed : null]}>
          <GlassSurface />
          <ChevronLeft color={colors.foreground} size={20} strokeWidth={1.8} />
          {returnTo === 'radio' && viewportWidth >= 480 ? <AppText variant="button">返回随身听</AppText> : null}
        </Pressable>
        {examMode ? <>
          <View style={styles.examTimerSlot}><ExamElapsedTime startedAt={session.sessionStartedAt} /></View>
          <OfflineBadge offline={connectivity === 'offline'} />
          <Pressable disabled={finishing || taskInteractionActive || cardTransitionActive} accessibilityRole="button"
            style={styles.submit} testID="study-footer-finish"
            onPress={atNavigationEnd || atListeningSubmission ? handleFooterPrimary : () => submitExam(true)}>
            <AppText style={styles.submitText}>{finishing ? '保存中…' : '交卷'}</AppText>
          </Pressable>
        </> : <>
        <View style={styles.topSpacer} />
        <OfflineBadge offline={connectivity === 'offline'} />
        {menuAvailable && <Pressable accessibilityRole="button" accessibilityLabel="更多操作" accessibilityState={{ expanded: settingsVisible }}
          disabled={finishing || switchingTool || taskInteractionActive || cardTransitionActive}
          onPress={() => void showMore()} hitSlop={5}
          style={({ pressed }) => [styles.circleButton, pressed && styles.topBarPressed]}>
          <GlassSurface />
          <View style={styles.dots}>{[0, 1, 2].map(dot => <View key={dot} style={styles.dot} />)}</View>
        </Pressable>}
        </>}
      </View>


      {!examMode && (imageCard || !historyContentAllowed) && <View style={[styles.tools, styles.counterOnly]}>{counter}</View>}
      {!imageCard && !listeningExamActive && historyContentAllowed ? <View testID="annotation-panel-anchor" onLayout={({ nativeEvent }) => setAnnotationPanelTop(nativeEvent.layout.y + nativeEvent.layout.height)} style={styles.tools}>
        <TutorialTarget ids={['answer', 'highlight', 'tag']}><AnnotationToolbar readOnly={readOnly} activeHighlightId={activeHighlightId} dictionaryMode={dictionaryMode} highlightDefinitions={annotations.highlightDefinitions} highlightMode={session.toolMode === 'highlight'} leading={listeningReviewActive ? undefined : <Pressable hitSlop={4} accessibilityLabel={session.revealed ? '收起答案' : '显示答案'} onPress={toggleAnswers} accessibilityRole="button" accessibilityState={{ selected: session.revealed }} style={({ pressed }) => [styles.answerTool, toolLayout.tool, session.revealed ? styles.toolActive : null, pressed ? styles.toolPressed : null]}><GuideAnchor id="sentence-answer" /><Check color={session.revealed ? colors.primary : studyInk} size={14} /><AppText color={session.revealed ? colors.primary : studyInk} style={[studyMaterial.toolText, toolLayout.text]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.15}>答案</AppText></Pressable>} onCreateHighlight={(label, color) => { finishWorkbenchEditing(); void annotations.addHighlightDefinition(label, color); }} onCreateTag={(label, color) => { finishWorkbenchEditing(); void annotations.addTagDefinition(label, color); }} onDictionaryModeChange={(value) => { void changeToolMode(value ? 'dictionary' : undefined); }} onHighlightChange={(value) => { finishWorkbenchEditing(); setActiveHighlightId(value); }} onHighlightModeChange={(value) => { void changeToolMode(value ? 'highlight' : undefined); }} onTagModeChange={(value) => { void changeToolMode(value ? 'tags' : undefined); }} onTagToggle={(id) => { finishWorkbenchEditing(); void Promise.resolve(annotations.toggleTag(id)).then(saved => { if (saved && guiding) tutorial?.event('tag'); }); }} resetToken={item.id} trailing={counter} selectedTags={entry?.tagIds ?? []} showDictionary={showsWordLookupModeToggle(Platform.OS) && dataset.study.tools.dictionary} showHighlights={dataset.study.tools.highlights} showTags={dataset.study.tools.tags} tagDefinitions={annotations.tagDefinitions} tagMode={session.toolMode === 'tags'} /></TutorialTarget>
      </View> : null}

      {!imageCard && !listeningExamActive && historyContentAllowed && annotationPanelTop !== undefined ? (
        <AnnotationFloatingPanel
          readOnly={readOnly}
          onManagingChange={setManagingAnnotations}
          exitGuardRef={annotationExitGuard}
          onSaveDefinition={annotations.saveDefinition}
          onDeleteDefinition={async (kind, id) => { const saved = await annotations.deleteDefinition(kind, id); if (saved && kind === 'highlight' && activeHighlightId === id) setActiveHighlightId(''); return saved; }}
          definitionUsage={(kind, id) => Object.values(annotations.store.entries).filter((entry) => kind === 'tag' ? entry.tagIds.includes(id) : entry.highlights.some((highlight) => highlight.colorId === id)).length}
          activeHighlightId={activeHighlightId}
          highlightDefinitions={annotations.highlightDefinitions}
          left={annotationPanelLeft}
          mode={annotationMode}
          onCreateHighlight={(label, color) => { finishWorkbenchEditing(); void annotations.addHighlightDefinition(label, color); }}
          onCreateTag={(label, color) => { finishWorkbenchEditing(); void annotations.addTagDefinition(label, color); }}
          onHighlightChange={(value) => { finishWorkbenchEditing(); setActiveHighlightId(value); }}
          onTagToggle={(id) => { finishWorkbenchEditing(); void Promise.resolve(annotations.toggleTag(id)).then(saved => { if (saved && guiding) tutorial?.event('tag'); }); }}
          resetToken={item.id}
          selectedTags={entry?.tagIds ?? []}
          tagDefinitions={annotations.tagDefinitions}
          top={annotationPanelTop}
          width={annotationPanelWidth}
        />
      ) : null}

      <GestureDetector gesture={questionSwipeGesture}>
        <Animated.View style={[styles.bodyGesture, questionBodyAnimatedStyle]}>
          <GuideScrollView automaticallyAdjustKeyboardInsets contentContainerStyle={[styles.bodyContent, examMode && styles.examColumn]} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" onScrollBeginDrag={handleBodyScrollBegin} scrollEventThrottle={16} ref={bodyScrollRef} showsVerticalScrollIndicator={false} style={styles.body} testID="study-body-scroll">
            {examMode && <View style={styles.examProgress}>
              <View style={styles.examProgressRow}>
                <AppText style={styles.examMeta}>{dataset.title}</AppText>
                <AppText style={styles.examMeta} accessibilityLabel="当前题号">第 {navigationCurrentIndex + 1} / {navigationItemCount} 题</AppText>
              </View>
              <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: navigationItemCount, now: navigationCurrentIndex + 1 }} style={styles.examTrack}>
                <View style={[styles.examBar, { width: ((navigationCurrentIndex + 1) / navigationItemCount * 100 + '%') as `${number}%` }]} />
              </View>
            </View>}
            {historyContentAllowed ? item.materials?.map((material) => (
              <ImageQuestionCard onResourceAction={recoverResource} key={material.id} imageAlt={material.imageAlt} imagePath={material.image} />
            )) : null}
            {!historyContentAllowed ? <View style={styles.historySummary}><AppText variant="caption">会员到期后，题目与参考内容暂不可查看；你的回答和学习资料仍保留。</AppText><StudyHistoryPersonalContent answer={session.answerText} selectedChoiceIndex={session.cardState?.selectedChoiceIndex} recorded={session.cardState?.recorded} feedback={session.historyRecord?.studyFeedback?.[item.id]} note={entry?.note} tags={entry?.tagIds} definitions={annotations.tagDefinitions} /></View> : card.kind === 'image' ? (
              <ImageQuestionCard onResourceAction={recoverResource} imageAlt={card.imageAlt} imagePath={card.image} onDisplayed={() => session.markCompleted(item.id)} />
            ) : (
              <StudyCardStack allowPeek={!examMode} community={communitySetting.enabled === true && !examMode && historyContentAllowed && !readOnly ? <CommunityCard item={item} embedded blockedExternalGesture={questionSwipeGesture} swipeEnabled={questionSwipeEnabled} /> : null} onCollapse={() => { if (!listeningExamActive && !listeningReviewActive && historyContentAllowed) void collapseWorkbench(); }} onReveal={() => { if (!listeningExamActive && !listeningReviewActive && historyContentAllowed) session.revealCurrent(true); }} primary={<TutorialTarget ids={['audio']}><View style={styles.primaryContent}>{(examMode || (session.behavior.generatedAudio && !card.audio)) && audioAsset.unavailable && audioAsset.failure?.action && audioAsset.failure.action !== 'none' ? <Button size="sm" variant="outline" onPress={() => audioAsset.failure?.action === 'retry' ? audioAsset.retry() : recoverResource(audioAsset.failure!.action)}>{requestErrorActionLabel(audioAsset.failure.action)}</Button> : null}{examMode || (session.behavior.generatedAudio && !card.audio) ? <ExamQuestionAudio resourceError={audioAsset.error} resourceUnavailable={audioAsset.unavailable} replay={examMode && dataset.id === 'sentences900' && replayLedger && item.sectionId ? { ledger: replayLedger, group: item.sectionId, item: item.id, blocked: taskInteractionActive } : undefined} exam={examMode} autoPlay={examMode || session.autoPlay} questionId={card.id} key={item.id} uri={audioAsset.uri} text={!card.audio && session.behavior.generatedAudio ? card.audioText : undefined} label={audioTitle} resolving={audioAsset.resolving} onRetry={audioAsset.retry} pauseRequest={questionAudioPauseRequest} onPlaybackStart={handleQuestionPlaybackStart} onPlayed={handleQuestionPlayed} practiceControls={integratedRecordingLayout ? taskContent : undefined} /> : <StudyAudioPlayer resourceFailure={audioAsset.failure} onResourceAction={recoverResource} resourceError={audioAsset.error} resourceUnavailable={audioAsset.unavailable} autoPlayRequest={guiding || !session.autoPlay ? 0 : session.playRequestToken} blockedExternalGesture={questionSwipeGesture} dismissControlsRequest={dismissMediaControlsRequest} durationHint={Platform.OS === 'web' ? card.audioDurationSeconds : undefined} generatedAudio={session.behavior.generatedAudio && !card.audio} label={audioTitle} onPlayed={handleQuestionPlayed} onPlaybackStart={handleQuestionPlaybackStart} onReady={Platform.OS === 'web' ? () => setReadyAudioItemId(item.id) : undefined} onRetry={audioAsset.retry} onSeekInteractionChange={setSeekInteractionActive} pauseRequest={questionAudioPauseRequest} playbackKey={item.id} practiceControls={integratedRecordingLayout ? taskContent : undefined} resolving={audioAsset.resolving} tagColors={selectedTagColors} uri={audioAsset.uri} variant={integratedRecordingLayout ? 'integrated-recording' : 'default'} />}{integratedRecordingLayout ? null : <><View style={styles.divider} />{taskContent}</>}</View></TutorialTarget>} revealed={session.revealed || forceListeningReveal} transcript={transcript} workbench={examMode ? null : <TutorialTarget ids={['workbench']}><StudyWorkbench readOnly={readOnly} newRecordingToken={newRecording?.cardKey === item.id ? newRecording.token : undefined} reviewSource={reviewRelease && (dataset.id === 'sentences900' || dataset.id === 'radiotelephony' || dataset.id === 'storytelling' || dataset.id === 'opi') ? { ...reviewRelease, bankId: dataset.id, categoryId: category.id, topicId: topic.id } : undefined} feedbackCacheRef={workbenchFeedbackCacheRef} initialFeedback={session.historyRecord?.studyFeedback?.[item.id]} onBeforeAiOperation={session.saveCheckpoint} onBeforeLogin={session.prepareLogin} ref={workbenchRef} activeTab={session.activeTab} answerText={session.answerText} bankId={dataset.id} bankTitle={dataset.title} cardKey={item.id} categoryTitle={category.name} editingTab={editingWorkbenchTab} noteText={entry?.note ?? ''} onAnswerChange={session.updateAnswer} onEditingTabChange={setEditingWorkbenchTab} onNoteCompleted={() => { if (guiding) tutorial?.event('note'); }} onFeedback={() => { session.markFeedback(); if (guiding) tutorial?.event('review'); }} onNoteChange={async (note) => { const saved = Boolean(await annotations.saveNote(note)); return saved; }} onRetrySave={() => { void annotations.retrySave(); }} onTabChange={session.setActiveTab} persistAiResult={props.studyPackage?.progressMode !== 'session-only'} questionText={card.audioText} recordingUri={session.recording?.uri} referenceContent={referenceContent} referenceLabel={session.behavior.referenceLabel} reviewKind={session.behavior.reviewKind} saveError={annotations.saveErrorMessage} sessionId={session.sessionId} sessionStartedAt={session.sessionStartedAt} sourceCardId={card.id} swipeGesture={workbenchSwipeGesture} tabs={session.behavior.workbenchTabs} topicTitle={topic.name} /></TutorialTarget>} />
            )}
            {examMode && <Button accessibilityLabel={footerPrimaryLabel} disabled={finishing || taskInteractionActive || cardTransitionActive}
              onPress={handleFooterPrimary} size="lg" style={styles.examNext} testID="study-footer-next">
              {finishing ? '生成中…' : footerPrimaryLabel}
            </Button>}
          </GuideScrollView>
          {swipeBoundaryMessage ? <View accessibilityLiveRegion="polite" pointerEvents="none" style={styles.swipeBoundary}><AppText variant="micro">{swipeBoundaryMessage}</AppText></View> : null}
        </Animated.View>
      </GestureDetector>

      {!examMode && <View style={[styles.footerShell, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <View style={styles.footer}>
          <TutorialTarget ids={['finish']}><Button disabled={finishing || taskInteractionActive || cardTransitionActive} leading={<Flag color={studyInk} size={15} />} onPress={() => void finish('abort')} size="sm" style={styles.footerFinish} testID="study-footer-finish" variant="outline">{finishing ? '保存中…' : '结束'}</Button></TutorialTarget>
          <Button accessibilityLabel="上一题" disabled={finishing || taskInteractionActive || cardTransitionActive || session.currentIndex === navigationStartIndex} leading={<ChevronLeft color={colors.foreground} size={16} />} onPress={() => { void goToCard(session.currentIndex - 1, -1); }} size="sm" style={styles.footerPrevious} testID="study-footer-previous" variant="outline">上一题</Button>
          <Button accessibilityLabel={footerPrimaryLabel} disabled={finishing || taskInteractionActive || cardTransitionActive} onPress={handleFooterPrimary} size="sm" style={styles.footerPrimary} testID="study-footer-next" trailing={<ChevronRight color={colors.primaryForeground} size={16} />}>{finishing ? '生成中…' : footerPrimaryLabel}</Button>
        </View>
      </View>}
      </AppContentFrame>

      {canAsk && <AskTeacherButton triggerRef={askTeacher} item={item} answerText={session.answerText} selectedChoiceIndex={session.cardState?.selectedChoiceIndex} recording={session.recording} />}
      {menuAvailable && <StudySettingsSheet bankId={dataset.id} canAsk={canAsk} onAction={action => void openStudyAction(action)} visible={settingsVisible} onClose={() => setSettingsVisible(false)} memorize={session.autoReveal} onMemorizeChange={session.setMemorizeMode} autoPlay={session.autoPlay} onAutoPlayChange={session.setAutoPlay} showTranslation={session.showTranslation} onTranslationChange={session.setShowTranslation} error={session.preferenceError} />}
      <AnswerCardSheet results={answerCardResults} highlightColors={answerCardHighlightColors} tagColors={answerCardTagColors} current={navigationCurrentIndex} marked={session.learnedIndexes} onClose={() => setAnswerCardVisible(false)} onSelect={(index) => { void goToCard(navigationStartIndex + index).then((changed) => { if (changed) setAnswerCardVisible(false); }); }} total={navigationItemCount} visible={!examMode && answerCardVisible} />
      <BottomSheet visible={Boolean(finishError)} onClose={() => setFinishError(undefined)} accessibilityLabel="学习操作提示">
        <View style={styles.sheetContent}>
          <AppText variant="sectionTitle">操作暂未完成</AppText>
          <AppText>{finishError}</AppText>
          <Button onPress={() => setFinishError(undefined)}>返回当前题</Button>
          {canLeaveWithoutSave ? <Button disabled={finishing || taskInteractionActive} onPress={confirmExitWithoutSave} variant="ghost">仍然返回</Button> : null}
        </View>
      </BottomSheet>
      <BottomSheet accessibilityLabel="查词结果" onClosed={() => { if (pendingFavoriteTeaching.current) { pendingFavoriteTeaching.current = false; if (guide?.current === 'study' && guide.step === 'study-favorite') guide.event('study-favorite'); } else if (guide?.current === 'study' && guide.step === 'study-favorite') guide.rewind?.('study-lookup'); }} onClose={() => setLookup(undefined)} scrollable={false} visible={lookupAllowed && Boolean(lookup)}>
        <View style={styles.sheetContent}>
          <View style={styles.lookupTitleRow}>
            <AppText style={styles.lookupTitle} variant="pageTitle">{lookup?.word}</AppText>
            {lookupAllowed && lookup ? <LookupPronunciation key={lookup.word} word={lookup.word} /> : null}
            {lookupAllowed && lookup ? (
              <TutorialTarget ids={['favorite']}><Pressable
                accessibilityLabel={wordFavorites.isFavorite({ word: lookup.word }) ? '取消收藏' : '收藏'}
                accessibilityRole="button"
                hitSlop={8}
                disabled={readOnly || favoriteSave.saving || favoriteSave.failed || wordFavorites.ready === false || wordFavorites.error}
                onPress={() => { if (readOnly) return; const word = lookup.word; const wasFavorite = wordFavorites.isFavorite({word}); void favoriteSave.run(async () => { await wordFavorites.toggleFavorite({word}); if (!wasFavorite) sessionFavorites.current.add(word); }, () => { if (!wasFavorite && guiding) { pendingFavoriteTeaching.current = true; setLookup(undefined); } }); }}
                style={({ pressed }) => [styles.lookupFavorite, pressed ? styles.lookupFavoritePressed : null]}
              >
                {favoriteSave.saving ? <ActivityIndicator size="small" color={colors.accent} /> : <Star
                  color={wordFavorites.isFavorite({ word: lookup.word }) ? colors.accent : colors.mutedForeground}
                  fill={wordFavorites.isFavorite({ word: lookup.word }) ? colors.accent : 'transparent'}
                  size={22}
                />}
              </Pressable></TutorialTarget>
            ) : null}
          </View>
          {favoriteSave.panel()}
          {!readOnly && wordFavorites.error ? <View><AppText>收藏暂时无法读取，请重试后再修改收藏。</AppText><Button onPress={wordFavorites.retry}>重试读取收藏</Button></View> : null}
          <AppText color={colors.mutedForeground}>{lookup?.ipa}</AppText>
          <AppText>{`航空释义：${lookup?.aviationMeaning ?? ''}`}</AppText>
          <AppText>{`常用释义：${lookup?.generalMeaning ?? ''}`}</AppText>
        </View>
      </BottomSheet>
    </SafeAreaView>
    {switchingTool && <View style={styles.switching}><ActivityIndicator accessibilityLabel="正在保存学习进度" /></View>}
    {exporting && <View style={styles.exportLayer} accessibilityViewIsModal>
      <SentenceExportScreen dataset={dataset} initialBrowseMode={props.studyPackage?.id.startsWith('scenario-') ? 'scene' : 'level'}
        onBack={() => { if (guide?.current === 'export') guide.pause(); setExporting(false); }} />
    </View>}
    </QuestionBankAssetResolverContext.Provider>
  );
}

const headerButton = { ...studyMaterial.pill, width: 40, minHeight: 40, paddingHorizontal: 0 };
const footerButton = {
  ...studyMaterial.tool, borderColor: 'rgba(60,60,67,0.07)', minHeight: 44,
  paddingHorizontal: 8, boxShadow: '0px 1px 4px rgba(15,23,42,0.055)',
};
const studyColumn = { width: '100%', maxWidth: 740, alignSelf: 'center', paddingHorizontal: 18 } as const;
const styles = StyleSheet.create({
  examTimerSlot: { flex: 1, alignItems: 'center', paddingLeft: 14 },
  examTimer: { borderRadius: 999, paddingHorizontal: 11, minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,59,48,0.10)' },
  examTimerText: { fontSize: 13.5, lineHeight: 18, fontWeight: '600', fontVariant: ['tabular-nums'], color: colors.destructive },
  submit: { minHeight: 34, paddingHorizontal: 14, borderRadius: 999, backgroundColor: 'rgba(0,122,255,0.11)', justifyContent: 'center' },
  submitText: { color: colors.primary, fontSize: 13.5, lineHeight: 18, fontWeight: '600' },
  examColumn: { maxWidth: 680, gap: 14, paddingBottom: 44 },
  examProgress: { gap: 14 },
  examProgressRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  examMeta: { color: colors.mutedForeground, fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  examTrack: { height: 6, borderRadius: 99, backgroundColor: 'rgba(60,60,67,0.11)' },
  examBar: { height: 6, borderRadius: 99, backgroundColor: colors.primary },
  examNext: { borderRadius: 999, minHeight: 48, marginTop: 4 },
  dots: { flexDirection: 'row', gap: 3 },
  dot: { width: 3.5, height: 3.5, borderRadius: 2, backgroundColor: colors.foreground },
  switching: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', backgroundColor: 'rgba(245,245,247,0.5)' },
  exportLayer: { ...StyleSheet.absoluteFillObject, backgroundColor: studySurface },
  historySummary: { gap: spacing[2], paddingVertical: spacing[3] },
  listeningSaveError: { gap: spacing[2], marginBottom: spacing[3] },
  root: { backgroundColor: studySurface, flex: 1, overflow: 'hidden' },
  contentFrame: { flex: 1, position: 'relative' },
  state: { alignItems: 'center', backgroundColor: studySurface, flex: 1, justifyContent: 'center' },
  topBar: {
    ...studyMaterial.bar, alignItems: 'center', flexDirection: 'row', gap: 6, minHeight: 56, paddingVertical: 6, paddingHorizontal: 14,
    maxWidth: 1120, width: '100%', alignSelf: 'center', flexWrap: 'wrap',
  },
  circleButton: { ...glassShell, ...headerButton },
  topBarPressed: { opacity: 0.65 },
  topSpacer: { flex: 1 },
  counterOnly: { alignItems: 'flex-end' },
  counterButton: { ...studyMaterial.tool, marginLeft: 'auto' },
  counterPressed: { opacity: 0.72, transform: [{ scale: 0.97 }] },
  counter: { ...studyMaterial.toolText, fontVariant: ['tabular-nums'], fontWeight: '600', letterSpacing: -0.13 },
  tools: { ...studyColumn, paddingTop: 2, zIndex: 20 },
  answerTool: studyMaterial.tool,
  toolActive: studyMaterial.toolActive,
  toolPressed: { opacity: 0.72, transform: [{ scale: 0.97 }] },
  bodyGesture: { flex: 1, minHeight: 0 },
  body: { flex: 1, minHeight: 0 },
  bodyContent: { ...studyColumn, paddingBottom: 18, paddingTop: 13 },
  primaryContent: { gap: 13 },
  divider: { backgroundColor: colors.border, height: 1, marginVertical: 2 },
  cardContent: { gap: 12 },
  sectionTitle: studyMaterial.heading,
  translation: { backgroundColor: studySurface, borderRadius: 14, color: '#48484a', fontSize: 14, lineHeight: 22, marginTop: 2, paddingHorizontal: 14, paddingVertical: 12, overflow: 'hidden' },
  referenceContent: { gap: 12 },
  swipeBoundary: { alignSelf: 'center', backgroundColor: colors.card, borderColor: colors.border, borderRadius: radii.full, borderWidth: 1, bottom: spacing[3], paddingHorizontal: spacing[3], paddingVertical: spacing[2], position: 'absolute' },
  footerShell: { ...studyMaterial.bar, paddingTop: 10, borderTopWidth: 0.5, borderTopColor: 'rgba(60,60,67,0.09)' },
  footer: { ...studyColumn, alignItems: 'center', flexDirection: 'row', gap: 9 },
  footerFinish: { ...footerButton, paddingHorizontal: 15 },
  footerPrevious: { ...footerButton, flex: 1 },
  footerPrimary: { ...studyMaterial.blueControl, ...studyMaterial.primaryGradient, borderWidth: 0, flex: 1, minHeight: 44, paddingHorizontal: 8 },
  sheetContent: { gap: spacing[3], paddingBottom: spacing[3] },
  lookupTitleRow: { alignItems: 'center', flexDirection: 'row', gap: spacing[3], justifyContent: 'space-between' },
  lookupTitle: { flex: 1, fontSize: 30, lineHeight: 36, fontWeight: '700', letterSpacing: -0.6 },
  lookupFavorite: { ...headerButton, height: 40 },
  lookupFavoritePressed: { backgroundColor: colors.secondary, transform: [{ scale: 0.95 }] },
  returnToRadioButton: { ...glassShell, ...studyMaterial.pill, minHeight: 40 },
});
