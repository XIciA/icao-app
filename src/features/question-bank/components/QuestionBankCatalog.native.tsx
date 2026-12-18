import { useLocalBack } from '@/components/navigation/useLocalBack';
import { subscribeLearningProgress } from '@/features/sync/learning-progress-events';
import { contentFailure } from '../lib/content-failure';
import { requestErrorActionLabel } from '@/platform/request-error';
import { CenteredState } from '@/components/states/CenteredState';
import { useSentenceBrowseMode } from '../lib/use-sentence-browse-mode';
import { SENTENCE_SCENARIOS, sentenceScenario, sentenceScenarioCounts } from '../lib/sentence-scenarios';
import { useAuth } from '@/features/auth/AuthProvider';
import { GUIDE_FLOWS } from '@/features/usage-guide/guide-flows';
import { studyDatasetIcons as bankIcons } from '@/features/profile/StudyBankIcon';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { useGuide } from '@/features/usage-guide/GuideBindings';
import { useFocusEffect } from 'expo-router';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { SentenceExportScreen } from '../export/SentenceExportScreen';
import { Headphones, Sparkles } from '@/components/ui/icons';
import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { AppText, Button, Screen } from '@/components/ui';
import { airlineName, bankUnit, catalogDestination, catalogGroups, categoryArt, categoryName, isTopicLocked, type CatalogHit } from '../lib/catalog-browser';
import { loadCatalogPractice, type PracticeSelection } from '../lib/catalog-practice.native';
import { STUDY_SCOPE_OPTIONS } from '../lib/study-scope-options';
import { openBankTool, type BankTool } from './bank-tools';
import { CatalogAction, CatalogMenu, MenuTrigger } from './CatalogActions';
import { CatalogRow, CatalogSearch, CatalogSearchResults, CatalogSection, CatalogTopics } from './CatalogRows';
import { loadCatalogProgress, type CatalogProgressMap } from '../lib/catalog-progress';
import type { QuestionBankCategory, QuestionBankDataset, QuestionBankStudyPackage, QuestionBankTopic } from '../types';
import { QuestionBankSwitcherHeader } from './QuestionBankSwitcherHeader';
import { useStudyCatalog } from '../hooks/useStudyCatalog.native';
import { useProfile } from '@/features/account/profile-store.native';
import { normalizeStudyScope } from '@icao/contracts';
import { GlobalLoadingScreen } from '@/components/states/GlobalLoadingScreen';



const ScenarioStudyScreen = lazy(() => import('./QuestionBankStudyScreen.native').then(module => ({ default: module.QuestionBankStudyScreen })));

export type SharedCatalogSource = {
  datasets: QuestionBankDataset[];
  progress: CatalogProgressMap;
  onBack: () => void;
  onSelectBank: (bankId: string) => void;
  onOpenTopic: (category: QuestionBankCategory, topic: QuestionBankTopic) => void;
};

export function QuestionBankCatalog({ dataset, onRetry, sharedSource, initialCategoryId, initialScene }: { initialCategoryId?: string; initialScene?: string; dataset: QuestionBankDataset; warning?: string; onRetry?: () => void; sharedSource?: SharedCatalogSource }) {
  const router = useRouter();
  const account = useAuth().account?.accountId;
  const owner = useRef(account); owner.current = account;
  const [sceneMode, setSceneMode] = useSentenceBrowseMode();
  const [browseMenuVisible, setBrowseMenuVisible] = useState(false);
  const [query, setQuery] = useState('');
  const normalized = useDeferredValue(query.trim());
  const [searching, setSearching] = useState(false);
  const [drill, setDrill] = useState<string>();
  const category = dataset.categories.find(item => item.id === (initialCategoryId ?? drill));
  const inTopics = category && (sharedSource || dataset.id !== 'storytelling') ? category : undefined;
  const [initial] = useState<PracticeSelection | undefined>(() => {
    if (sharedSource) return;
    if (dataset.id === 'sentences900' && initialScene && SENTENCE_SCENARIOS.some(scene => scene.id === initialScene)) return { kind: 'scene', id: initialScene };
    if (dataset.id === 'storytelling' && category) return { kind: 'story', id: category.id };
  });
  const scenarioCounts = useMemo(() => sentenceScenarioCounts(dataset), [dataset]);
  const [scenePackage, setScenePackage] = useState<QuestionBankStudyPackage>();
  const catalogScroll = useRef({ key: '', y: 0 });
  const [sceneBusy, setSceneBusy] = useState(false);
  const [initializing, setInitializing] = useState(Boolean(initial));
  const [sceneError, setSceneError] = useState<
    NonNullable<ReturnType<typeof contentFailure>>
    | { title: string; description: string; action: 'retry'; kind: 'failure' }
  >();
  const sceneGeneration = useRef(0);
  const lastSelection = useRef<PracticeSelection | undefined>(undefined);
  const scope = normalizeStudyScope(useProfile().studyScope);
  const login = useLoginEntry();
  const practiceOwner = JSON.stringify([account, dataset.id, dataset.access?.membershipActive, scope]);
  useEffect(() => {
    sceneGeneration.current += 1;
    setScenePackage(undefined); setSceneBusy(false); setSceneError(undefined);
    return () => { sceneGeneration.current += 1; };
  }, [practiceOwner]);

  async function openPractice(selection: PracticeSelection) {
    if (sceneBusy || sharedSource) return;
    lastSelection.current = selection;
    const generation = ++sceneGeneration.current;
    setSceneBusy(true); setSceneError(undefined);
    try {
      const next = await loadCatalogPractice(dataset, selection, scope);
      if (generation !== sceneGeneration.current || owner.current !== account) return;
      if (!next) {
        const target = '/question-bank/' + dataset.id + '?' + (selection.kind === 'scene' ? 'scene=' : 'categoryId=') + encodeURIComponent(selection.id);
        login('/account/membership?next=' + encodeURIComponent(target), '登录后查看会员题库');
        return;
      }
      setScenePackage(next);
    } catch (error) {
      if (generation === sceneGeneration.current) setSceneError(contentFailure(error) ??
        { title: '学习内容加载失败', description: '请重新加载题组。', action: 'retry', kind: 'failure' });
    } finally {
      if (generation === sceneGeneration.current) setSceneBusy(false);
    }
  }
  // A new route can start a packaged session. Background catalog refreshes must not restart it.
  useEffect(() => {
    if (initial) { setInitializing(false); void openPractice(initial); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);
  const guide = useGuide();
  const offer = guide?.offer;
  useEffect(() => { if (!sharedSource && dataset.id === 'sentences900') offer?.('export', (GUIDE_FLOWS.export ?? []).map(step => step.id)); }, [dataset.id, offer, sharedSource]);
  const [exporting,setExporting] = useState(false);
  const [progress, setProgress] = useState<CatalogProgressMap>({});
  const sceneProgress = useMemo(() => {
    const counts: Record<string, number> = {};
    if (dataset.id !== 'sentences900') return counts;
    const completed = new Set(Object.values(progress).flatMap(row => row.completedIds ?? []));
    for (const id of completed) {
      const scene = sentenceScenario(id);
      if (scene) counts[scene.id] = (counts[scene.id] ?? 0) + 1;
    }
    return counts;
  }, [dataset.id, progress]);
  const [progressError, setProgressError] = useState(false);
  const [progressReady, setProgressReady] = useState(false);
  const [progressAttempt, setProgressAttempt] = useState(0);
  const scopedCatalog = useStudyCatalog(!sharedSource);
  const scopeTitle = sharedSource ? '共享题库' : STUDY_SCOPE_OPTIONS.find(item => item.value === scope)!.title;
  const switcherItems = useMemo(() => (sharedSource?.datasets ?? scopedCatalog).map((item) => ({
    icon: bankIcons[item.icon],
    label: item.title,
    artId: item.categories.length ? categoryArt(item.categories[0]) : undefined,
    summary: `${item.categories.length} ${item.categoryUnit} / ${item.declaredCardCount} ${item.cardUnit}`,
    value: item.id,
  })), [scopedCatalog, sharedSource]);

  useFocusEffect(useCallback(() => {
    if (sharedSource) { setProgress(sharedSource.progress); setProgressReady(true); setProgressError(false); return; }
    let active = true;
    let revision = 0;
    const reload = () => {
      const request = ++revision;
      setProgressError(false);
      const sentences = dataset.id === 'sentences900';
      const topics = dataset.categories.flatMap(category => category.topics);
      void loadCatalogProgress(topics, sentences ? 'all' : scope, sentences).then(next => {
        if (active && request === revision) { setProgress(next); setProgressReady(true); }
      }).catch(() => { if (active && request === revision) setProgressError(true); });
    };
    reload();
    const unsubscribe = subscribeLearningProgress(reload);
    return () => { active = false; unsubscribe(); };
  // Manual retry reloads progress while the catalog remains focused.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataset, scope, progressAttempt, account, scenePackage?.id, sharedSource]));

  function isLocked(topic: QuestionBankTopic) {
    return !sharedSource && isTopicLocked(dataset, topic);
  }
  function openTopic(category: QuestionBankCategory, topic: QuestionBankTopic, voiceMode?: 'opi', cardId?: string) {
    if (sharedSource) { sharedSource.onOpenTopic(category, topic); return; }
    const voice = dataset.id === 'opi' && voiceMode === 'opi';
    if (isLocked(topic)) {
      const next = `/question-bank/${dataset.id}/study/${category.id}/${topic.id}${voice ? '?voice=opi' : ''}`;
      login(`/account/membership?next=${encodeURIComponent(next)}`, '登录后查看会员题库');
      return;
    }
    router.push({
      pathname: '/question-bank/[bankId]/study/[categoryId]/[topicId]',
      params: { bankId: dataset.id, categoryId: category.id, topicId: topic.id, ...(cardId ? { cardId } : {}), ...(voice ? { voice: 'opi' } : {}) },
    });
  }

  function accessLabel(topic: QuestionBankTopic) {
    if (sharedSource) return undefined;
    if (isLocked(topic)) return '会员';
    if (
      dataset.access?.membershipActive !== true
      && topic.access?.level === 'member'
      && topic.access.availableCardCount > 0
    ) return `${topic.access.availableCardCount}题免费`;
    return undefined;
  }

  if (sceneError) {
    return (
      <Screen>
        <CenteredState
          onReturn={() => setSceneError(undefined)}
          kind={sceneError.kind}
          actionLabel={requestErrorActionLabel(sceneError.action)}
          onAction={sceneError.action === 'none' ? undefined : () => {
            const action = sceneError.action;
            setSceneError(undefined);
            if (action === 'download') router.push({ pathname: '/account/[slug]', params: { slug: 'downloads', bank: dataset.id } });
            else if (action === 'login') login(`/question-bank/${dataset.id}`, '重新登录后继续');
            else if (action === 'membership') login('/account/membership');
            else if (action === 'retry' && lastSelection.current) void openPractice(lastSelection.current);
          }}
        />
      </Screen>
    );
  }
  function back() {
    if (sharedSource) {
      if (drill) setDrill(undefined);
      else sharedSource.onBack();
    } else if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  }

  function openCategory(item: QuestionBankCategory) {
    if (item.topics.length === 1) return openTopic(item, item.topics[0]);
    if (sharedSource) { setDrill(item.id); setSearching(false); setQuery(''); return; }
    router.push(catalogDestination({ bankId: dataset.id, categoryId: item.id }));
  }

  function openSearch(hit: CatalogHit) {
    if (hit.sceneId) {
      void openPractice({ kind: 'scene', id: hit.sceneId });
      return;
    }
    const item = dataset.categories.find(candidate => candidate.id === hit.categoryId);
    if (!item) return;
    const topic = item.topics.find(candidate => candidate.id === hit.topicId);
    if (topic) openTopic(item, topic, undefined, hit.cardId);
    else openCategory(item);
  }

  function exportPdf() {
    guide?.event('export-open'); setExporting(true);
  }
  function openTool(tool: BankTool) {
    openBankTool(dataset.id, tool, router.push, exportPdf);
  }

  const unit = bankUnit(dataset);
  function summary(learned: number, total: number) {
    if (!progressReady) return '进度待读取';
    const pct = Math.min(100, Math.round(100 * learned / Math.max(1, total)));
    return `已练 ${learned} / ${total} ${unit} · ${pct}%`;
  }
  const opi = dataset.id === 'opi';
  if (scenePackage) return <Suspense fallback={<GlobalLoadingScreen />}>
    <ScenarioStudyScreen studyPackage={scenePackage}
      // Direct links own a route. A local return handler would intercept its own pop.
      onReturn={initial ? undefined : () => setScenePackage(undefined)}
      returnLabel={initial ? '返回' : '返回场景目录'} />
  </Suspense>;
  if (sceneBusy || initializing) return <GlobalLoadingScreen />;
  if (exporting) return <SentenceExportScreen dataset={dataset} initialBrowseMode={sceneMode ? 'scene' : 'level'} onBack={() => { if (guide?.current === 'export') guide.pause(); setExporting(false); }} />;
  const headerAction = sharedSource ? null : inTopics
    ? <CatalogAction label={opi ? 'AI 口语对练' : '随身听'} onPress={() => openTool(opi ? 'voice-study' : 'radio')}>
        {opi ? <Sparkles size={20} /> : <Headphones size={20} />}
      </CatalogAction>
    : <MenuTrigger bankId={dataset.id} active={browseMenuVisible} onExport={exportPdf} onOpen={() => setBrowseMenuVisible(true)} />;

  const listKey = [dataset.id, inTopics?.id, normalized, sceneMode].join('/');
  return <Screen contentStyle={styles.screen}>
    {sharedSource ? <SharedCatalogBack layer={listKey} onBack={back} /> : null}
    <CatalogSearch title={inTopics ? categoryName(inTopics) : dataset.title} value={query} onChange={setQuery} active={searching} onActive={setSearching}
      header={<QuestionBankSwitcherHeader
      right={headerAction} fixedTitle={inTopics ? categoryName(inTopics) : switcherItems.some(item => item.value === dataset.id) ? undefined : dataset.title}
      items={switcherItems} onBack={back}
      onSelect={sharedSource?.onSelectBank ?? ((bankId) => router.replace({ pathname: '/question-bank/[bankId]', params: { bankId } }))}
      value={dataset.id} />} />
    <ScrollView key={inTopics?.id ?? (normalized ? 'search' : 'browse')}
      contentOffset={{ x: 0, y: catalogScroll.current.key === listKey ? catalogScroll.current.y : 0 }}
      onScroll={event => { catalogScroll.current = { key: listKey, y: Math.max(0, event.nativeEvent.contentOffset.y) }; }}
      scrollEventThrottle={32}
      keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}
      refreshControl={onRetry && !searching ? <RefreshControl refreshing={false} onRefresh={onRetry} /> : undefined}>
      {progressError ? <View><AppText>学习进度暂时无法读取，记录未被清除。题目仍可学习。</AppText><Button variant="outline" onPress={() => setProgressAttempt(n => n + 1)}>重试读取进度</Button></View> : null}
      {normalized ? <CatalogSearchResults key={normalized} bank={dataset} category={inTopics} query={normalized}
        includeCards={!sharedSource} open={openSearch}
        globalSearch={sharedSource ? undefined : () => router.push({ pathname:'/search', params:{from:'bank',q:normalized} })} />
      : inTopics ? <CatalogTopics bank={dataset} category={inTopics} progress={progress} ready={progressReady} scopeTitle={scopeTitle}
        open={topic => openTopic(inTopics, topic)} access={accessLabel}
        voice={opi && !sharedSource ? topic => openTopic(inTopics, topic, 'opi') : undefined} />
      : !dataset.categories.length ? <View style={styles.empty}><AppText variant="sectionTitle">此范围暂无内容</AppText>
        <Button variant="outline" onPress={back}>返回</Button></View>
      : !sharedSource && sceneMode && dataset.id === 'sentences900' ? <CatalogSection title="通话场景">
          {SENTENCE_SCENARIOS.map((scene, idx) => {
            const count = scenarioCounts[scene.id] ?? 0;
            return <CatalogRow first={!idx} key={scene.id} id={scene.id} bank={dataset} title={scene.name} count={count}
              artId={'sentences-scene-' + scene.id} disabled={!count} meta={summary(sceneProgress[scene.id] ?? 0, count)}
              onPress={() => void openPractice({ kind: 'scene', id: scene.id })} />;
          })}
        </CatalogSection>
      : catalogGroups(dataset, scopeTitle).map(([title, categories]) =>
        <CatalogSection key={title} title={title}>
          {categories.map((item, idx) => {
            const single = item.topics.length === 1 ? item.topics[0] : undefined;
            const learned = item.topics.reduce((sum, topic) => sum + (progress[topic.id]?.learned ?? 0), 0);
            const pct = Math.min(100, Math.round(learned * 100 / Math.max(1, item.declaredCardCount)));
            const previewCount = opi && !single ? 3 : item.id === 'atc-scoring-points' ? 2 : 0;
            const meta = previewCount ? [...new Set(item.topics.map(topic => topic.name))].slice(0, previewCount).join(' · ') +
              (progressReady ? ' · 已练 ' + pct + '%' : '') : summary(learned, item.declaredCardCount);
            const cn = dataset.id === 'radiotelephony' && airlineName(item);
            const name = categoryName(item);
            return <CatalogRow first={!idx} key={item.id} bank={dataset} id={item.id} artId={categoryArt(item)} count={item.declaredCardCount}
              title={cn ? name + ' · ' + cn : name} meta={meta} access={single && accessLabel(single)}
              label={name + (single || dataset.id === 'storytelling' ? '，开始学习' : '，展开')}
              onPress={() => openCategory(item)}
              voiceName={single?.name} onVoice={opi && single && !sharedSource ? () => openTopic(item, single, 'opi') : undefined} />;
          })}
        </CatalogSection>)}
    </ScrollView>
    {browseMenuVisible && !sharedSource && <CatalogMenu bankId={dataset.id} sceneMode={sceneMode} onClose={() => setBrowseMenuVisible(false)}
      onMode={setSceneMode} onTool={openTool} />}
  </Screen>;
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 0, backgroundColor: '#ffffff' },
  list: { paddingHorizontal: 18, paddingTop: 4, paddingBottom: 96, width: '100%', alignSelf: 'center', maxWidth: 776, gap: 22 },
  empty: { alignItems: 'center', gap: 18, paddingVertical: 60 },
});

// Only the embedded student catalog owns local navigation. Standalone banks use routes.
function SharedCatalogBack({ layer, onBack }: { layer: string; onBack: () => void }) {
  useLocalBack(true, onBack, layer);
  return null;
}
