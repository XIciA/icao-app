import { useLocalSearchParams } from 'expo-router';
import { useOfflineBooks } from './use-offline-books.native';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { prepareVocabularySession, reconcileVocabularySession } from './study-session';
import { currentVocabularyPolicy } from './live-catalog';
import { useStudyOrder } from './use-study-order';
import { useLocalBack } from '@/components/navigation/useLocalBack';
import { TopBar } from '@/components/navigation/TopBar';
import { useGuide, useGuideConfirmation, useGuideAvailability } from '@/features/usage-guide/GuideBindings';
import { useSaveAction } from './use-save-action.native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CenteredState } from '@/components/states/CenteredState';
import { classifyRequestError, requestErrorActionLabel } from '@/platform/request-error';
import { Screen } from '@/components/ui';
import {
  VocabularyBooksView,
  VocabularyWordListView,
} from './components/VocabularyLibraryViews';
import {
  VocabularyCompletionView,
  VocabularyStudyView,
  type VocabularySessionSummary,
} from './components/VocabularyStudyViews';
import {
  VocabularyTestIntroView,
  VocabularyTestResultView,
  VocabularyTestRunner,
} from './components/VocabularyTestViews';
import { statsForBook, useVocabularyProgress } from './progress-store.native';
import { useVocabularyCatalog } from './use-vocabulary-catalog';
import type {
  VocabularyBookId,
  VocabularyTestResult,
  VocabularyWord,
  VocabularyWordStatus,
} from './types';
import { GlobalLoadingScreen } from '@/components/states/GlobalLoadingScreen';

type LibraryView = 'books' | 'detail';
type ReturnView = LibraryView | 'complete' | 'sessionList';
type ViewName = ReturnView | 'study' | 'testIntro' | 'testRun' | 'testResult';
type SessionStatus = Exclude<VocabularyWordStatus, 'new'>;

const emptySummary: VocabularySessionSummary = { known: 0, vague: 0, forgot: 0, wrong: 0 };

function renderVocabularyFailure(
  error: unknown,
  onRetry: () => void,
  router: ReturnType<typeof useAppRouter>,
) {
  const classified = classifyRequestError(error);
  const actionLabel = requestErrorActionLabel(classified.action);
  if (classified.action === 'login') {
    return (
      <CenteredState
        allowReturn={false}
        kind={classified.kind}
        actionLabel={actionLabel}
        onAction={() => router.push({
          pathname: '/auth/[slug]',
          params: { slug: 'login', next: '/content/vocab', intent: 'feature', returnTo: '/(tabs)/discover' },
        })}
      />
    );
  }
  if (classified.action === 'membership') {
    return (
      <CenteredState
        allowReturn={false}
        kind={classified.kind}
        actionLabel={actionLabel}
        onAction={() => router.push({
          pathname: '/account/[slug]',
          params: { slug: 'membership', next: '/content/vocab' },
        })}
      />
    );
  }
  return (
    <CenteredState
      allowReturn={false}
      kind={classified.kind}
      actionLabel={actionLabel}
      onAction={classified.action === 'none' ? undefined : onRetry}
    />
  );
}

export function VocabularyScreen() {
  const guide = useGuide();
  const { action, bookId, wordId } = useLocalSearchParams<{ action?: string; bookId?: string; wordId?: string }>();
  const routeKey = JSON.stringify([action, bookId, wordId]);
  const handled = useRef<string | undefined>(undefined);
  const [entry, setEntry] = useState<'test' | 'book' | 'continue'>();
  const [focusId, setFocusId] = useState<string>();
  const [view, setView] = useState<ViewName>('books');
  const [dismissSearch, setDismissSearch] = useState<() => void>();
  const registerSearch = useCallback((dismiss?: () => void) => setDismissSearch(() => dismiss), []);
  const { loadResult, loadError, retry } = useVocabularyCatalog(view === 'books');
  const policy=currentVocabularyPolicy();
  const dataset = loadResult?.dataset;
  const allBooks = useMemo(() => (dataset?.books ?? []).map(book=>({...book,words:book.words.filter(word=>!Object.hasOwn(policy?.retiredIds??{},word.id))})), [dataset,policy]);
  const availability = useOfflineBooks(allBooks);
  const books = availability.books;
  const router = useAppRouter();
  const progress = useVocabularyProgress(allBooks);
  const visibleStats = useMemo(() => Object.fromEntries(books.map(book => [book.id, statsForBook(book, progress.state)])), [books, progress.state]);
  const allDownloaded = books.length === allBooks.length && books.every(book => book.words.length === allBooks.find(candidate => candidate.id === book.id)?.words.length);
  const { order, chooseOrder, ready:orderReady, alphabetical, rememberAlphabetical } = useStudyOrder();
  const save = useSaveAction();
  const sessionOrigin = useRef<ReturnView>('books');
  const [returnView, setReturnView] = useState<ReturnView>('books');
  const [activeBookId, setActiveBookId] = useState<VocabularyBookId>('preview');
  useGuideConfirmation('vocab-book', view === 'detail');
  const [studyWords, setStudyWords] = useState<VocabularyWord[]>([]);
  const [studyIndex, setStudyIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const advancingIndex = useRef(studyIndex);
  advancingIndex.current = studyIndex;
  const [sessionStatuses, setSessionStatuses] = useState<Record<string, SessionStatus>>({});
  const [sessionSummary, setSessionSummary] = useState<VocabularySessionSummary>(emptySummary);
  const [testRunKey, setTestRunKey] = useState(0);
  const [currentTestResult, setCurrentTestResult] = useState<VocabularyTestResult>();
  const liveWords = useRef(studyWords), liveIndex = useRef(studyIndex), liveAnswers = useRef(sessionStatuses);
  liveWords.current=studyWords; liveIndex.current=studyIndex; liveAnswers.current=sessionStatuses;
  const sessionStartedAt=useRef<string | undefined>(undefined);
  useEffect(()=>{
    if(view!=='study'||!policy)return;
    const persisted=progress.state.studySession?.startedAt===sessionStartedAt.current?progress.state.studySession?.answers:{};
    const next=reconcileVocabularySession(studyWords,studyIndex,{...sessionStatuses,...persisted},policy);
    const changed=next.words.length!==studyWords.length;
    if(changed)setStudyWords(next.words);
    if(next.index!==studyIndex)setStudyIndex(next.index);
    if(JSON.stringify(next.statuses)!==JSON.stringify(sessionStatuses))setSessionStatuses(next.statuses);
    const nextId=next.words[next.index]?.id;
    if(nextId!==studyWords[studyIndex]?.id || nextId&&next.statuses[nextId]&&!sessionStatuses[nextId])setRevealed(Boolean(nextId&&next.statuses[nextId]));
    if(changed&&next.complete){
      if(!next.words.length)setView('books');
      else {setSessionSummary(Object.values(next.statuses).reduce((result,status)=>({...result,[status]:result[status]+1}),{...emptySummary}));setView('complete');}
    }
  },[policy,progress.state.studySession,sessionStatuses,studyIndex,studyWords,view]);

  useGuideAvailability('vocab', progress.error ? '学习进度读取失败，请重试读取。' : loadError ? '词汇资源暂时不可用，请重新加载。' : undefined);
  const activeBook = useMemo(() => books.find((book) => book.id === activeBookId) ?? books[0], [activeBookId, books]);
  const startStudy = useCallback((words: VocabularyWord[], from: ReturnView, resumeWord?: string) => {
    const prepared = prepareVocabularySession(words, progress.state, order, resumeWord, Math.random, alphabetical.current);
    const ordered = prepared.queue;
    if (!ordered.length) return;
    void save.run(() => progress.saveStudySession(prepared.session), () => {
      sessionStartedAt.current=prepared.session.startedAt;
      if (order === 'alphabetical') rememberAlphabetical(prepared.session.startedAt);
      setStudyWords(ordered);
      setStudyIndex(prepared.index);
      setRevealed(prepared.revealed || Boolean(guide?.current === 'vocab' && guide.step && ['vocab-meaning', 'vocab-favorite', 'vocab-next'].includes(guide.step)));
      setSessionStatuses(prepared.statuses);
      setSessionSummary(emptySummary);
      if (from !== 'sessionList') sessionOrigin.current = from;
      setReturnView(from);
      setView('study');
    });
  }, [progress, save, order, guide, alphabetical, rememberAlphabetical]);

  useEffect(() => {
    if (handled.current === routeKey || !progress.ready || !orderReady || availability.loading || !loadResult || guide?.current === 'vocab') return;
    handled.current = routeKey;
    if (action === 'test') { setEntry('test'); setView('testIntro'); return; }
    const book = books.find(item => item.id === bookId);
    if (!book) return;
    setActiveBookId(book.id);
    if (action === 'continue' && book.words.length) {
      setEntry('continue');
      startStudy(book.words, 'books');
    } else {
      setEntry('book');
      setFocusId(book.words.find(word => word.id === wordId)?.id);
      setView('detail');
    }
  }, [routeKey, action, bookId, wordId, books, orderReady, progress.ready, availability.loading, loadResult, guide, startStudy]);

  const restoredGuide = useRef(false);
  useEffect(() => {
    if (guide?.current !== 'vocab') { restoredGuide.current = false; return; }
    if (!orderReady || !progress.ready || !books.length || restoredGuide.current) return;
    restoredGuide.current = true;
    const ids = guide.checkpointData?.vocabBooks ?? [];
    const chosen = books.find(book => book.words.some(word => word.id === guide.checkpointData?.vocabWord))
      ?? books.find(book => ids.includes(book.id));
    if (!chosen) {
      if (guide.step !== 'vocab-book') guide.rewind?.('vocab-book');
      return;
    }
    setActiveBookId(chosen.id);
    if (guide.step === 'vocab-start') setView('detail');
    else if (guide.step && guide.step !== 'vocab-book') startStudy(chosen.words, 'detail', guide.checkpointData?.vocabWord);
  }, [books, guide, orderReady, progress.ready, startStudy]);
  useEffect(() => {
    if (guide?.current !== 'vocab' || !restoredGuide.current || view === 'books') return;
    guide.checkpoint({ vocabBooks: [activeBookId], ...(studyWords[studyIndex] ? { vocabWord: studyWords[studyIndex]!.id } : {}) });
  }, [guide, activeBookId, view, studyIndex, studyWords]);

  const noDownloads = availability.offline && !availability.loading && (!loadResult || !books.length) && view !== 'study';
  const catalogBlocked = !!progress.error || noDownloads || !loadResult || !orderReady || !progress.ready || (availability.loading && view !== 'study');
  const testBlocked = availability.offline && !allDownloaded && (view === 'testRun' || view === 'testIntro');
  const direct = view === 'books' || catalogBlocked || (entry === 'book' && view === 'detail') ||
    (entry === 'test' && testBlocked) ||
    (entry === 'test' && (view === 'testIntro' || view === 'testResult')) ||
    (entry === 'continue' && ((view === 'study' && returnView === 'books') || view === 'complete'));
  const backView = () => {
    if (save.isPending() || save.failed) return;
    if (dismissSearch) { dismissSearch(); return; }
    if (guide?.current === 'vocab') guide.pause();
    if (direct) {
      if (router.canGoBack()) router.back();
      else router.replace('/(tabs)/discover');
    }
    else if (view === 'study') setView(returnView);
    else if (view === 'complete') setView(sessionOrigin.current);
    else if (view === 'sessionList') setView('complete');
    else if (view === 'testRun' && !testBlocked) setView('testIntro');
    else setView('books');
  };
  const back = useLocalBack(!direct || Boolean(dismissSearch) || save.saving || save.failed, backView, dismissSearch ? 'search' : view);
  const header = <TopBar title="单词学习" onBack={back} />;

  if (progress.error) return <Screen header={header}>{renderVocabularyFailure(progress.error, progress.retry, router)}</Screen>;

  function content() {
  if (noDownloads || (!availability.loading && testBlocked)) {
    return <Screen header={header}><CenteredState allowReturn={false} kind="download" actionLabel="前往下载管理"
      onAction={() => router.push({ pathname: '/account/[slug]', params: { slug: 'downloads', bank: 'vocabulary' } })} /></Screen>;
  }
  if (!loadResult || !orderReady || !progress.ready || availability.loading && view !== 'study') {
    return (
      <Screen header={header} contentStyle={{ paddingHorizontal: 0 }}>
        {loadError ? (
          renderVocabularyFailure(loadError, retry, router)
        ) : (
          <GlobalLoadingScreen />
        )}
      </Screen>
    );
  }

  if (view === 'detail' && activeBook) {
    return <VocabularyWordListView offline={availability.offline} order={order} onOrderChange={chooseOrder} onSearchBack={registerSearch}
      book={activeBook} onBack={back} onReset={() => save.run(() => progress.resetBook(activeBook))}
      stats={visibleStats[activeBook.id]!} initialWordId={focusId}
      onStart={words => { startStudy(words, 'detail'); guide?.event('vocab-start'); }}
      onToggleFavorite={word => save.run(() => progress.toggleFavorite(word))} state={progress.state} />;
  }

  if (view === 'study' && studyWords.length) {
    const currentWord = studyWords[studyIndex]!;
    const recordStatus = (status: SessionStatus) => {
      return save.run(() => progress.setStatus(currentWord.id, status), () => {
        if(liveWords.current[liveIndex.current]?.id!==currentWord.id || Object.hasOwn(currentVocabularyPolicy()?.retiredIds??{},currentWord.id))return;
        setSessionStatuses((current) => ({ ...current, [currentWord.id]: status }));
        setRevealed(true);
        guide?.event('vocab-rating');
      });
    };
    const next = () => {
      if (save.isPending() || save.failed || advancingIndex.current !== studyIndex) return;
      advancingIndex.current = studyIndex + 1;
      const snapshot=reconcileVocabularySession(liveWords.current,liveIndex.current,liveAnswers.current,currentVocabularyPolicy());
      const currentPosition=snapshot.words.findIndex(word=>word.id===currentWord.id);
      const nextPosition=currentPosition<0?snapshot.complete?-1:snapshot.index:snapshot.words.findIndex((word,index)=>index>currentPosition&&!snapshot.statuses[word.id]);
      void save.run(() => progress.saveStudySession({wordIds:snapshot.words.map(word=>word.id),answers:snapshot.statuses,order:order === 'alphabetical' ? 'frequency' : order,startedAt:sessionStartedAt.current ?? new Date().toISOString(),updatedAt:new Date().toISOString(),nextWordId:snapshot.words[nextPosition]?.id ?? null}), () => {
        const fresh=reconcileVocabularySession(liveWords.current,liveIndex.current,liveAnswers.current,currentVocabularyPolicy());
        if(liveWords.current[liveIndex.current]?.id!==currentWord.id)return;
        const position=fresh.words.findIndex(word=>word.id===currentWord.id);
        const following=position<0?fresh.complete?-1:fresh.index:fresh.words.findIndex((word,index)=>index>position&&!fresh.statuses[word.id]);
        setStudyWords(fresh.words);setSessionStatuses(fresh.statuses);
        if(following>=0){setStudyIndex(following);setRevealed(false);return;}
        const summary=Object.values(fresh.statuses).reduce((result,status)=>({...result,[status]:result[status]+1}),{...emptySummary});
        setSessionSummary(summary);setView(fresh.words.length?'complete':'books');
      });
    };
    return <VocabularyStudyView bookName={allBooks.find(book => book.id === currentWord.bookId)?.name} offline={availability.offline} savedStatus={sessionStatuses[currentWord.id]} busy={save.saving || save.failed} index={studyIndex} onChoose={recordStatus} onExit={back} onNext={next} onToggleFavorite={() => save.run(() => progress.toggleFavorite(currentWord), () => guide?.event('vocab-favorite'))} onWrong={() => recordStatus('wrong')} revealed={revealed} state={progress.state} words={studyWords} />;
  }

  if (view === 'complete') {
    const weakWords = studyWords.filter((word) => ['vague', 'forgot', 'wrong'].includes(sessionStatuses[word.id] ?? ''));
    return <VocabularyCompletionView returnLabel={entry === 'continue' ? '返回发现' : sessionOrigin.current === 'detail' ? '返回词书详情' : '返回词书'} onBack={back} onRestart={() => startStudy(studyWords, returnView)} onReview={() => startStudy(weakWords, returnView)} onViewWords={() => setView('sessionList')} summary={sessionSummary} total={Math.max(studyWords.length,Object.keys(sessionStatuses).length)} />;
  }

  if (view === 'sessionList' && studyWords.length) {
    const sourceBook = allBooks.find((book) => book.id === studyWords[0]!.bookId)!;
    const sessionBook = { ...sourceBook, name: '本轮单词', description: '本轮学习队列中的全部词汇。', words: studyWords };
    return <VocabularyWordListView offline={availability.offline} book={sessionBook} onBack={back} onSearchBack={registerSearch} onStart={(words) => startStudy(words, 'sessionList')} onToggleFavorite={(word) => save.run(() => progress.toggleFavorite(word))} state={progress.state} />;
  }

  if (view === 'testIntro') {
    return <VocabularyTestIntroView lastTest={progress.state.lastTest} onBack={back} onStart={() => { setTestRunKey((value) => value + 1); setView('testRun'); }} />;
  }

  if (view === 'testRun') {
    return <VocabularyTestRunner books={books} key={testRunKey} onExit={back} onFinish={(result) => { void save.run(() => progress.saveTestResult(result), () => { setCurrentTestResult(result); setView('testResult'); }); }} />;
  }

  if (view === 'testResult' && currentTestResult) {
    const incorrect = new Set(currentTestResult.answers.filter(answer => !answer.correct).map(answer => answer.wordId));
    const review = books.flatMap(book => book.words.filter(word => incorrect.has(word.id)));
    return <VocabularyTestResultView onReview={review.length ? () => startStudy(review, 'books') : undefined} onBack={back} onRestart={() => { setTestRunKey((value) => value + 1); setView('testRun'); }} result={currentTestResult} />;
  }

  return (
    <VocabularyBooksView
      books={books}
      lastTest={progress.state.lastTest}
      onDetail={id => {
        setActiveBookId(id); setFocusId(undefined); setEntry(undefined); setView('detail');
        guide?.event('vocab-book');
      }}
      onStart={book => { setEntry(undefined); setActiveBookId(book.id); startStudy(book.words, 'books'); }}
      onTest={() => { setEntry(undefined); setView('testIntro'); }}
      statsByBook={visibleStats}
      offline={availability.offline}
    />
  );
  }
  return save.wrap(content());
}
