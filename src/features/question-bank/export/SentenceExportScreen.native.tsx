import { useLocalBack } from '@/components/navigation/useLocalBack';
import { GUIDE_FLOWS } from '@/features/usage-guide/guide-flows';
import { GuideAnchor, useGuide, useGuideAvailability, useGuideConfirmation } from '@/features/usage-guide/GuideBindings';
import { generateSentencesPdf } from './pdf-generator';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Switch } from '@/components/ui/Switch';
import { Check, ChevronRight, ListChecks, Tags } from '@/components/ui/icons';
import { AppText, Button, Screen } from '@/components/ui';
import { TopBar } from '@/components/navigation/TopBar';
import { RecordIcon } from '@/components/visual/ServiceIcon';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, motion, spacing } from '@/theme';
import { captureLearningWriteContext, assertLearningWriteContext } from '@/features/sync/learning-sync.native';
import { questionBankRepository } from '../data/repository.native';
import { contentReleaseOf } from '../data/content-version.native';
import { readAnnotationStore } from '../annotations/annotation-store.native';
import { questionBankCardTargetKey } from '../annotations/card-index.native';
import type { QuestionBankAnnotationStore } from '../annotations/types';
import { sqliteLearningStore } from '../platform/learning-store.native';
import type { QuestionBankDataset } from '../types';
import {
  EXPORT_FILTER_LABELS,
  exportFilterSummaryLabel,
  exportGroupTitle,
  exportRangeSummaryLabel,
  exportSceneChoices,
  isAllExportRangeSelected,
  scopedExportCards,
  selectedSentences,
  toggleExportRangeChoice,
  type ExportBrowseMode,
  type ExportOptions,
  type ExportRangeChoice,
  type ExportSentence,
} from './export-model';
import { exportFontBytes, storePdf, previewPdf, sharePdf, releasePdf } from './pdf-platform';
import { annotationToneColors } from '../annotations/colors';
import { SENTENCE_SCENARIOS } from '../lib/sentence-scenarios';

const defaults: ExportOptions = { levels: [], filter: 'all', tagIds: [], translation: true, highlights: true, tags: true, notes: true };
const filterOrder: readonly ExportOptions['filter'][] = ['all', 'learned', 'annotated'];
const filterLabels = filterOrder.map(filter => EXPORT_FILTER_LABELS[filter]);
const languages = ['中英对照', '仅中文', '仅英文'];

export function SentenceExportScreen({ dataset, onBack, initialBrowseMode = 'level' }: {
  dataset: QuestionBankDataset;
  onBack: () => void;
  initialBrowseMode?: ExportBrowseMode;
}) {
  const insets = useSafeAreaInsets();
  const [separateAnnotations, setSeparateAnnotations] = useState(false);
  const beforeTags = useRef<ExportOptions['filter']>('all');
  const guide = useGuide();
  const offer = guide?.offer;
  useEffect(() => {
    offer?.('export', (GUIDE_FLOWS.export ?? []).filter(step => step.id !== 'export-open').map(step => step.id));
  }, [offer]);
  const [data, setData] = useState<{ rows: ExportSentence[]; annotations: QuestionBankAnnotationStore }>();
  const [attempt, setAttempt] = useState(0);
  const [options, setOptions] = useState<ExportOptions>({
    ...defaults,
    browseMode: initialBrowseMode,
    scenes: SENTENCE_SCENARIOS.map(scene => scene.id),
    levels: dataset.categories.map(category => category.name),
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [output, setOutput] = useState<{ uri: string; pages: number; count: number; size: number; samples: ExportSentence[] }>();
  const [longWait, setLongWait] = useState(false);
  useEffect(() => {
    setLongWait(false);
    if (!busy || output) return;
    const timer = setTimeout(() => setLongWait(true), 10_000);
    return () => clearTimeout(timer);
  }, [busy, output]);
  const outputUri = useRef<string | undefined>(undefined);
  const active = useRef(true);
  const context = useRef(captureLearningWriteContext()).current;
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (outputUri.current) releasePdf(outputUri.current);
    };
  }, []);
  useEffect(() => {
    let current = true;
    setError('');
    setData(undefined);
    void (async () => {
      const annotations = await readAnnotationStore();
      const rows: ExportSentence[] = [];
      for (const category of dataset.categories) {
        for (const summary of category.topics) {
          // Export has no membership gate. Source content retains the existing access policy.
          const topic = summary.access?.availableCardCount === 0
            ? summary
            : await questionBankRepository.getTopic('sentences900', category.id, summary.id, contentReleaseOf(dataset)) ?? summary;
          const states = await sqliteLearningStore.getTopicStates(topic);
          for (const card of scopedExportCards(summary, topic)) {
            rows.push({
              level: category.name,
              card,
              learned: Boolean(states[card.id]?.visited),
              annotation: annotations.entries[questionBankCardTargetKey({
                bankId: 'sentences900',
                categoryId: category.id,
                topicId: topic.id,
                cardId: card.id,
              })],
            });
          }
        }
      }
      assertLearningWriteContext(context);
      if (current) setData({ rows, annotations });
    })().catch(() => {
      if (current) setError('资料读取失败，已有记录未被修改，请重试。');
    });
    return () => { current = false; };
  }, [attempt, context, dataset]);

  const generating = useRef(false);
  const generationAbort = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => generationAbort.current?.abort(), []);

  const count = data ? selectedSentences(data.rows, options).length : 0;
  const sceneMode = options.browseMode === 'scene';
  const choices: ExportRangeChoice[] = sceneMode
    ? (data ? exportSceneChoices(data.rows).map(scene => ({ id: scene.id, label: scene.name })) : [])
    : (data
      ? dataset.categories.filter(category => data.rows.some(row => row.level === category.name))
      : dataset.categories
    ).map(category => ({ id: category.name, label: category.name }));
  const allChoiceIds = choices.map(choice => choice.id);
  const selectedIds = sceneMode ? options.scenes ?? [] : options.levels;
  const allRangeSelected = isAllExportRangeSelected(allChoiceIds, selectedIds);
  const rangeLabel = exportRangeSummaryLabel(choices, selectedIds, sceneMode ? 'scene' : 'level');
  const hasRange = choices.some(choice => selectedIds.includes(choice.id));

  useGuideConfirmation('export-levels', !!data && hasRange);
  useGuideConfirmation('export-scope', !!data && count > 0);
  useGuideAvailability(
    'export',
    error
      ? '导出暂未成功，请在页面重试，也可以跳过教学。已有学习记录会保留。'
      : data && !count
        ? '当前条件没有可导出的句子，请调整范围或筛选，也可以跳过教学。'
        : undefined,
  );

  function setRange(ids: string[]) {
    setOptions(current => ({ ...current, [sceneMode ? 'scenes' : 'levels']: ids }));
  }
  function selectAllRange() {
    if (!allChoiceIds.length) return;
    setRange(allChoiceIds);
  }
  function toggleRange(id: string) {
    setRange(toggleExportRangeChoice(allChoiceIds, selectedIds, id));
  }
  function chooseFilter(filter: ExportOptions['filter']) {
    beforeTags.current = filter;
    setOptions(current => ({ ...current, filter, tagIds: [] }));
    guide?.event('export-scope');
  }
  function chooseTags(id?: string) {
    if (!options.tagIds.length) beforeTags.current = options.filter;
    const tagIds = !id
      ? []
      : options.tagIds.includes(id)
        ? options.tagIds.filter(tag => tag !== id)
        : [...options.tagIds, id];
    setOptions(current => ({ ...current, tagIds, filter: tagIds.length ? 'annotated' : beforeTags.current }));
  }
  function cancelGeneration() {
    const controller = generationAbort.current;
    if (!controller || !generating.current) return;
    controller.abort();
    generationAbort.current = undefined;
    generating.current = false;
    setBusy(false);
    setError('');
  }
  async function generate() {
    if (!data || !count || busy || generating.current) return;
    const controller = new AbortController();
    generationAbort.current = controller;
    generating.current = true;
    setBusy(true);
    setError('');
    const current = () => active.current && !controller.signal.aborted && generationAbort.current === controller;
    try {
      assertLearningWriteContext(context);
      const font = await exportFontBytes();
      if (!current()) return;
      const result = await generateSentencesPdf(data.rows, options, data.annotations, font, new Date(), { signal: controller.signal });
      if (!current()) return;
      assertLearningWriteContext(context);
      const uri = await storePdf(result.bytes);
      if (!current()) { releasePdf(uri); return; }
      try { assertLearningWriteContext(context); } catch (cause) { releasePdf(uri); throw cause; }
      outputUri.current = uri;
      const groups = new Set<string>();
      const samples = selectedSentences(data.rows, options).filter(row => {
        const group = exportGroupTitle(row, options);
        if (groups.has(group)) return false;
        groups.add(group);
        return true;
      });
      setOutput({ uri, pages: result.pageCount, count: result.sentenceCount, size: result.bytes.byteLength, samples });
      guide?.event('export-generate');
    } catch {
      if (current()) setError('PDF 生成失败，请重试。学习笔记和进度不会受到影响。');
    } finally {
      if (generationAbort.current === controller) {
        generating.current = false;
        if (active.current) setBusy(false);
      }
    }
  }
  async function open(action: () => Promise<void>, message: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      assertLearningWriteContext(context);
      await action();
    } catch {
      if (active.current) setError(message);
    } finally {
      if (active.current) setBusy(false);
    }
  }
  const back = useLocalBack(true, () => {
    if (generating.current) cancelGeneration();
    else if (busy) return;
    if (output) {
      setError('');
      releasePdf(output.uri);
      outputUri.current = undefined;
      setOutput(undefined);
    } else {
      onBack();
    }
  });

  const tagDefinitions = data?.annotations.tagDefinitions ?? [];
  const tagLabels = tagDefinitions.filter(tag => options.tagIds.includes(tag.id)).map(tag => tag.label).join('、') || '全部';
  const filterIndex = Math.max(0, filterOrder.indexOf(options.filter));
  const filterSummary = exportFilterSummaryLabel(options, tagDefinitions);
  const mode = options.chineseOnly ? 1 : options.translation ? 0 : 2;
  const splitAnnotations = separateAnnotations || options.chineseOnly || options.highlights !== options.tags;

  return (
    <Screen
      scroll
      canvas="#f2f2f7"
      header={<TopBar title={output ? '900 句 · PDF 预览' : '导出 PDF 设置'} onBack={back} />}
    >
      <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 36) }]}>
        {error ? (
          <View style={styles.section}>
            <AppText color={colors.destructive}>{error}</AppText>
            {!data ? <Button onPress={() => setAttempt(v => v + 1)}>重新读取</Button> : null}
          </View>
        ) : null}
        {output ? (
          <>
            <View style={styles.section}>
              <GuideAnchor id="export-result" />
              <AppText variant="sectionTitle">PDF 已生成</AppText>
              <AppText style={[styles.caption, styles.tabular]}>
                {output.count} 句 · {output.pages} 页 · A4 · {output.size < 1024 * 1024 ? Math.ceil(output.size / 1024) + ' KB' : (output.size / 1024 / 1024).toFixed(1) + ' MB'}
              </AppText>
              <Button disabled={busy} style={styles.generate} onPress={() => void open(() => previewPdf(output.uri), 'PDF 预览未能打开，请重试或选择保存。')}>
                预览 PDF
              </Button>
              <Button disabled={busy} variant="secondary" onPress={() => void open(() => sharePdf(output.uri), '未能打开保存或分享，请重试。')}>
                保存或分享 PDF
              </Button>
            </View>
            <AppText style={styles.heading}>文档预览</AppText>
            <View style={styles.section}>
              <AppText variant="cardTitle">听你五个 · 航空英语 900 句</AppText>
              <AppText style={styles.caption}>{languages[mode]} · 每组首句</AppText>
              {output.samples.map(row => (
                <View style={styles.sample} key={row.card.id}>
                  <AppText style={styles.level}>{exportGroupTitle(row, options)}</AppText>
                  {!options.chineseOnly && <AppText style={styles.english}>{row.card.audioText}</AppText>}
                  {options.translation && (row.card.audioTextZh || options.chineseOnly) && (
                    <AppText style={options.chineseOnly ? styles.english : styles.translated}>
                      {row.card.audioTextZh?.trim() || '暂无中文翻译'}
                    </AppText>
                  )}
                </View>
              ))}
            </View>
          </>
        ) : (
          <>
            <View style={styles.summaryCard}>
              <View style={styles.summaryCopy}>
                <AppText style={styles.widgetTitle}>导出摘要</AppText>
                <AppText numberOfLines={2} style={styles.summaryScope}>{rangeLabel}</AppText>
                <AppText numberOfLines={2} style={styles.summaryMeta}>{filterSummary} · {languages[mode]}</AppText>
              </View>
              <View
                accessible={Boolean(data)}
                accessibilityLabel={data ? `预计导出 ${count} 句` : undefined}
                style={styles.summaryMetric}
              >
                {data ? (
                  <>
                    <View style={styles.summaryFigure}>
                      <AppText style={[styles.summaryCount, count === 0 && styles.summaryCountEmpty]}>{count}</AppText>
                      <AppText style={styles.summaryUnit}>句</AppText>
                    </View>
                    <AppText style={styles.summaryHint}>预计导出</AppText>
                  </>
                ) : error ? (
                  <AppText style={styles.summaryHint}>—</AppText>
                ) : (
                  <ActivityIndicator size="small" color="#8e8e93" />
                )}
              </View>
            </View>

            <AppText style={styles.heading}>导出范围</AppText>
            <View style={styles.card}>
              <View style={styles.rangeGroup}>
                <GuideAnchor id="export-levels" />
                <View style={styles.cardHeader}>
                  <RecordIcon icon={ListChecks} color="#007aff" />
                  <AppText style={[styles.label, styles.copy]}>{sceneMode ? '按场景选择' : '按等级选择'}</AppText>
                  <AppText numberOfLines={1} style={styles.tail}>{rangeLabel}</AppText>
                </View>
                <View style={styles.chips}>
                  <FilterChip
                    label="全部"
                    selected={allRangeSelected}
                    disabled={busy || !data}
                    accessibilityLabel={sceneMode ? '全部场景' : '全部等级'}
                    onPress={selectAllRange}
                  />
                  {choices.map(choice => (
                    <FilterChip
                      key={choice.id}
                      label={choice.label}
                      selected={!allRangeSelected && selectedIds.includes(choice.id)}
                      disabled={busy || !data}
                      accessibilityLabel={choice.label}
                      onPress={() => toggleRange(choice.id)}
                    />
                  ))}
                </View>
              </View>
              <View style={styles.groupDivider} />
              <View style={styles.group}>
                <GuideAnchor id="export-scope" />
                <AppText style={styles.caption}>句子筛选</AppText>
                <Choice labels={filterLabels} selected={filterIndex} disabled={busy} choose={index => chooseFilter(filterOrder[index])} />
              </View>
            </View>

            {!!tagDefinitions.length && (
              <View style={styles.card}>
                <View style={styles.cardHeader}>
                  <RecordIcon icon={Tags} color="#b77610" />
                  <AppText style={[styles.label, styles.copy]}>按标签筛选</AppText>
                  <AppText numberOfLines={1} style={styles.tail}>{options.tagIds.length ? tagLabels : '全部'}</AppText>
                </View>
                <View style={styles.chips}>
                  <FilterChip
                    label="全部"
                    selected={!options.tagIds.length}
                    disabled={busy}
                    accessibilityLabel="全部标签"
                    onPress={() => chooseTags()}
                  />
                  {tagDefinitions.map(tag => (
                    <FilterChip
                      key={tag.id}
                      label={tag.label}
                      selected={options.tagIds.includes(tag.id)}
                      disabled={busy}
                      color={annotationToneColors[tag.color]}
                      accessibilityLabel={'按「' + tag.label + '」标签筛选'}
                      onPress={() => chooseTags(tag.id)}
                    />
                  ))}
                </View>
              </View>
            )}

            <AppText style={styles.heading}>分组与排版</AppText>
            <View style={styles.card}>
              <View style={styles.group}>
                <AppText style={styles.caption}>分组方式</AppText>
                <Choice
                  labels={['按等级', '按场景']}
                  selected={sceneMode ? 1 : 0}
                  disabled={busy}
                  choose={index => setOptions(current => ({ ...current, browseMode: index ? 'scene' : 'level' }))}
                />
              </View>
              <View style={styles.groupDivider} />
              <View style={styles.group}>
                <GuideAnchor id="export-translation" />
                <AppText style={styles.caption}>排版语言</AppText>
                <Choice
                  labels={languages}
                  selected={mode}
                  disabled={busy}
                  choose={index => {
                    setOptions(current => ({ ...current, chineseOnly: index === 1, translation: index !== 2 }));
                    guide?.event('export-translation');
                  }}
                />
              </View>
            </View>

            <AppText style={styles.heading}>附带个人标注</AppText>
            <View style={styles.list}>
              <GuideAnchor id="export-personal" />
              <View style={styles.listRow}>
                <AppText style={[styles.copy, styles.label]}>包含我的笔记</AppText>
                <Switch
                  accessibilityLabel="包含我的笔记"
                  disabled={busy}
                  value={options.notes}
                  onValueChange={notes => setOptions(current => ({ ...current, notes }))}
                />
              </View>
              <View style={styles.divider} />
              {splitAnnotations ? (
                <>
                  <View style={styles.listRow}>
                    <AppText style={[styles.copy, styles.label, options.chineseOnly && styles.muted]}>包含高亮</AppText>
                    <Switch
                      accessibilityLabel="包含高亮"
                      disabled={busy || options.chineseOnly}
                      value={!options.chineseOnly && options.highlights}
                      onValueChange={highlights => setOptions(current => ({ ...current, highlights }))}
                    />
                  </View>
                  <View style={styles.divider} />
                  <View style={styles.listRow}>
                    <AppText style={[styles.copy, styles.label]}>包含标签</AppText>
                    <Switch
                      accessibilityLabel="包含标签"
                      disabled={busy}
                      value={options.tags}
                      onValueChange={tags => setOptions(current => ({ ...current, tags }))}
                    />
                  </View>
                </>
              ) : (
                <View style={styles.listRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="分别设置高亮与标签"
                    hitSlop={8}
                    disabled={busy}
                    style={[styles.filterAction, styles.copy]}
                    onPress={() => setSeparateAnnotations(true)}
                  >
                    <AppText style={styles.label}>包含高亮与标签</AppText>
                    <ChevronRight size={14} color="#c7c7cc" />
                  </Pressable>
                  <Switch
                    accessibilityLabel="包含高亮与标签"
                    disabled={busy}
                    value={options.tags}
                    onValueChange={value => setOptions(current => ({ ...current, highlights: value, tags: value }))}
                  />
                </View>
              )}
            </View>
          </>
        )}

        {!output && (
          <View style={styles.footer}>
            <GuideAnchor id="export-generate" />
            {busy ? (
              <View style={styles.exportProgress}>
                <View style={styles.exportStatus}>
                  <ActivityIndicator accessible accessibilityRole="progressbar" accessibilityLabel="导出进度" size="small" color={colors.primary} />
                  <AppText accessibilityLiveRegion="polite" style={styles.exportCopy} variant="caption">
                    {longWait ? '导出时间可能稍长，请稍等' : '正在导出，请稍等'}
                  </AppText>
                </View>
                <Button variant="ghost" onPress={cancelGeneration}>取消导出</Button>
              </View>
            ) : (
              <>
                {data && count === 0 ? (
                  <AppText style={styles.footerHint}>没有符合条件的句子，请调整范围或筛选。</AppText>
                ) : data ? (
                  <AppText numberOfLines={2} style={[styles.footerSummary, styles.tabular]}>
                    预计导出 {count} 句 · {rangeLabel}
                  </AppText>
                ) : null}
                <Button
                  disabled={!data || !count}
                  accessibilityHint={data ? `预计导出 ${count} 句` : undefined}
                  onPress={() => void generate()}
                  style={styles.generate}
                >
                  生成 PDF 文档
                </Button>
              </>
            )}
          </View>
        )}
      </View>
    </Screen>
  );
}

function Choice({ labels, selected, choose, disabled }: {
  labels: string[];
  selected: number;
  choose: (index: number) => void;
  disabled: boolean;
}) {
  return (
    <View accessibilityRole="radiogroup" style={styles.choices}>
      {labels.map((label, index) => (
        <Pressable
          key={label}
          accessibilityRole="radio"
          disabled={disabled}
          accessibilityState={{ checked: selected === index }}
          style={[styles.choice, selected === index && styles.checked]}
          onPress={() => choose(index)}
        >
          <AppText style={[styles.choiceText, selected === index && styles.choiceTextSelected]}>{label}</AppText>
        </Pressable>
      ))}
    </View>
  );
}

function FilterChip({ label, selected, disabled, color, accessibilityLabel, onPress }: {
  label: string;
  selected: boolean;
  disabled: boolean;
  color?: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      hitSlop={4}
      style={({ pressed }) => [
        styles.chip,
        selected && styles.chipSelected,
        pressed && !disabled && styles.chipPressed,
        disabled && styles.chipDisabled,
      ]}
      onPress={onPress}
    >
      {color ? <View style={[styles.dot, { backgroundColor: color }]} /> : null}
      <AppText style={[styles.chipLabel, selected && styles.chipLabelSelected]}>{label}</AppText>
      {selected ? <Check color="#007aff" size={13} strokeWidth={2.2} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%', maxWidth: 660, alignSelf: 'center', paddingTop: 8, gap: 16 },
  filterAction: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  muted: { color: '#8e8e93' },
  tabular: { fontVariant: ['tabular-nums'] },
  section: {
    boxShadow: '0 1px 2px rgba(15,23,42,.03), 0 6px 20px rgba(15,23,42,.024)',
    gap: 14,
    padding: 18,
    borderRadius: 22,
    backgroundColor: '#fff',
  },
  summaryCard: {
    boxShadow: '0 1px 2px rgba(15,23,42,.03), 0 6px 20px rgba(15,23,42,.024)',
    backgroundColor: '#fff',
    borderRadius: 22,
    paddingHorizontal: 18,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  summaryCopy: { flex: 1, gap: 3 },
  widgetTitle: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: '#6e6e73', letterSpacing: -0.1 },
  summaryScope: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: '#1d1d1f', letterSpacing: -0.2 },
  summaryMeta: { fontSize: 12.5, lineHeight: 17, color: '#6e6e73' },
  summaryMetric: { alignItems: 'flex-end', justifyContent: 'center', minWidth: 72 },
  summaryFigure: { flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  summaryCount: { fontSize: 28, lineHeight: 32, fontWeight: '700', letterSpacing: -0.6, color: '#1d1d1f', fontVariant: ['tabular-nums'] },
  summaryCountEmpty: { color: '#8e8e93' },
  summaryUnit: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: '#6e6e73', marginBottom: 3 },
  summaryHint: { fontSize: 11.5, lineHeight: 15, fontWeight: '500', color: '#8e8e93', marginTop: 1 },
  sample: { paddingTop: 14, gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(60,60,67,.1)' },
  level: { alignSelf: 'flex-start', fontWeight: '600', fontSize: 12.5, lineHeight: 18, backgroundColor: 'rgba(0,122,255,.10)', color: '#0066d6', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 12 },
  english: { fontSize: 15.5, lineHeight: 24.5 },
  translated: { fontSize: 13.5, lineHeight: 20.5, color: '#6e6e73' },
  list: { boxShadow: '0 1px 2px rgba(15,23,42,.03), 0 6px 20px rgba(15,23,42,.022)', backgroundColor: '#fff', borderRadius: 20, overflow: 'hidden' },
  card: { boxShadow: '0 1px 2px rgba(15,23,42,.03), 0 6px 20px rgba(15,23,42,.024)', backgroundColor: '#fff', borderRadius: 22, padding: 18, gap: 14 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rangeGroup: { gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    maxWidth: '100%',
    minHeight: 34,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#f5f5f7',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  chipSelected: { backgroundColor: 'rgba(0,122,255,.10)', borderColor: 'rgba(0,122,255,.36)' },
  chipPressed: { opacity: 0.78, transform: [{ scale: motion.pressScale }] },
  chipDisabled: { opacity: 0.5 },
  chipLabel: { fontSize: 13.5, lineHeight: 18, fontWeight: '500', color: '#1d1d1f', flexShrink: 1 },
  chipLabelSelected: { fontWeight: '600', color: '#007aff' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 15, paddingVertical: 12 },
  heading: { marginTop: 4, marginBottom: -8, paddingHorizontal: 14, color: '#6e6e73', fontSize: 13, lineHeight: 18, fontWeight: '500', letterSpacing: 0.065 },
  caption: { color: '#6e6e73', fontSize: 13, lineHeight: 18, fontWeight: '500' },
  copy: { flex: 1, gap: 2 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(60,60,67,.12)', marginHorizontal: 15 },
  label: { fontSize: 15.5, lineHeight: 21, fontWeight: '500', letterSpacing: -0.18 },
  tail: { fontSize: 13.5, color: '#8e8e93', maxWidth: '46%', textAlign: 'right' },
  group: { gap: 8 },
  groupDivider: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(60,60,67,.12)' },
  choices: { gap: 2, flexDirection: 'row', backgroundColor: 'rgba(118,118,128,.12)', borderRadius: 12, padding: 3 },
  choice: { flex: 1, minHeight: 33, borderRadius: 9, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 6 },
  choiceText: { fontSize: 13.5, fontWeight: '500', lineHeight: 19, color: '#3a3a3c' },
  choiceTextSelected: { fontWeight: '600', color: '#1d1d1f' },
  checked: { backgroundColor: '#fff', boxShadow: '0 1px 3px rgba(15,23,42,.08), 0 0.5px 1px rgba(15,23,42,.06)' },
  footer: { gap: 10, paddingTop: 2 },
  footerSummary: { textAlign: 'center', fontSize: 12.5, lineHeight: 18, fontWeight: '500', color: '#6e6e73', paddingHorizontal: 8 },
  footerHint: { textAlign: 'center', fontSize: 13, lineHeight: 18, fontWeight: '500', color: '#6e6e73', paddingHorizontal: 8 },
  generate: { minHeight: 48, borderRadius: 14 },
  exportStatus: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  exportCopy: { flexShrink: 1 },
  exportProgress: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, gap: spacing[2] },
});
