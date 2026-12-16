import { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { AudioLines, BookOpen, ChevronDown, ChevronRight, Headphones, Languages, MessageCircle, RadioTower, RefreshCw, Star } from '@/components/ui/icons';
import { AppText, Button, Screen } from '@/components/ui';
import { TopBar } from '@/components/navigation/TopBar';
import { EmptyState, InlineLoadingState } from '@/components/states/EmptyState';
import { colors, spacing } from '@/theme';
import { useWordFavorites } from '@/features/vocabulary/progress-store.native';
import { useSaveAction } from '@/features/vocabulary/use-save-action.native';
import { findStaticWordLookup } from '../static-word-lookup/repository';
import { normalizeStaticLookupWord } from '../static-word-lookup/normalize';
import { useQuestionAnnotations } from '../annotations/use-question-annotations-with-save.native';
import { questionBankCardTargetKey } from '../annotations/card-index.native';
import { annotationBlockText, annotationCardTextBlocks } from '../annotations/text-block';
import { CollectionList } from '@/components/learning/CollectionList.native';
import { WordCollectionRow } from '@/features/vocabulary/components/WordCollectionRow.native';
import { AnnotationQuestionRow } from './AnnotationQuestionRow.native';
import type { LearningRecord, QuestionBankStudyItem } from '../types';
import { StudyReviewRow, reviewStyles, reviewCanvas } from './StudyReviewRow';
import { objectiveReview } from '../lib/session-recap';

export type SessionRecapKind = 'all' | 'annotations' | 'words' | 'wrong';
export type SessionRecapViewState = { onlyFavorites: boolean; scrollY: number; expandedSources?: string[] };
type Props = {
  kind: SessionRecapKind; onKindChange?(next: SessionRecapKind): void; record: LearningRecord; onBack(): void; onOpen(id: string): void;
  initialViewState?: SessionRecapViewState; onViewStateChange?(state: SessionRecapViewState): void;
};

export function SessionRecapList({ kind, onKindChange, record, onBack, onOpen, initialViewState, onViewStateChange }: Props) {
  const viewState = useRef<SessionRecapViewState>(initialViewState ?? { onlyFavorites: false, scrollY: 0 });
  const initialOffset = useRef({ x: 0, y: viewState.current.scrollY }).current;
  const [onlyFavorites, setOnlyFavorites] = useState(viewState.current.onlyFavorites);
  const [expandedSources, setExpandedSources] = useState(viewState.current.expandedSources ?? []);
  const { fontScale } = useWindowDimensions();
  const favorites = useWordFavorites();
  const save = useSaveAction();
  const annotations = useQuestionAnnotations();
  const definitions = useMemo(() => new Map(annotations.highlightDefinitions.map(item => [item.id, item])), [annotations.highlightDefinitions]);
  const title = kind === 'words' ? '查词' : kind === 'annotations' ? '已标注题目' : kind === 'wrong' ? '错题回顾' : '本次回顾';
  const all = record.studyReview?.items ?? [];
  const wrong = new Set(objectiveReview(record.studyReview).wrongIds);
  const annotated = new Set(record.sessionRecap?.annotatedCardIds);
  // Keep all attempts but collapse repeated source questions in the annotation filter.
  const annotatedItems = [...new Map(all.filter(item => annotated.has(item.card.id)).map(item =>
    [questionBankCardTargetKey({ bankId: item.dataset.id, cardId: item.card.id, categoryId: item.category.id, topicId: item.topic.id }), item])).values()];
  const items = kind === 'annotations' ? annotatedItems : kind === 'wrong' ? all.filter(item => wrong.has(item.id)) : all;
  const tabs = [
    { kind: 'all', title: '全部', count: all.length },
    { kind: 'wrong', title: '错题', count: wrong.size },
    { kind: 'annotations', title: '已标注', count: annotatedItems.length },
  ] as const;
  const allWords = useMemo(
    () => [...new Map((record.sessionRecap?.words ?? []).map(item => [normalizeStaticLookupWord(item.word), item])).values()],
    [record.sessionRecap?.words],
  );
  const hasLookedUpWords = allWords.length > 0;
  const words = hasLookedUpWords
    ? allWords.filter(item => !onlyFavorites || favorites.isFavorite({ word: item.word }))
    : allWords;
  function remember(patch: Partial<SessionRecapViewState>) {
    viewState.current = { ...viewState.current, ...patch };
    onViewStateChange?.(viewState.current);
  }
  const loading = kind === 'annotations' ? !annotations.hydrated : kind === 'words' ? hasLookedUpWords && !favorites.ready : false;
  const loadError = kind === 'annotations' ? annotations.loadErrorMessage : kind === 'words' ? (hasLookedUpWords ? favorites.error : undefined) : undefined;
  const retry = () => { if (kind === 'annotations') void annotations.refresh(); else void favorites.retry(); };
  const empty = kind === 'words' ? !words.length : !items.length;
  const showWordFilter = kind === 'words' && hasLookedUpWords && !loading && !loadError;
  const wordsStateOnly = kind === 'words' && (loading || Boolean(loadError) || empty);
  const lookupGuide = Platform.OS === 'web'
    ? '做题时开启工具栏「查词」后，点击英文单词即可查看释义并收藏。'
    : '做题时长按英文单词，或开启工具栏「查词」后轻触单词，即可查看释义并收藏。';
  const filter = <Pressable accessibilityRole="button" accessibilityLabel="仅收藏" accessibilityState={{ selected: onlyFavorites }}
    hitSlop={5}
    onPress={() => { setOnlyFavorites(!onlyFavorites); remember({ onlyFavorites: !onlyFavorites }); }}
    style={({ pressed }) => [styles.filter, onlyFavorites && styles.filterActive, pressed && styles.pressed]}>
    <AppText numberOfLines={1} variant="caption" color={onlyFavorites ? colors.primary : colors.mutedForeground} style={onlyFavorites ? styles.filterTextActive : undefined}>仅收藏</AppText>
  </Pressable>;
  return save.wrap(<Screen scroll canvas={reviewCanvas} contentStyle={reviewStyles.screen} scrollProps={{ contentOffset: loading || loadError ? undefined : initialOffset, scrollEventThrottle: 32,
    onScroll: event => { if (!loading && !loadError) remember({ scrollY: event.nativeEvent.contentOffset.y }); } }}
    header={<TopBar style={reviewStyles.bar} title={title} onBack={onBack} actionWidth={showWordFilter ? Math.min(112, Math.max(76, Math.ceil(68 * fontScale))) : undefined} right={showWordFilter ? filter : undefined} />}>
    {kind !== 'words' && onKindChange && <View style={styles.tabs} accessibilityRole="tablist" accessibilityLabel="回顾筛选">
      {tabs.map(tab => <Pressable key={tab.kind} style={[styles.tab, kind === tab.kind && styles.selected]} accessibilityRole="tab"
        accessibilityState={{ selected: kind === tab.kind }} onPress={() => onKindChange(tab.kind)}>
        <AppText style={styles.tabText}>{tab.title} ({tab.count})</AppText>
      </Pressable>)}
    </View>}
    <View style={[reviewStyles.group, wordsStateOnly && styles.wordsStateGroup]}>
    {!wordsStateOnly && <View style={styles.heading}>
      <AppText style={reviewStyles.heading}>{kind === 'all' ? '全部练习记录' : kind === 'wrong' ? '错题列表' : kind === 'words' ? '本次查词' : '本次标注'}</AppText>
      <AppText style={styles.total}>{kind === 'words' ? words.length + ' 词' : items.length + ' 题'}</AppText>
    </View>}
    {kind === 'words' && loadError ? <EmptyState icon={RefreshCw} tone="red" title="收藏状态暂时无法读取" description="请稍后重试，不会影响本次已查过的单词记录。" actionLabel="重试" onAction={retry} />
      : kind === 'words' && loading ? <InlineLoadingState label="正在读取收藏状态…" />
      : kind === 'words' && empty ? hasLookedUpWords && onlyFavorites
        ? <EmptyState
            icon={Star}
            tone="amber"
            title="本次查词中还没有已收藏的单词"
            description={`本次共查过 ${allWords.length} 个单词，点击下方查看全部查词并点亮星标收藏。`}
            actionLabel="查看本次查词"
            onAction={() => { setOnlyFavorites(false); remember({ onlyFavorites: false }); }}
          />
        : <EmptyState
            icon={Languages}
            tone="cyan"
            title="本次没有查词记录"
            description={lookupGuide}
          />
      : loadError ? <View style={styles.empty}><AppText>标注暂时无法读取</AppText><Button variant="outline" onPress={retry}>重试</Button></View>
      : loading ? <View style={styles.empty}><AppText>正在读取标注…</AppText></View>
      : empty ? <View style={styles.empty}><AppText>{kind === 'annotations' ? '本次没有标注题目' : kind === 'wrong' ? '本次没有错题' : '本次没有练习记录'}</AppText></View>
      : <CollectionList style={reviewStyles.surface}>
        {kind === 'words' ? words.map(({ word }, index) => {
          const entry = findStaticWordLookup(word);
          const isFavorite = favorites.isFavorite({ word });
          const matches = (record.studyReview?.items ?? []).filter(item => annotationCardTextBlocks(item.card).some(block => annotationBlockText(item.card, block).split(/\s+/).some(token => normalizeStaticLookupWord(token) === normalizeStaticLookupWord(word))));
          const sources = [...new Map(matches.map(item => [questionBankCardTargetKey({ bankId: item.dataset.id, cardId: item.card.id, categoryId: item.category.id, topicId: item.topic.id }), item])).values()];
          const expanded = expandedSources.includes(word);
          return <WordCollectionRow key={word} word={word} ipa={entry?.ipa} meaning={entry?.aviationMeaning || entry?.generalMeaning}
            favorite={isFavorite} saving={save.saving} last={index === words.length - 1}
            onFavoriteChange={value => { void save.run(() => favorites.setFavorite({ word }, value)); }}>
            {sources.length === 1 ? <SourceLink item={sources[0]} onOpen={onOpen} /> : sources.length > 1 ? <>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded }} style={styles.source} onPress={() => {
                const next = expanded ? expandedSources.filter(value => value !== word) : [...expandedSources, word];
                setExpandedSources(next); remember({ expandedSources: next });
              }}><AppText variant="caption" style={styles.sourceText}>来源：{sources[0].card.taskTitle} 等 {sources.length} 题</AppText><ChevronDown size={14} color={colors.mutedForeground} /></Pressable>
              {expanded ? sources.map(item => <SourceLink key={item.id} item={item} onOpen={onOpen} />) : null}
            </> : null}
          </WordCollectionRow>;
        }) : kind === 'annotations' ? annotatedItems.map((item, index) => {
          const entry = annotations.store.entries[questionBankCardTargetKey({ bankId: item.dataset.id, categoryId: item.category.id, topicId: item.topic.id, cardId: item.card.id })];
          return <AnnotationQuestionRow key={item.id} title={item.card.taskTitle} card={item.card} entry={entry} mode="combined" definitions={definitions}
            markers={annotations.tagDefinitions.filter(tag => entry?.tagIds.includes(tag.id))} last={index === annotatedItems.length - 1}
            accessibilityLabel={`查看标注题目 ${item.card.taskTitle}`} onPress={() => onOpen(item.id)} />;
        }) : items.map((item, index) => {
          const selected = record.studyReview?.states[item.id]?.selectedChoiceIndex;
          const correct = item.card.correctChoiceIndex;
          const choice = selected !== undefined && correct !== undefined;
          const failed = wrong.has(item.id);
          const marked = annotated.has(item.card.id);
          const status = failed ? '错题' : choice ? '正确' : marked ? '已标注'
            : record.studyReview?.states[item.id]?.recorded ? '已录音' : record.studyReview?.answers[item.id]?.trim() ? '已作答' : '未作答';
          const info = choice ? '已选 ' + String.fromCharCode(65 + selected) + ' · 正确答案 ' + String.fromCharCode(65 + correct)
            : item.card.audioText ?? (item.card.kind === 'image' ? item.card.imageAlt : '');
          const icons = { listening: Headphones, sentences900: BookOpen, radiotelephony: RadioTower, storytelling: AudioLines, opi: MessageCircle };
          return <StudyReviewRow key={item.id} icon={icons[item.dataset.id]} color={failed ? '#D70015' : marked ? '#5856D6' : '#007AFF'}
            title={item.card.taskTitle} strong subtitle={info} first={!index} onPress={() => onOpen(item.id)}
            tail={<AppText style={[reviewStyles.pill, failed ? reviewStyles.red : choice && reviewStyles.green]}>{status}</AppText>} />;
        })}
      </CollectionList>}
    </View>
  </Screen>);
}

function SourceLink({ item, onOpen }: { item: QuestionBankStudyItem; onOpen(id: string): void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`查看来源 ${item.card.taskTitle}`} style={styles.source} onPress={() => onOpen(item.id)}>
    <AppText variant="caption" style={styles.sourceText}>来源：{item.card.taskTitle}</AppText><ChevronRight size={14} color={colors.mutedForeground} />
  </Pressable>;
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  total: { fontSize: 12.5, lineHeight: 17, fontWeight: '500', color: '#8E8E93', paddingRight: 14, fontVariant: ['tabular-nums'] },
  tabs: { flexDirection: 'row', backgroundColor: 'rgba(118,118,128,0.12)', padding: 3, borderRadius: 12 },
  tab: { flex: 1, justifyContent: 'center', alignItems: 'center', borderRadius: 9, paddingVertical: 7 },
  tabText: { fontSize: 13, fontWeight: '500', lineHeight: 18 },
  selected: { backgroundColor: colors.card, boxShadow: '0px 1px 4px rgba(0,0,0,0.08)' },
  filter: { minHeight: 34, maxWidth: '100%', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 10, borderRadius: 999, backgroundColor: colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(60, 60, 67, 0.12)' },
  filterActive: { backgroundColor: colors.primary10, borderColor: colors.primary20 },
  filterTextActive: { fontWeight: '600' },
  wordsStateGroup: { flex: 1, justifyContent: 'center' },
  source: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing[1], minHeight: 44 },
  sourceText: { flexShrink: 1 }, empty: { alignItems: 'center', gap: spacing[3], paddingVertical: spacing[8] },
  pressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },
});
