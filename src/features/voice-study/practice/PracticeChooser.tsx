import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { PracticeQuestion } from '@icao/contracts/voice-practice';
import type { QuestionBankDataset } from '@/features/question-bank/types';
import type { OpiHotspotBrief } from '@/features/content/hotspot/types';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { AppText, Button } from '@/components/ui';
import { ChevronLeft, ChevronRight, Check } from '@/components/ui/icons';
import { classifyRequestError, formatInlineRequestError, requestErrorActionLabel } from '@/platform/request-error';
import { colors, spacing } from '@/theme';
import { practiceDirectory, practiceHotspots, practiceTopic } from './catalog';

type Path = { mode?: 'bank' | 'hotspot'; category?: string; title?: string; questions?: PracticeQuestion[] };
export function PracticeChooser({ onAdd, onBack, existing = [], answeredIds = [], onCustom }: {
  onAdd: (questions: PracticeQuestion[]) => Promise<void>;
  onBack?: () => void;
  existing?: PracticeQuestion[];
  answeredIds?: string[];
  onCustom?: () => void;
}) {
  const { height } = useAppViewportDimensions();
  const router = useAppRouter();
  const scroll = useRef<ScrollView>(null);
  const [directory, setDirectory] = useState<QuestionBankDataset>();
  const [hotspots, setHotspots] = useState<OpiHotspotBrief[]>([]);
  const [path, setPath] = useState<Path>({});
  const [selected, setSelected] = useState<Record<string, PracticeQuestion>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errorCause, setErrorCause] = useState<unknown>();
  const [errorSource, setErrorSource] = useState<'load' | 'add'>();
  const alive = useRef(true);
  const retry = useRef<() => Promise<void>>(async () => undefined);
  function navigate(target: Parameters<typeof router.replace>[0]) {
    if (typeof router.push === 'function') router.push(target);
    else router.replace?.(target);
  }
  async function load(work: () => Promise<void>) {
    if (busy) return;
    retry.current = work;
    setBusy(true); setError(''); setErrorCause(undefined); setErrorSource(undefined);
    try { await work(); }
    catch (err) {
      if (alive.current) {
        setErrorCause(err);
        setErrorSource('load');
        setError(formatInlineRequestError(err, '题目暂时无法加载，请重试'));
      }
    }
    finally { if (alive.current) setBusy(false); }
  }
  useEffect(() => {
    alive.current = true;
    void load(async () => {
      const [d, h] = await Promise.all([practiceDirectory(), practiceHotspots()]);
      if (alive.current) { setDirectory(d); setHotspots(h); }
    });
    return () => { alive.current = false; };
    // Load this account's catalog once per chooser; leaving never accepts late results.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }); }, [path.mode, path.category, path.title]);
  const used = new Set(existing.filter(q => !q.removed).map(q => q.id));
  const picked = Object.values(selected).filter(q => !used.has(q.id));
  const available = path.questions?.filter(q => !used.has(q.id)) ?? [];
  const all = !!available.length && available.every(q => selected[q.id]);
  const category = directory?.categories.find(c => c.id === path.category);
  const title = path.title ?? category?.name ?? '添加本轮题目';
  function back() {
    if (path.title) setPath({ mode: path.mode, category: path.category });
    else if (path.category) setPath({ mode: path.mode });
    else onBack?.();
    setError('');
    setErrorCause(undefined);
    setErrorSource(undefined);
  }
  const errorInfo = errorCause ? classifyRequestError(errorCause) : undefined;
  const errorActionLabel = errorInfo
    ? errorInfo.action === 'retry'
      ? errorSource === 'load'
        ? '重试加载'
        : undefined
      : requestErrorActionLabel(errorInfo.action)
    : errorSource === 'load'
      ? '重试加载'
      : undefined;
  function handleErrorAction() {
    if (errorInfo?.action === 'login') {
      navigate({ pathname: '/auth/[slug]', params: { slug: 'login', next: '/content/voice-study', intent: 'feature' } });
      return;
    }
    if (errorInfo?.action === 'membership') {
      navigate('/account/membership?next=%2Fcontent%2Fvoice-study' as never);
      return;
    }
    if (errorSource === 'load') {
      void load(retry.current);
    }
  }
  function row(key: string, label: string, detail: string, action: () => void) {
    return <Pressable key={key} accessibilityRole="button" accessibilityLabel={`${label}，${detail}`} disabled={busy} onPress={action} style={s.row}>
      <View style={s.grow}><AppText style={s.label}>{label}</AppText><AppText variant="caption" color={colors.mutedForeground}>{detail}</AppText></View>
      <ChevronRight size={14} color="#C7C7CC" />
    </Pressable>;
  }
  function openHotspot(brief: OpiHotspotBrief) {
    void load(async () => {
      if (!directory) throw new Error('directory_unavailable');
      const groups = await Promise.all(brief.topics.map(async t => {
        const c = directory.categories.find(c => c.topics.some(v => v.id === t.topicId));
        if (!c) return [];
        return (await practiceTopic(c.id, t.topicId, directory)).filter(q => q.source && t.cardIds.includes(q.source.cardId));
      }));
      const unique = [...new Map(groups.flat().map(q => [q.id, q])).values()];
      if (alive.current) setPath({ mode: 'hotspot', title: `${brief.date} · ${brief.title}`, questions: unique });
    });
  }
  return <View style={[s.root, { height: height * 0.74 }]}>
    <View style={s.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={path.title || path.category ? '返回上一层' : '返回本轮记录'} disabled={busy} onPress={back} style={s.back}><ChevronLeft size={20} color={colors.foreground} /></Pressable>
      <AppText variant="sectionTitle" style={s.grow}>{title}</AppText>
    </View>
    {!path.questions && !category && <View style={s.sources} accessibilityRole="tablist">
      {(['bank', 'hotspot'] as const).map(mode => {
        const label = mode === 'bank' ? 'OPI 题库' : '热点日期';
        const detail = mode === 'bank' ? '题库，' + (directory?.categories.length ?? 0) + ' 个分类' : '热点日期，' + hotspots.length + ' 个日期';
        const selected = (path.mode ?? 'bank') === mode;
        return <Pressable key={mode} accessibilityRole="tab" accessibilityLabel={detail} disabled={busy}
          accessibilityState={{ selected }} style={[s.source, selected && s.on]}
          onPress={() => { if (!directory) { void load(retry.current); return; } setPath({ mode }); }}>
          <AppText style={s.sourceText}>{label}</AppText>
        </Pressable>;
      })}
      {onCustom && <Pressable accessibilityRole="button" style={s.source} onPress={onCustom} disabled={busy}>
        <AppText style={s.sourceText}>说出题目</AppText>
      </Pressable>}
    </View>}
    <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ gap: 6 }}>
    {busy ? <ActivityIndicator accessibilityLabel="正在加载题目" color={colors.primary} /> : null}
    {error ? (
      <View style={s.error}>
        <AppText accessibilityRole="alert" color={colors.destructive}>{error}</AppText>
        {errorActionLabel ? (
          <Button variant="outline" size="sm" onPress={handleErrorAction}>{errorActionLabel}</Button>
        ) : null}
      </View>
    ) : null}
    {path.questions ? <>
      <View style={s.header}>
        <AppText variant="caption" color={colors.mutedForeground} style={s.grow}>共 {path.questions.length} 题{path.questions.length > available.length ? ` · ${path.questions.length - available.length} 题已在本轮` : ''}</AppText>
        <Button variant="outline" size="sm" disabled={busy || !available.length} onPress={() => setSelected(previous => {
          const next = { ...previous };
          for (const q of available) { if (all) delete next[q.id]; else next[q.id] = q; }
          return next;
        })}>{all ? '取消全选' : '全选'}</Button>
      </View>
      {path.questions.map(q => {
        const included = used.has(q.id), checked = !!selected[q.id] && !included;
        return <Pressable key={q.id} accessibilityRole="checkbox" accessibilityLabel={q.text} accessibilityState={{ checked, disabled: busy || included }} disabled={busy || included}
          onPress={() => setSelected(previous => { const next = { ...previous }; if (next[q.id]) delete next[q.id]; else next[q.id] = q; return next; })}
          style={[s.question, checked && s.selected]}>
          <AppText style={s.grow} color={included ? colors.mutedForeground : colors.foreground}>{q.text}</AppText>
          {included ? <AppText variant="caption" color={colors.mutedForeground}>{answeredIds.includes(q.id) ? '已练' : '已加入'}</AppText> : checked ? <Check size={20} color={colors.primary} /> : null}
        </Pressable>;
      })}
      {!path.questions.length && !busy ? <AppText color={colors.mutedForeground}>当前没有可添加的题目。</AppText> : null}
    </> : path.mode === 'hotspot' ? <>
      {hotspots.map(h => row(h.id, h.date, h.title, () => openHotspot(h)))}
      {!hotspots.length && !busy && !error ? <AppText color={colors.mutedForeground}>暂无热点题目</AppText> : null}
    </> : category ? category.topics.map(t => {
      const count = picked.filter(q => q.source?.topicId === t.id).length;
      return row(t.id, t.name, count ? `已选 ${count} 题` : '查看题目', () => void load(async () => {
        const questions = await practiceTopic(category.id, t.id, directory);
        if (alive.current) setPath({ mode: 'bank', category: category.id, title: t.name, questions });
      }));
    }) : directory?.categories.map(c => {
      const count = picked.filter(q => q.source?.categoryId === c.id).length;
      return row(c.id, c.name, `${c.topics.length} 个专题${count ? ` · 已选 ${count}` : ''}`, () => setPath({ mode: 'bank', category: c.id }));
    })}
    </ScrollView>
    <View style={s.footer}>
      <AppText variant="caption" color={colors.mutedForeground}>已选 {picked.length} 题</AppText>
      <Button disabled={busy || !picked.length} onPress={async () => {
        setBusy(true); setError(''); setErrorCause(undefined); setErrorSource(undefined);
        try { await onAdd(picked); if (alive.current) setSelected({}); }
        catch (err) {
          if (alive.current) {
            setErrorCause(err);
            setErrorSource('add');
            setError(formatInlineRequestError(err, '添加失败，选择已保留，请重试'));
          }
        }
        finally { if (alive.current) setBusy(false); }
      }}>加入本轮</Button>
    </View>
  </View>;
}
const s = StyleSheet.create({
  sources: { backgroundColor: 'rgba(118,118,128,.12)', padding: 3, borderRadius: 12, flexDirection: 'row' },
  source: { flex: 1, minHeight: 34, justifyContent: 'center', alignItems: 'center', borderRadius: 9 },
  sourceText: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  on: { backgroundColor: colors.card, boxShadow: '0px 1px 4px rgba(0,0,0,0.08)' },
  root: { gap: spacing[3] }, grow: { flex: 1, minWidth: 0, gap: spacing[1] },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  label: { fontSize: 15, fontWeight: '500', lineHeight: 20 },
  back: { width: 40, height: 40, backgroundColor: '#F5F5F7', borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 15, paddingVertical: 12, backgroundColor: '#F5F5F7', borderRadius: 16, minHeight: 54 },
  question: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 15, backgroundColor: '#F5F5F7', borderRadius: 16, minHeight: 52 },
  selected: { backgroundColor: colors.primary08 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing[3], paddingVertical: spacing[3] },
  error: { gap: spacing[2] },
});
