import { AnnotationQuestionRow } from './AnnotationQuestionRow.native';
import { CollectionList, CollectionRow } from '@/components/learning/CollectionList.native';
import { EmptyState as SharedEmptyState, InlineLoadingState } from '@/components/states/EmptyState';
import { LocalBackLoadingScreen } from '@/components/states/LocalBackLoadingScreen.native';
import { studyDatasetIcons as bankIcons } from '@/features/profile/StudyBankIcon';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { useFocusEffect } from 'expo-router';
import { BookOpenText, Highlighter, NotebookPen, Search, Tag as TagIcon, type LucideIcon } from '@/components/ui/icons';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { AppText, Screen } from '@/components/ui';
import { colors, radii, spacing } from '@/theme';

import { getEmbeddedQuestionBanks } from '../data/repository';
import type { QuestionBankId, QuestionBankStudyPackage } from '../types';
import { annotationStudyPackage } from '../lib/annotation-study-package';
import { annotationToneColors } from '../annotations/colors';
import { questionBankCardTargetKey } from '../annotations/card-index.native';
import { useCardReferences } from '../annotations/use-card-references.native';
import { cardIdentityKey, type CardReference } from '../data/card-references.native';
import { useQuestionAnnotations } from '../annotations/use-question-annotations';
import type { AnnotationDefinition, QuestionAnnotationEntry } from '../annotations/types';
import { QuestionBankSwitcherHeader } from './QuestionBankSwitcherHeader';

type AnnotationSegment = 'tags' | 'highlights' | 'notes';
type BankFilter = QuestionBankId | 'all';
const CollectionStudyScreen = lazy(() => import('./QuestionBankStudyScreen.native').then(module => ({ default: module.QuestionBankStudyScreen })));

const segments: { id: AnnotationSegment; label: string; icon: LucideIcon }[] = [
  { id: 'tags', label: '标签', icon: TagIcon },
  { id: 'highlights', label: '高亮', icon: Highlighter },
  { id: 'notes', label: '笔记', icon: NotebookPen },
];

export function MyAnnotationsScreen() {
  const router = useRouter();
  const annotations = useQuestionAnnotations();
  const banks = useMemo(getEmbeddedQuestionBanks, []);
  const [bankId, setBankId] = useState<BankFilter>('all');
  const [segment, setSegment] = useState<AnnotationSegment>('tags');
  const [colorFilter, setColorFilter] = useState<string[]>([]);
  const [studyPackage, setStudyPackage] = useState<QuestionBankStudyPackage>();
  const scrollY = useRef(0);
  const list = useRef<FlatList<QuestionAnnotationEntry>>(null);
  const [restoredOffset, setRestoredOffset] = useState({ x: 0, y: 0 });
  function resetScroll() {
    scrollY.current = 0;
    setRestoredOffset({ x: 0, y: 0 });
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }
  const switcherItems = useMemo(() => [
    { icon: BookOpenText, label: '全部题库', summary: '汇总五套题库的标注与笔记', value: 'all' as const },
    ...banks.map((item) => ({ icon: bankIcons[item.icon], label: item.title, summary: item.summary, value: item.id })),
  ], [banks]);
  const refreshAnnotations = annotations.refresh;

  useFocusEffect(useCallback(() => {
    void refreshAnnotations();
  }, [refreshAnnotations]));

  const tagDefinitionMap = useMemo(() => new Map(annotations.tagDefinitions.map((item) => [item.id, item])), [annotations.tagDefinitions]);
  const highlightDefinitionMap = useMemo(() => new Map(annotations.highlightDefinitions.map((item) => [item.id, item])), [annotations.highlightDefinitions]);
  const selectedColors = useMemo(() => new Set(colorFilter), [colorFilter]);

  const bankEntries = useMemo(() => Object.values(annotations.store.entries)
    .filter((entry) => bankId === 'all' || entry.bankId === bankId)
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt)), [annotations.store.entries, bankId]);
  const recoveredNotes = annotations.store.recoveredNotes?.filter(note => bankId === 'all' || note.bankId === bankId) ?? [];
  const references = useCardReferences(bankEntries);
  const tagEntries = useMemo(() => bankEntries.filter((entry) => entry.tagIds.length > 0), [bankEntries]);
  const highlightEntries = useMemo(() => bankEntries.filter((entry) => entry.highlights.length > 0), [bankEntries]);
  const noteEntries = useMemo(() => bankEntries.filter((entry) => Boolean(entry.note.trim())), [bankEntries]);

  const visibleTagEntries = useMemo(() => selectedColors.size === 0 ? tagEntries : tagEntries.filter((entry) => entry.tagIds.some((id) => {
    const definition = tagDefinitionMap.get(id);
    return definition ? selectedColors.has(definition.id) : false;
  })), [selectedColors, tagDefinitionMap, tagEntries]);
  const visibleHighlightEntries = useMemo(() => selectedColors.size === 0 ? highlightEntries : highlightEntries.filter((entry) => entry.highlights.some((highlight) => {
    const definition = highlightDefinitionMap.get(highlight.colorId);
    return definition ? selectedColors.has(definition.id) : false;
  })), [highlightDefinitionMap, highlightEntries, selectedColors]);

  const colorOptions = useMemo(() => {
    if (segment === 'notes') return [];
    const definitions = segment === 'tags' ? annotations.tagDefinitions : annotations.highlightDefinitions;
    return definitions.map((definition) => ({ id: definition.id, tone: definition.color, label: definition.label }));
  }, [annotations.highlightDefinitions, annotations.tagDefinitions, segment]);
  useEffect(() => {
    const available = new Set(colorOptions.map((option) => option.id));
    setColorFilter((current) => current.every((id) => available.has(id)) ? current : current.filter((id) => available.has(id)));
  }, [colorOptions]);


  function countForSegment(value: AnnotationSegment) {
    if (value === 'tags') return tagEntries.length;
    if (value === 'highlights') return highlightEntries.length;
    return noteEntries.length + recoveredNotes.length;
  }

  function chooseBank(value: BankFilter) {
    resetScroll();
    setBankId(value);
    setColorFilter([]);
  }

  function chooseSegment(value: AnnotationSegment) {
    resetScroll();
    setSegment(value);
    setColorFilter([]);
  }

  function toggleColor(value: string) {
    setColorFilter((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value]);
  }

  function openEntry(entry: QuestionAnnotationEntry) {
    const resolved = references.values?.get(cardIdentityKey(entry));
    if (resolved?.status === 'membership-required') { router.push('/account/membership'); return; }
    if (resolved?.status !== 'ready' || !resolved.location) { references.retry(); return; }
    const next = annotationStudyPackage(visibleEntries, references.values!, banks, entry,
      segment === 'tags' ? '标签题目练习' : segment === 'highlights' ? '高亮题目练习' : '笔记题目练习');
    if (!next) {
      const locked = visibleEntries.some(target => references.values?.get(cardIdentityKey(target))?.status === 'membership-required');
      Alert.alert('练习范围暂未准备好', locked ? '当前筛选范围包含会员题目，请确认会员权限后继续。标注会保留。' : '部分原题尚未加载或已不可用。请重试，或调整筛选范围后继续。标注会保留。', [
        { text: '返回列表', style: 'cancel' },
        { text: locked ? '查看会员' : '重试', onPress: () => locked ? router.push('/account/membership') : references.retry() },
      ]);
      return;
    }
    setRestoredOffset({ x: 0, y: scrollY.current });
    setStudyPackage(next);
  }

  const visibleEntries = segment === 'tags' ? visibleTagEntries : segment === 'highlights' ? visibleHighlightEntries : noteEntries;

  if (studyPackage) return <Suspense fallback={<LocalBackLoadingScreen title="我的标注" onBack={() => setStudyPackage(undefined)} />}><CollectionStudyScreen studyPackage={studyPackage}
    sourceRoute="/annotations" returnTo="annotations" returnLabel="返回我的标注" onReturn={() => { setStudyPackage(undefined); void refreshAnnotations(); }} /></Suspense>;

  return (
    <Screen
      canvas={colors.grouped}
      contentStyle={styles.screen}
      header={<QuestionBankSwitcherHeader items={switcherItems} onBack={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/profile')} onSelect={chooseBank} value={bankId} />}
    >
      <FlatList
        ref={list}
        data={annotations.hydrated && !annotations.loadErrorMessage ? visibleEntries : []}
        initialNumToRender={10}
        maxToRenderPerBatch={8}
        windowSize={7}
        keyExtractor={questionBankCardTargetKey}
        contentOffset={restoredOffset} onScroll={event => { scrollY.current = event.nativeEvent.contentOffset.y; }} scrollEventThrottle={32} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}
        ListHeaderComponent={<View style={styles.wrap}>
          <View style={styles.segmented}>
            {segments.map((item) => {
              const active = segment === item.id;
              return (
                <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} key={item.id} onPress={() => chooseSegment(item.id)} style={[styles.segment, active ? styles.segmentActive : null]}>
                  <AppText style={[styles.segmentLabel, active ? styles.segmentLabelActive : null]} variant="button">{item.label}</AppText>
                  <View style={[styles.count, active ? styles.countActive : null]}><AppText color={active ? colors.primary : colors.mutedForeground} style={styles.countText} variant="micro">{countForSegment(item.id)}</AppText></View>
                </Pressable>
              );
            })}
          </View>

          {colorOptions.length ? (
            <View style={styles.filters}>
              <Pressable accessibilityRole="button" accessibilityState={{ selected: colorFilter.length === 0 }} onPress={() => setColorFilter([])} style={[styles.allFilter, colorFilter.length === 0 ? styles.filterActive : null]}>
                <AppText color={colorFilter.length === 0 ? colors.primary : colors.mutedForeground} variant="caption">全部</AppText>
              </Pressable>
              {colorOptions.map((option) => {
                const active = selectedColors.has(option.id);
                return (
                  <Pressable accessibilityRole="button" accessibilityLabel={`筛选${option.label}`} accessibilityState={{ selected: active }} key={option.id} onPress={() => toggleColor(option.id)} style={[styles.colorFilter, active ? styles.filterActive : null]}>
                    <View style={[segment === 'highlights' ? styles.filterLine : styles.filterDot, { backgroundColor: annotationToneColors[option.tone] }]} />
                    <AppText color={active ? colors.primary : colors.foreground} variant="caption">{option.label}</AppText>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

        </View>}
        ListEmptyComponent={<View style={styles.wrap}>
          {!annotations.hydrated ? <InlineLoadingState label="正在加载我的标注…" /> : annotations.loadErrorMessage ? (
            <SharedEmptyState actionLabel="重试" description={annotations.loadErrorMessage} icon={Search} onAction={() => void annotations.refresh()} title="本机标注读取失败" tone="red" />
          ) : segment === 'notes' && recoveredNotes.length ? null : (
            <AnnotationEmptyState allBanks={bankId === 'all'} filtered={colorFilter.length > 0} onClearFilter={() => setColorFilter([])} segment={segment} />
          )}
        </View>}
        renderItem={({ item: entry, index }) => {
          const last = index === visibleEntries.length - 1;
          return <View style={[styles.wrap, styles.row, !index && styles.firstRow, last && styles.lastRow]}>
            <PersonalAnnotationRow entry={entry} segment={segment}
              tagDefinitions={tagDefinitionMap} highlightDefinitions={highlightDefinitionMap} colorFilter={selectedColors}
              resolution={references.values?.get(cardIdentityKey(entry))}
              last={last} onPress={() => openEntry(entry)} />
          </View>;
        }}
        ListFooterComponent={<View style={styles.wrap}>
          {segment === 'notes' && recoveredNotes.length ? <CollectionList style={styles.list}>{recoveredNotes.map((note, index) => <CollectionRow key={note.id} last={index === recoveredNotes.length - 1}><AppText selectable>{note.note}</AppText><AppText variant="micro">{note.reason === 'retired' ? '原题已不可用' : '冲突副本'}</AppText></CollectionRow>)}</CollectionList> : null}
        </View>}
      />
    </Screen>
  );
}

function referenceMessage(value?: CardReference) {
  if (!value) return '正在确认原题…';
  if (value.status === 'ready') return value.location?.card?.taskTitle || value.location?.topicTitle || '查看原题';
  return `${value.message}${value.status === 'unavailable' ? ' 点击重试' : value.status === 'membership-required' ? ' 点击查看会员权限' : ''}`;
}

function PersonalAnnotationRow({ entry, segment, colorFilter, tagDefinitions, highlightDefinitions, onPress, resolution, last }: {
  entry: QuestionAnnotationEntry; segment: AnnotationSegment; colorFilter: Set<string>; tagDefinitions: Map<string, AnnotationDefinition>;
  highlightDefinitions: Map<string, AnnotationDefinition>; resolution?: CardReference; onPress(): void; last: boolean;
}) {
  const card = resolution?.status === 'ready' ? resolution.location?.card : undefined;
  const tags = entry.tagIds.flatMap(id => tagDefinitions.get(id) ? [tagDefinitions.get(id)!] : []);
  const shownEntry = segment === 'highlights' && colorFilter.size ? { ...entry, highlights: entry.highlights.filter(item => colorFilter.has(item.colorId)) } : entry;
  const highlightMarkers = Array.from(new Set(shownEntry.highlights.map(item => item.colorId)))
    .flatMap(id => highlightDefinitions.get(id) ? [highlightDefinitions.get(id)!] : []);
  const first = shownEntry.highlights[0];
  return <AnnotationQuestionRow title={card?.taskTitle || resolution?.location?.topicTitle || '原题'} card={card} entry={shownEntry}
    mode={segment} markers={segment === 'highlights' ? highlightMarkers : tags} definitions={highlightDefinitions}
    last={last} onPress={onPress} disabled={resolution?.status === 'not-found'}
    fallback={segment === 'highlights' ? first?.sentence || first?.quote : undefined}
    feedback={resolution?.status !== 'ready' ? referenceMessage(resolution) : undefined}
    updatedLabel={segment === 'notes' ? `更新于 ${formatRelativeTime(entry.updatedAt)}` : undefined} />;
}

function formatRelativeTime(value: string) {
  const elapsed = Date.now() - Date.parse(value);
  if (!Number.isFinite(elapsed) || elapsed < 60_000) return '刚刚';
  if (elapsed < 3_600_000) return `${Math.max(1, Math.floor(elapsed / 60_000))} 分钟前`;
  if (elapsed < 86_400_000) return `${Math.max(1, Math.floor(elapsed / 3_600_000))} 小时前`;
  if (elapsed < 604_800_000) return `${Math.max(1, Math.floor(elapsed / 86_400_000))} 天前`;
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' }).format(new Date(value));
}

function AnnotationEmptyState({ allBanks, filtered, onClearFilter, segment }: { allBanks: boolean; filtered: boolean; onClearFilter: () => void; segment: AnnotationSegment }) {
  const label = segment === 'tags' ? '标签' : segment === 'highlights' ? '高亮' : '笔记';
  return (
    <SharedEmptyState
      actionLabel={filtered ? '清除筛选' : undefined}
      description={filtered ? '试试切换或清除颜色筛选。' : `在做题时给题目添加${label}，就会汇总到这里。`}
      icon={Search}
      onAction={filtered ? onClearFilter : undefined}
      title={filtered ? `没有匹配该颜色的${label}` : `${allBanks ? '全部题库' : '这个题库'}还没有${label}`}
    />
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 0 },
  scroll: { flexGrow: 1, paddingBottom: spacing[8], paddingHorizontal: 18, paddingTop: 10 },
  wrap: { width: '100%', maxWidth: 680, alignSelf: 'center' },
  row: { backgroundColor: colors.card, overflow: 'hidden' },
  firstRow: { marginTop: spacing[4], borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl },
  lastRow: { borderBottomLeftRadius: radii.xl, borderBottomRightRadius: radii.xl },
  segmented: { width: '100%', maxWidth: 380, alignSelf: 'center', backgroundColor: 'rgba(118, 118, 128, 0.12)', borderRadius: 12, flexDirection: 'row', gap: 3, marginTop: 0, padding: 3 },
  segment: { alignItems: 'center', borderRadius: 9, flex: 1, flexDirection: 'row', gap: 5, justifyContent: 'center', minHeight: 34, paddingHorizontal: spacing[2] },
  segmentActive: { backgroundColor: colors.card, shadowColor: '#0f172a', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segmentLabel: { fontSize: 13.5, lineHeight: 18, fontWeight: '500', color: '#3a3a3c' },
  segmentLabelActive: { fontWeight: '600', color: '#1d1d1f' },
  count: { alignItems: 'center', backgroundColor: 'rgba(60, 60, 67, 0.08)', borderRadius: radii.full, minWidth: 20, paddingHorizontal: 5, paddingVertical: 1.5 },
  countActive: { backgroundColor: colors.primary10 },
  countText: { fontVariant: ['tabular-nums'], fontWeight: '600' },
  filters: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: spacing[1.5], marginTop: spacing[3] },
  allFilter: { alignItems: 'center', backgroundColor: colors.card, borderColor: 'rgba(60, 60, 67, 0.12)', borderRadius: radii.full, borderWidth: 1, justifyContent: 'center', minHeight: 34, paddingHorizontal: 12 },
  colorFilter: { alignItems: 'center', backgroundColor: colors.card, borderColor: 'rgba(60, 60, 67, 0.12)', borderRadius: radii.full, borderWidth: 1, flexDirection: 'row', gap: 6, minHeight: 34, paddingHorizontal: 12 },
  filterActive: { backgroundColor: 'rgba(0, 122, 255, 0.11)', borderColor: colors.primary },
  filterLine: { borderRadius: radii.full, height: 6, width: 16 },
  filterDot: { borderRadius: radii.full, height: 10, width: 10 },
  list: { marginTop: spacing[4] },
});
