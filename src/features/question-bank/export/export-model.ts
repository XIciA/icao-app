import type { QuestionAnnotationEntry } from '../annotations/types';
import type { QuestionBankTextCard, QuestionBankTopic } from '../types';
import { SENTENCE_SCENARIOS, filterSentenceScenarios, sentenceScenario } from '../lib/sentence-scenarios';
export type ExportBrowseMode = 'level' | 'scene';
export type ExportRangeChoice = { id: string; label: string };
export type ExportSentence={level:string;card:QuestionBankTextCard;annotation?:QuestionAnnotationEntry;learned:boolean};
export type ExportOptions={browseMode?:ExportBrowseMode;scenes?:string[];levels:string[];filter:'all'|'learned'|'annotated';tagIds:string[];translation:boolean;chineseOnly?:boolean;highlights:boolean;tags:boolean;notes:boolean};
export const EXPORT_FILTER_LABELS: Record<ExportOptions['filter'], string> = {
  all: '全部句子',
  learned: '已学习句子',
  annotated: '有标注句子',
};
export function isAllExportRangeSelected(allIds: readonly string[], selectedIds: readonly string[]) {
  if (!allIds.length) return false;
  const active = new Set(selectedIds);
  return allIds.every(id => active.has(id));
}
export function toggleExportRangeChoice(allIds: readonly string[], selectedIds: readonly string[], targetId: string) {
  if (!allIds.length || !allIds.includes(targetId)) return [...allIds];
  const validSelected = allIds.filter(id => selectedIds.includes(id));
  if (validSelected.length === allIds.length) return [targetId];
  const next = validSelected.includes(targetId)
    ? validSelected.filter(id => id !== targetId)
    : [...validSelected, targetId];
  if (next.length === 0 || next.length === allIds.length) return [...allIds];
  const nextSet = new Set(next);
  return allIds.filter(id => nextSet.has(id));
}
export function exportRangeSummaryLabel(
  choices: readonly ExportRangeChoice[],
  selectedIds: readonly string[],
  browseMode: ExportBrowseMode = 'level',
) {
  const allLabel = browseMode === 'scene' ? '全部场景' : '全部等级';
  if (!choices.length) return allLabel;
  const allIds = choices.map(choice => choice.id);
  if (isAllExportRangeSelected(allIds, selectedIds)) return allLabel;
  return choices.filter(choice => selectedIds.includes(choice.id)).map(choice => choice.label).join('、') || allLabel;
}
export function exportFilterSummaryLabel(
  options: Pick<ExportOptions, 'filter' | 'tagIds'>,
  tagDefinitions: readonly { id: string; label: string }[] = [],
) {
  const base = EXPORT_FILTER_LABELS[options.filter];
  if (options.filter !== 'annotated' || !options.tagIds.length) return base;
  const labels = tagDefinitions.filter(tag => options.tagIds.includes(tag.id)).map(tag => tag.label);
  return labels.length ? `${base}（${labels.join('、')}）` : base;
}
/** Hydrating a topic must never widen the caller's exam scope. */
export function scopedExportCards(summary: QuestionBankTopic, topic: QuestionBankTopic) {
  const allowed = new Set(summary.scopeCardIds?.all ?? summary.cards.map(card => card.id));
  return topic.cards.filter((card): card is QuestionBankTextCard => allowed.has(card.id) && card.kind !== 'image' && !card.retired);
}
export function exportSceneChoices(rows: ExportSentence[]) {
  const available = new Set(rows.map(row => sentenceScenario(row.card.id)?.id));
  return SENTENCE_SCENARIOS.filter(scene => available.has(scene.id));
}
export function exportGroupTitle(row: ExportSentence, options: ExportOptions) {
  return options.browseMode === 'scene' ? sentenceScenario(row.card.id)?.name ?? '' : row.level;
}
export function selectedSentences(rows:ExportSentence[],options:ExportOptions) {
  const seen = new Set<string>();
  const scoped = options.browseMode === 'scene'
    ? filterSentenceScenarios(rows, options.scenes ?? [])
    : rows.filter(row => options.levels.includes(row.level));
  return scoped.filter(row=>{
    if (seen.has(row.card.id)) return false;
    seen.add(row.card.id);
    return options.filter==='all'||options.filter==='learned'&&row.learned||options.filter==='annotated'&&Boolean(row.annotation?.note.trim()||row.annotation?.highlights.length||row.annotation?.tagIds.length)&&(!options.tagIds.length||options.tagIds.some(id=>row.annotation?.tagIds.includes(id)));
  });
}
