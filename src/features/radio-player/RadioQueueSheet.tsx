import { useSentenceBrowseMode } from '@/features/question-bank/lib/use-sentence-browse-mode';
import { SENTENCE_SCENARIOS, sentenceScenario } from '@/features/question-bank/lib/sentence-scenarios';
import { QuestionBankCategoryIcon } from '@/features/question-bank/components/QuestionBankCategoryIcon';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText, BottomSheet, Button } from '@/components/ui';
import { Check, ChevronDown, ChevronRight, Headphones, Highlighter, NotebookPen, Play, Funnel, SlidersHorizontal, Tag, X } from '@/components/ui/icons';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { useQuestionAnnotations } from '@/features/question-bank/annotations/use-question-annotations';
import { annotationToneColors } from '@/features/question-bank/annotations/colors';
import { formatAudioTime } from '@/features/question-bank/components/AudioTimeline';
import { Artwork } from '@/components/visual/Artwork';
import { findLine, readerUnits } from '../discovery-next/timeline';
import { RadioArtwork } from './RadioArtwork';
import { playbackModes, radioPresentation } from './presentation';
import { colors, radii, spacing } from '@/theme';
import { emptyRadioQueueFilter, hasRadioQueueFilter, radioDirectory, radioTrackIdentity, type RadioQueueFilter } from './queue-filter';
import type { RadioPlayerContextValue, RadioTrack } from './types';

const quickFilters = [
  { key: 'all', label: '全部' },
  { key: 'tags', label: '标签' },
  { key: 'highlights', label: '高亮' },
  { key: 'notes', label: '笔记' },
] as const;

type Row = { key: string; title: string; depth: number; tracks: RadioTrack[]; expandable?: boolean; count?: string; sceneId?: string };
type Props = { radio: RadioPlayerContextValue; visible: boolean; onClose: () => void };
export function RadioQueueSheet(props: Props) {
  if (props.radio.currentCatalog?.seriesKind) return props.visible
    ? <SeriesQueue key={props.radio.currentCatalog.bankId} {...props}/> : null;
  return <BankQueue {...props}/>;
}

type SeriesRow = { key: string; track: RadioTrack; start?: number; title: string };
function SeriesQueue({ radio, onClose }: Props) {
  const { height } = useAppViewportDimensions();
  const catalog = radio.currentCatalog!;
  const read = catalog.seriesKind === 'read';
  const [expanded, setExpanded] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const selected = useMemo(() => expanded ? catalog.tracks.find(item => item.id === expanded) : undefined, [catalog, expanded]);
  const selectedLines = selected?.series?.lines;
  const units = useMemo(() => selectedLines ? readerUnits(selectedLines, read).units : [], [selectedLines, read]);
  const current = radio.currentTrack?.id;
  const currentUnit = current && current === expanded && units.length
    ? current + ':' + units[findLine(units, radio.position)].first : undefined;
  const resolve = radio.resolveSeriesTrack;
  useEffect(() => {
    if (!selected || selected.series?.lines || !resolve) return;
    let active = true;
    setFailed(undefined);
    void resolve(selected).catch(() => { if (active) setFailed(selected.id); });
    return () => { active = false; };
  }, [resolve, selected]);
  const rows = useMemo(() => {
    const result: SeriesRow[] = [];
    for (const track of catalog.tracks) {
      result.push({ key: track.id, track, title: track.title });
      const lines = track.series?.lines;
      if (!lines || expanded !== track.id) continue;
      units.forEach(({ first, start }, i) => {
        const lead = lines[first];
        const title = read ? lead.heading || lead.en : [lead.who, lead.en].filter(Boolean).join(' · ');
        result.push({ key: track.id + ':' + first, track, start,
          title: `第 ${i + 1} ${read ? '段' : '句'} · ${title}` });
      });
    }
    return result;
  }, [catalog, expanded, read, units]);
  const actions = useRef({ radio, onClose });
  actions.current = { radio, onClose };
  const play = useCallback((track: RadioTrack, start = 0) => {
    const { radio, onClose } = actions.current;
    if (track.id === radio.currentTrack?.id && radio.playing && !radio.waitingForNext && !radio.loading && !radio.error) {
      void radio.seek(start);
    } else radio.selectTrack(track.id, true, start);
    onClose();
  }, []);
  return <BottomSheet accessibilityLabel="播放队列" visible onClose={onClose} scrollable={false}>
    <View style={{ height: Math.min(height * 0.78, 650) }}>
      <View style={styles.header}><AppText variant="sectionTitle">播放队列</AppText></View>
      <View style={styles.overview}><AppText style={styles.summary}>{catalog.title} · {catalog.tracks.length} {read ? '篇' : '条'} · {playbackModes[radio.mode]}</AppText></View>
      <SeriesDirectory rows={rows} current={current} currentUnit={currentUnit} expanded={expanded}
        setExpanded={setExpanded} failed={failed} play={play}/>
    </View>
  </BottomSheet>;
}

// Keep the virtualized directory independent of 250 ms transport ticks. On
// opening, locate the playing item. Expanding it locates its current unit once,
// so that users may then browse elsewhere without getting pulled back.
const SeriesDirectory = memo(function SeriesDirectory({ rows, current, currentUnit, expanded, setExpanded, failed, play }: {
  rows: SeriesRow[]; current?: string; currentUnit?: string; expanded?: string; failed?: string;
  setExpanded: (id?: string) => void; play: (track: RadioTrack, start?: number) => void;
}) {
  const list = useRef<FlatList<SeriesRow>>(null);
  const canLocate = !!current && (!expanded || (expanded === current && !!currentUnit));
  const focus = useRef(0);
  focus.current = canLocate ? rows.findIndex(item => item.key === (currentUnit ?? current)) : -1;
  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const target = useRef<{ index: number; attempts: number } | undefined>(undefined);
  const cancel = useCallback(() => {
    target.current = undefined;
    clearTimeout(retry.current);
  }, []);
  const jump = useCallback(() => {
    const pending = target.current;
    if (pending) list.current?.scrollToIndex({ index: pending.index, animated: false, viewPosition: 0.33 });
  }, []);
  useEffect(() => {
    const index = focus.current;
    if (index < 2) return;
    target.current = { index, attempts: 0 };
    const frame = requestAnimationFrame(jump);
    return () => { cancelAnimationFrame(frame); cancel(); };
  }, [current, expanded, canLocate, jump, cancel]);
  return <FlatList<SeriesRow> ref={list} data={rows} keyExtractor={item => item.key}
        style={[styles.list, styles.directory]} initialNumToRender={12}
        onScrollBeginDrag={cancel}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          const pending = target.current;
          if (!pending || pending.index !== index || pending.attempts++ >= 3) return;
          // Titles can wrap. Estimate first, then refine once offscreen rows are measured.
          list.current?.scrollToOffset({ offset: Math.max(0, index - 2) * (averageItemLength || 72), animated: false });
          retry.current = setTimeout(jump, 90);
        }}
        renderItem={({ item, index }) => {
          const { track, title, start } = item;
          const open = track.id === expanded;
          const selected = item.key === current || item.key === currentUnit;
          return <View style={[styles.row, selected && styles.current]}>
            {index > 0 && <View style={styles.divider}/>}
            {start === undefined ? <>
              <Pressable accessibilityRole="button" accessibilityLabel={`${open ? '收起' : '展开'}${title}`}
                accessibilityState={{ expanded: open, selected }} style={[styles.rowMain, { paddingLeft: 14 }]}
                onPress={() => setExpanded(open ? undefined : track.id)}>
                <RadioArtwork track={track} radius={11} style={styles.thumb}/>
                <View style={styles.grow}>
                  <AppText variant="cardTitle" numberOfLines={2} color={selected ? colors.primary : colors.foreground}>{title}</AppText>
                  {open && failed === track.id ? <AppText variant="caption">加载失败，收起后重试</AppText>
                    : open && !track.series?.lines ? <ActivityIndicator color={colors.primary}/>
                    : <AppText variant="caption">{track.durationSeconds > 0 ? formatAudioTime(track.durationSeconds) : track.bankTitle}</AppText>}
                </View>
                {open ? <ChevronDown size={18} color={colors.mutedForeground}/> : <ChevronRight size={18} color={colors.mutedForeground}/>}
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={`从${title}开始播放`} style={styles.iconButton} onPress={() => play(track)}>
                <Play size={19} color={colors.primary}/>
              </Pressable>
            </> : <Pressable accessibilityRole="button" accessibilityLabel={`播放 ${title}`} accessibilityState={{ selected }}
              onPress={() => play(track, start)} style={[styles.rowMain, { paddingLeft: 16 }]}>
              <AppText variant="caption">{formatAudioTime(start)}</AppText>
              <AppText style={styles.grow} numberOfLines={2} color={selected ? colors.primary : colors.foreground}>{title}</AppText>
              {selected && <Headphones size={17} color={colors.primary}/>}
            </Pressable>}
          </View>;
        }}/>;
});

function BankQueue({ radio, visible, onClose }: Props) {
  const { height } = useAppViewportDimensions();
  const annotations = useQuestionAnnotations();
  const [filterOpen, setFilterOpen] = useState(false);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [sceneMode, setSceneMode] = useSentenceBrowseMode();
  const [draft, setDraft] = useState<RadioQueueFilter>(emptyRadioQueueFilter);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const catalog = radio.currentCatalog;
  const directory = useMemo(() => radioDirectory(catalog?.tracks ?? []), [catalog]);
  const sourceDirectory = useMemo(() => radioDirectory(radio.catalogs.find(item => item.bankId === catalog?.bankId)?.tracks ?? []), [radio.catalogs, catalog?.bankId]);
  const active = hasRadioQueueFilter(radio.queueFilter ?? emptyRadioQueueFilter);
  const currentTrackRef = useRef(radio.currentTrack); currentTrackRef.current = radio.currentTrack;
  useEffect(() => {
    if (!visible) { setFilterOpen(false); setBrowseOpen(false); return; }
    const track = currentTrackRef.current;
    const scene = track && sentenceScenario(track.id);
    setExpanded(new Set(track ? [`category:${track.categoryId}`, `topic:${track.categoryId}:${track.topicId}`, ...(scene ? [`scene:${scene.id}`] : [])] : []));
    setBrowseOpen(false);
  }, [visible, catalog?.bankId]);
  const rows = useMemo(() => {
    const result: Row[] = [];
    if (catalog?.bankId === 'sentences900' && sceneMode) {
      for (const scene of SENTENCE_SCENARIOS) {
        const tracks = catalog.tracks.filter(track => sentenceScenario(track.id)?.id === scene.id);
        if (!tracks.length) continue;
        const key = `scene:${scene.id}`;
        result.push({ key, title: scene.name, depth: 0, tracks, expandable: true, count: `${tracks.length}句`, sceneId: scene.id });
        if (expanded.has(key)) tracks.forEach(track => result.push({ key: radioTrackIdentity(track), title: track.title, depth: 1, tracks: [track] }));
      }
      return result;
    }
    for (const category of directory) {
      const key = `category:${category.id}`;
      const single = sourceDirectory.find(item => item.id === category.id)?.topics.length === 1;
      result.push({ key, title: category.title, depth: 0, tracks: category.tracks, expandable: true, count: single ? `${category.tracks.length}题` : `${category.topics.length}组 · ${category.tracks.length}题` });
      if (!expanded.has(key)) continue;
      for (const topic of category.topics) {
        const topicKey = `topic:${category.id}:${topic.id}`;
        if (!single) result.push({ key: topicKey, title: topic.title, depth: 1, tracks: topic.tracks, expandable: true, count: `${topic.tracks.length}题` });
        if (single || expanded.has(topicKey)) topic.tracks.forEach(track => result.push({ key: radioTrackIdentity(track), title: track.title, depth: single ? 1 : 2, tracks: [track] }));
      }
    }
    return result;
  }, [directory, sourceDirectory, expanded, catalog, sceneMode]);
  const play = (track: RadioTrack) => { radio.selectTrack(track.id, true); onClose(); };
  const toggle = (key: string) => setExpanded(previous => { const next = new Set(previous); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const toggleColor = (key: 'tagIds' | 'highlightIds', id: string) => setDraft(previous => ({ ...previous, [key]: previous[key].includes(id) ? previous[key].filter(value => value !== id) : [...previous[key], id] }));
  return <BottomSheet accessibilityLabel="播放队列" visible={visible} onClose={onClose} scrollable={false}>
    <View style={{ height: browseOpen ? undefined : Math.min(height * 0.78, 650) }}>
      <View style={[styles.header, browseOpen && { display: 'none' }]}>
        <AppText variant="sectionTitle">{filterOpen ? '筛选' : '播放队列'}</AppText>
        {browseOpen ? <Pressable accessibilityRole="button" accessibilityLabel="关闭浏览方式" onPress={() => setBrowseOpen(false)} style={styles.iconButton}><X size={21} color={colors.foreground} /></Pressable> : <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {!filterOpen && catalog?.bankId === 'sentences900' ? <Pressable accessibilityRole="button" accessibilityLabel="900句浏览方式" onPress={() => setBrowseOpen(true)} style={styles.iconButton}><SlidersHorizontal size={21} color={colors.primary} /></Pressable> : null}
        {filterOpen ? <Pressable accessibilityRole="button" accessibilityLabel="关闭筛选" onPress={() => setFilterOpen(false)} style={styles.iconButton}><X size={21} color={colors.foreground} /></Pressable>
          : <Pressable accessibilityRole="button" accessibilityLabel={active ? '修改筛选' : '筛选播放队列'} disabled={!radio.setQueueFilter} onPress={() => { setDraft(radio.queueFilter ?? emptyRadioQueueFilter); setFilterOpen(true); }} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}><Funnel size={21} color={active ? colors.primary : colors.mutedForeground} /></Pressable>}
        </View>}
      </View>
      {!browseOpen && !filterOpen && catalog && <View style={styles.overview}>
        <AppText style={styles.summary}>{catalog.title} · {catalog.complete === false ? '…' : catalog.tracks.length} 题 · {playbackModes[radio.mode]}</AppText>
        {radio.setQueueFilter && <View style={styles.filters}>
          {quickFilters.map(({ key, label }) => {
            const selected = key === 'all' ? !active : Boolean(radio.queueFilter?.[key]);
            const disabled = key !== 'all' && (!annotations.hydrated || !!annotations.loadErrorMessage);
            return <Pressable key={key} accessibilityRole="button" accessibilityLabel={`队列筛选，${label}`}
              accessibilityState={{ selected, disabled }} disabled={disabled} style={[styles.quick, selected && styles.activeQuick]}
              onPress={() => radio.setQueueFilter?.(key === 'all' ? emptyRadioQueueFilter : { ...emptyRadioQueueFilter, [key]: true })}>
              <AppText style={[styles.quickText, selected && styles.activeQuickText]}>{label}</AppText>
            </Pressable>;
          })}
        </View>}
      </View>}
      {browseOpen ? <View>
        {([{ scene: false, title: '按等级' }, { scene: true, title: '按场景' }] as const).map(option => <Pressable key={option.title} accessibilityRole="radio" accessibilityState={{ checked: sceneMode === option.scene }} onPress={() => { setSceneMode(option.scene); setBrowseOpen(false); }} style={styles.browseOption}>
          <AppText variant="button" style={styles.grow} color={sceneMode === option.scene ? colors.primary : colors.foreground}>{option.title}</AppText>
          {sceneMode === option.scene ? <Check size={18} color={colors.primary} /> : null}
        </Pressable>)}
      </View> : filterOpen ? <>
        <ScrollView style={styles.list} contentContainerStyle={styles.filterContent}>
          {!annotations.hydrated ? <ActivityIndicator color={colors.primary} /> : annotations.loadErrorMessage ? <Button onPress={() => void annotations.refresh()} >重新读取标注</Button> : null}
          {([{ key: 'tags', label: '标签', Icon: Tag, definitions: annotations.tagDefinitions, ids: 'tagIds' }, { key: 'highlights', label: '高亮', Icon: Highlighter, definitions: annotations.highlightDefinitions, ids: 'highlightIds' }, { key: 'notes', label: '笔记', Icon: NotebookPen }] as const).map(item => <View key={item.key} style={styles.filterGroup}>
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: draft[item.key] }} onPress={() => setDraft(previous => ({ ...previous, [item.key]: !previous[item.key] }))} style={styles.filterRow}>
              <View style={[styles.checkbox, draft[item.key] && styles.checked]}>{draft[item.key] && <Check size={15} color={colors.primaryForeground} />}</View><item.Icon size={20} color={colors.foreground} /><AppText variant="button">{item.label}</AppText>
            </Pressable>
            {item.key !== 'notes' && draft[item.key] ? <View style={styles.options}>
              <Pressable accessibilityRole="button" accessibilityState={{ selected: !draft[item.ids].length }} onPress={() => setDraft(previous => ({ ...previous, [item.ids]: [] }))} style={[styles.chip, !draft[item.ids].length && styles.selected]}><AppText color={!draft[item.ids].length ? colors.primary : colors.mutedForeground}>全部</AppText></Pressable>
              {item.definitions.map(definition => <Pressable key={definition.id} accessibilityRole="checkbox" accessibilityLabel={`${item.label}：${definition.label}`} accessibilityState={{ checked: draft[item.ids].includes(definition.id) }} onPress={() => toggleColor(item.ids, definition.id)} style={[styles.chip, draft[item.ids].includes(definition.id) && styles.selected]}><View style={[styles.dot, { backgroundColor: annotationToneColors[definition.color] }]} /><AppText>{definition.label}</AppText>{draft[item.ids].includes(definition.id) ? <Check size={13} color={colors.primary} /> : null}</Pressable>)}
            </View> : null}
          </View>)}
        </ScrollView>
        <View style={styles.footer}><Button variant="ghost" onPress={() => setDraft(emptyRadioQueueFilter)} >重置</Button><View style={styles.grow}><Button disabled={!annotations.hydrated || Boolean(annotations.loadErrorMessage)} onPress={() => { radio.setQueueFilter?.(draft); setFilterOpen(false); }} >完成</Button></View></View>
      </> : <FlatList<Row> data={rows} keyExtractor={item => item.key} style={[styles.list, styles.directory]} initialNumToRender={16} contentContainerStyle={!rows.length ? styles.empty : undefined}
        ListEmptyComponent={radio.catalogLoading ? <ActivityIndicator color={colors.primary} /> : <View style={styles.emptyCopy}><AppText>{active ? '没有符合条件的题目' : '暂无可播放题目'}</AppText>{active ? <Button variant="ghost" onPress={() => radio.setQueueFilter?.(emptyRadioQueueFilter)} >清除筛选</Button> : radio.catalogError ? <Button onPress={radio.retryCatalog} >重试</Button> : null}</View>}
        renderItem={({ item, index }) => {
          const track = item.tracks[0];
          const current = !item.expandable && track.id === radio.currentTrack?.id;
          return <View style={[styles.row, current && styles.current]}>
            {index > 0 && <View style={styles.divider}/>}
            <Pressable accessibilityRole="button" accessibilityLabel={item.expandable ? `${expanded.has(item.key) ? '收起' : '展开'}${item.title}` : `播放 ${item.title}`} accessibilityState={item.expandable ? { expanded: expanded.has(item.key) } : { selected: current }} onPress={() => item.expandable ? toggle(item.key) : play(track)} style={[styles.rowMain, { paddingLeft: 14 + item.depth * 12 }]}>
              {item.sceneId ? <View style={styles.sceneIcon}><QuestionBankCategoryIcon bankId="sentences900" categoryId={`scenario-${item.sceneId}`} categoryName={item.title} /></View> : item.depth === 0 ? <Artwork id={radioPresentation(track).art} style={styles.thumb}/> : null}
              <View style={styles.grow}><AppText numberOfLines={2} variant={item.depth === 0 ? 'cardTitle' : 'body'} color={current ? colors.primary : colors.foreground}>{item.title}</AppText>{item.count ? <AppText variant="caption">{item.count}</AppText> : <AppText variant="caption">{track.requiresMembership ? '会员 · ' : ''}{formatAudioTime(track.durationSeconds)}</AppText>}</View>
              {item.expandable ? expanded.has(item.key) ? <ChevronDown size={18} color={colors.mutedForeground} /> : <ChevronRight size={18} color={colors.mutedForeground} /> : current ? <Headphones size={17} color={colors.primary} /> : null}
            </Pressable>
            {item.expandable ? <Pressable accessibilityRole="button" accessibilityLabel={`从${item.title}开始播放`} onPress={() => play(track)} style={styles.iconButton}><Play size={19} color={colors.primary} /></Pressable> : null}
          </View>;
        }} />}
    </View>
  </BottomSheet>;
}
const styles = StyleSheet.create({
  sceneIcon: { width: 38, height: 38, borderRadius: radii.full, backgroundColor: colors.primary10, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 8 },
  overview: { gap: 12, paddingBottom: 14 },
  summary: { fontSize: 13, lineHeight: 17, color: '#6e6e73', paddingHorizontal: 2, fontVariant: ['tabular-nums'] },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  quick: { minHeight: 31, paddingHorizontal: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f5f5f7', borderRadius: 99 },
  activeQuick: { backgroundColor: colors.primary10 },
  quickText: { fontSize: 13, fontWeight: '500', lineHeight: 17, color: '#3a3a3c' },
  activeQuickText: { color: colors.primary, fontWeight: '600' },
  directory: { backgroundColor: '#f5f5f7', borderRadius: 20, overflow: 'hidden' },
  thumb: { width: 46, height: 46, borderRadius: 11 },
  divider: { position: 'absolute', top: 0, left: 72, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(60,60,67,0.12)' },
  browseOption: { minHeight: 64, flexDirection: 'row', alignItems: 'center', paddingVertical: spacing[3], paddingHorizontal: spacing[2] },
  iconButton: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 }, list: { flex: 1 }, grow: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 11, paddingRight: 14 },
  current: { backgroundColor: colors.primary06 },
  empty: { flexGrow: 1, justifyContent: 'center' }, emptyCopy: { alignItems: 'center', gap: spacing[3] },
  filterContent: { paddingBottom: spacing[4] },
  filterGroup: { paddingVertical: spacing[3], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  filterRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  checkbox: { width: 20, height: 20, borderWidth: 1, borderColor: colors.mutedForeground, borderRadius: 4, justifyContent: 'center', alignItems: 'center' },
  checked: { backgroundColor: colors.primary, borderColor: colors.primary },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2], marginTop: spacing[2] },
  chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingHorizontal: spacing[3], borderWidth: 1, borderColor: colors.border, borderRadius: radii.full },
  selected: { borderColor: colors.primary, backgroundColor: colors.primary06 }, dot: { width: 12, height: 12, borderRadius: radii.full },
  footer: { flexDirection: 'row', gap: spacing[3], alignItems: 'center', paddingTop: spacing[4] },
});
