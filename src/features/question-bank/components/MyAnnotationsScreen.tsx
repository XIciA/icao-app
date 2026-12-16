import { annotationBlockText } from '@/features/question-bank/annotations/text-block';
import { EmptyState as SharedEmptyState, InlineLoadingState } from '@/components/states/EmptyState';
import { studyDatasetIcons as bankIcons } from '@/features/profile/StudyBankIcon';
import { useFocusEffect, useRouter } from 'expo-router';
import { BookOpenText, ChevronRight, Highlighter, NotebookPen, Search, Tag as TagIcon, type LucideIcon } from '@/components/ui/icons';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AppText, Screen } from '@/components/ui';
import { colors, radii, spacing } from '@/theme';

import { getEmbeddedQuestionBanks } from '../data/repository';
import type { QuestionBankId } from '../types';
import { annotationHighlightBackgrounds, annotationToneColors } from '../annotations/colors';
import { getQuestionBankCardReference, getQuestionBankCardSource, questionBankCardTargetKey } from '../annotations/card-index';
import { sentenceWordRangeAt, tokenizeStudyText } from '../annotations/text';
import { useQuestionAnnotations } from '../annotations/use-question-annotations';
import type { AnnotationDefinition, AnnotationToneKey, QuestionAnnotationEntry } from '../annotations/types';
import { QuestionBankSwitcherHeader } from './QuestionBankSwitcherHeader';

type AnnotationSegment = 'tags' | 'highlights' | 'notes';
type BankFilter = QuestionBankId | 'all';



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
  const [colorFilter, setColorFilter] = useState<AnnotationToneKey[]>([]);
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
  const tagEntries = useMemo(() => bankEntries.filter((entry) => entry.tagIds.length > 0), [bankEntries]);
  const highlightEntries = useMemo(() => bankEntries.filter((entry) => entry.highlights.length > 0), [bankEntries]);
  const noteEntries = useMemo(() => bankEntries.filter((entry) => Boolean(entry.note.trim())), [bankEntries]);

  const visibleTagEntries = useMemo(() => selectedColors.size === 0 ? tagEntries : tagEntries.filter((entry) => entry.tagIds.some((id) => {
    const definition = tagDefinitionMap.get(id);
    return definition ? selectedColors.has(definition.color) : false;
  })), [selectedColors, tagDefinitionMap, tagEntries]);
  const visibleHighlightEntries = useMemo(() => selectedColors.size === 0 ? highlightEntries : highlightEntries.filter((entry) => entry.highlights.some((highlight) => {
    const definition = highlightDefinitionMap.get(highlight.colorId);
    return definition ? selectedColors.has(definition.color) : false;
  })), [highlightDefinitionMap, highlightEntries, selectedColors]);

  const colorOptions = useMemo(() => {
    if (segment === 'notes') return [];
    const definitions = segment === 'tags' ? annotations.tagDefinitions : annotations.highlightDefinitions;
    const labelsByColor = new Map<AnnotationToneKey, string[]>();
    definitions.forEach((definition) => {
      const labels = labelsByColor.get(definition.color) ?? [];
      if (!labels.includes(definition.label)) labels.push(definition.label);
      labelsByColor.set(definition.color, labels);
    });
    return (['green', 'yellow', 'red', 'blue'] as AnnotationToneKey[]).flatMap((tone) => {
      const labels = labelsByColor.get(tone);
      return labels?.length ? [{ tone, label: labels.join(' / ') }] : [];
    });
  }, [annotations.highlightDefinitions, annotations.tagDefinitions, segment]);

  function countForSegment(value: AnnotationSegment) {
    if (value === 'tags') return tagEntries.length;
    if (value === 'highlights') return highlightEntries.length;
    return noteEntries.length;
  }

  function chooseBank(value: BankFilter) {
    setBankId(value);
    setColorFilter([]);
  }

  function chooseSegment(value: AnnotationSegment) {
    setSegment(value);
    setColorFilter([]);
  }

  function toggleColor(value: AnnotationToneKey) {
    setColorFilter((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value]);
  }

  function openEntry(entry: QuestionAnnotationEntry) {
    if (!getQuestionBankCardReference(entry)) return;
    router.push({
      pathname: '/question-bank/[bankId]/study/[categoryId]/[topicId]',
      params: { bankId: entry.bankId, categoryId: entry.categoryId, topicId: entry.topicId, cardId: entry.cardId, returnTo: 'annotations' },
    });
  }

  const visibleEntries = segment === 'tags' ? visibleTagEntries : segment === 'highlights' ? visibleHighlightEntries : noteEntries;

  return (
    <Screen
      canvas={colors.grouped}
      contentStyle={styles.screen}
      header={<QuestionBankSwitcherHeader items={switcherItems} onBack={() => router.back()} onSelect={chooseBank} value={bankId} />}
    >
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.wrap}>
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
                const active = selectedColors.has(option.tone);
                return (
                  <Pressable accessibilityRole="button" accessibilityLabel={`筛选${option.label}`} accessibilityState={{ selected: active }} key={option.tone} onPress={() => toggleColor(option.tone)} style={[styles.colorFilter, active ? styles.filterActive : null]}>
                    <View style={[segment === 'highlights' ? styles.filterLine : styles.filterDot, { backgroundColor: annotationToneColors[option.tone] }]} />
                    <AppText color={active ? colors.primary : colors.foreground} variant="caption">{option.label}</AppText>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {!annotations.hydrated ? <InlineLoadingState label="正在加载我的标注…" /> : annotations.loadErrorMessage ? (
            <SharedEmptyState actionLabel="重试" description={annotations.loadErrorMessage} icon={Search} onAction={() => void annotations.refresh()} title="本机标注读取失败" tone="red" />
          ) : visibleEntries.length ? (
            <View style={styles.list}>
              {segment === 'tags' ? visibleTagEntries.map((entry, i) => <TagRow definitions={tagDefinitionMap} entry={entry} first={i === 0} key={questionBankCardTargetKey(entry)} onPress={() => openEntry(entry)} />) : null}
              {segment === 'highlights' ? visibleHighlightEntries.map((entry, i) => <HighlightRow colorFilter={selectedColors} definitions={highlightDefinitionMap} entry={entry} first={i === 0} key={questionBankCardTargetKey(entry)} onPress={() => openEntry(entry)} />) : null}
              {segment === 'notes' ? noteEntries.map((entry, i) => <NoteRow entry={entry} first={i === 0} key={questionBankCardTargetKey(entry)} onPress={() => openEntry(entry)} />) : null}
            </View>
          ) : <AnnotationEmptyState allBanks={bankId === 'all'} filtered={colorFilter.length > 0} onClearFilter={() => setColorFilter([])} segment={segment} />}
        </View>
      </ScrollView>
    </Screen>
  );
}

function TagRow({ definitions, entry, first, onPress }: { definitions: Map<string, AnnotationDefinition>; entry: QuestionAnnotationEntry; first: boolean; onPress: () => void }) {
  const reference = getQuestionBankCardReference(entry);
  const available = Boolean(reference);
  const tags = entry.tagIds.flatMap((id) => definitions.get(id) ? [definitions.get(id)!] : []);
  return (
    <Pressable accessibilityRole="button" disabled={!available} onPress={onPress} style={({ pressed }) => [styles.rowCard, pressed ? styles.pressed : null, !available ? styles.unavailable : null]}>
      {!first && <View style={styles.rowDivider} />}
      <View style={styles.rowCopy}>
        <AppText numberOfLines={2}>{getQuestionBankCardSource(entry)}</AppText>
        <AppText variant="micro">{reference?.bankTitle ?? '原题内容已更新或不可用'} · {tags.map((tag) => tag.label).join('、')}</AppText>
      </View>
      <View accessibilityLabel={`已添加${tags.length}个标签：${tags.map((tag) => tag.label).join('、')}`} style={styles.dotStack}>{tags.map((tag, index) => <View key={tag.id} style={[styles.stackDot, { backgroundColor: annotationToneColors[tag.color] }, index ? styles.stackDotOverlap : null]} />)}</View>
      {available ? <ChevronRight color="#c7c7cc" size={16} /> : null}
    </Pressable>
  );
}

function HighlightRow({ colorFilter, definitions, entry, first, onPress }: { colorFilter: Set<AnnotationToneKey>; definitions: Map<string, AnnotationDefinition>; entry: QuestionAnnotationEntry; first: boolean; onPress: () => void }) {
  const available = Boolean(getQuestionBankCardReference(entry));
  const visible = entry.highlights.filter((highlight) => {
    if (!colorFilter.size) return true;
    const definition = definitions.get(highlight.colorId);
    return definition ? colorFilter.has(definition.color) : false;
  });
  const firstHl = visible[0] ?? entry.highlights[0];
  const uniqueDefinitions = Array.from(new Map(visible.flatMap((highlight) => {
    const definition = definitions.get(highlight.colorId);
    return definition ? [[definition.id, definition] as const] : [];
  })).values());
  const reference = getQuestionBankCardReference(entry);
  const sourceText = annotationBlockText(reference?.card, firstHl.blockId);
  const sentenceRange = sentenceWordRangeAt(sourceText, firstHl.wordIndex);
  const shownIndexes = sentenceRange ? new Set(visible.filter((highlight) => highlight.blockId === firstHl.blockId && highlight.wordIndex >= sentenceRange.startWordIndex && highlight.wordIndex <= sentenceRange.endWordIndex).map((highlight) => highlight.wordIndex)) : new Set<number>();
  const otherCount = visible.filter((highlight) => !shownIndexes.has(highlight.wordIndex) || highlight.blockId !== firstHl.blockId).length;
  return (
    <Pressable accessibilityRole="button" disabled={!available} onPress={onPress} style={({ pressed }) => [styles.rowCard, pressed ? styles.pressed : null, !available ? styles.unavailable : null]}>
      {!first && <View style={styles.rowDivider} />}
      <View style={styles.dotStack}>{uniqueDefinitions.map((definition, index) => <View key={definition.id} style={[styles.stackDot, { backgroundColor: annotationToneColors[definition.color] }, index ? styles.stackDotOverlap : null]} />)}</View>
      <View style={styles.rowCopy}>
        <HighlightSentence definitions={definitions} fallback={firstHl.sentence || firstHl.quote || getQuestionBankCardSource(entry)} highlights={visible} sourceText={sourceText} target={firstHl} />
        <AppText style={styles.tabular} variant="micro">{reference?.card.taskTitle ?? '原题内容已更新或不可用'} · {uniqueDefinitions.map((item) => item.label).join('、')}{otherCount ? ` · 另有 ${otherCount} 处高亮` : ''}</AppText>
      </View>
      {available ? <ChevronRight color="#c7c7cc" size={16} /> : null}
    </Pressable>
  );
}

function HighlightSentence({ definitions, fallback, highlights, sourceText, target }: {
  definitions: Map<string, AnnotationDefinition>;
  fallback: string;
  highlights: QuestionAnnotationEntry['highlights'];
  sourceText: string;
  target: QuestionAnnotationEntry['highlights'][number];
}) {
  const range = sentenceWordRangeAt(sourceText, target.wordIndex);
  if (!range) return <AppText numberOfLines={3}>{fallback}</AppText>;
  const active = new Map(highlights.filter((highlight) => highlight.blockId === target.blockId).map((highlight) => [highlight.wordIndex, highlight]));
  const words = tokenizeStudyText(sourceText).filter((token) => !token.whitespace);
  const first = words.find((token) => token.wordIndex === range.startWordIndex);
  const last = words.find((token) => token.wordIndex === range.endWordIndex);
  if (!first || !last) return <AppText numberOfLines={3}>{fallback}</AppText>;
  const tokens = tokenizeStudyText(sourceText).filter((token) => token.start >= first.start && token.end <= last.end);
  const toneForWord = (wordIndex?: number) => {
    if (wordIndex === undefined) return undefined;
    const highlight = active.get(wordIndex);
    return highlight ? definitions.get(highlight.colorId)?.color ?? 'green' : undefined;
  };
  return (
    <AppText numberOfLines={3}>
      {tokens.map((token, index) => {
        if (token.whitespace) {
          const previousTone = toneForWord(tokens[index - 1]?.wordIndex);
          const nextTone = toneForWord(tokens[index + 1]?.wordIndex);
          const connectedTone = !token.text.includes('\n') && previousTone && previousTone === nextTone ? previousTone : undefined;
          return <Text key={`space-${index}`} style={connectedTone ? { backgroundColor: annotationHighlightBackgrounds[connectedTone] } : undefined}>{token.text}</Text>;
        }
        const highlight = active.get(token.wordIndex!);
        const tone = highlight ? definitions.get(highlight.colorId)?.color ?? 'green' : undefined;
        return <Text accessibilityLabel={highlight ? `高亮词：${token.text}` : undefined} key={`word-${token.wordIndex}`} style={tone ? { backgroundColor: annotationHighlightBackgrounds[tone] } : undefined}>{token.text}</Text>;
      })}
    </AppText>
  );
}

function NoteRow({ entry, first, onPress }: { entry: QuestionAnnotationEntry; first: boolean; onPress: () => void }) {
  const reference = getQuestionBankCardReference(entry);
  const available = Boolean(reference);
  return (
    <Pressable accessibilityRole="button" disabled={!available} onPress={onPress} style={({ pressed }) => [styles.rowCard, pressed ? styles.pressed : null, !available ? styles.unavailable : null]}>
      {!first && <View style={styles.rowDivider} />}
      <View style={styles.noteIcon}><NotebookPen color={colors.primary} size={16} /></View>
      <View style={styles.rowCopy}><AppText numberOfLines={3}>{entry.note}</AppText><AppText style={styles.tabular} variant="micro">{reference?.card.taskTitle ?? '原题内容已更新或不可用'} · {formatRelativeTime(entry.updatedAt)}</AppText></View>
      {available ? <ChevronRight color="#c7c7cc" size={16} /> : null}
    </Pressable>
  );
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
  wrap: { width: '100%', maxWidth: 680, alignSelf: 'center', flex: 1 },
  segmented: { width: '100%', maxWidth: 380, alignSelf: 'center', backgroundColor: 'rgba(118, 118, 128, 0.12)', borderRadius: 12, flexDirection: 'row', gap: 3, padding: 3 },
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
  list: { backgroundColor: colors.card, borderRadius: 20, marginTop: spacing[4], overflow: 'hidden' },
  rowCard: { alignItems: 'center', backgroundColor: colors.card, flexDirection: 'row', gap: spacing[3], minHeight: 72, padding: spacing[4] },
  rowDivider: { position: 'absolute', top: 0, left: 16, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(60, 60, 67, 0.12)' },
  rowCopy: { flex: 1, minWidth: 0, gap: spacing[1.5] },
  dotStack: { alignItems: 'center', flexDirection: 'row', paddingRight: 2 },
  stackDot: { borderColor: colors.card, borderRadius: radii.full, borderWidth: 2, height: 13, width: 13 },
  stackDotOverlap: { marginLeft: -5 },
  noteIcon: { alignItems: 'center', backgroundColor: colors.primary10, borderRadius: 8.5, height: 30, justifyContent: 'center', width: 30 },
  pressed: { backgroundColor: 'rgba(60, 60, 67, 0.05)' },
  unavailable: { opacity: 0.58 },
  tabular: { fontVariant: ['tabular-nums'] },
});
