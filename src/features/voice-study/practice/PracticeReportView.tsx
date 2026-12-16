import { useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import type {
  PracticeReport,
  PracticeAttempt,
} from '@icao/contracts/voice-practice';
import { AppText, Button } from '@/components/ui';
import { ChevronDown, ChevronRight, Check, CheckCircle2, Clock, Mic, Trash2 } from '@/components/ui/icons';
import { RecordIcon } from '@/components/visual/ServiceIcon';
import { AiGeneratedContentLabel } from '@/features/ai/AiGeneratedContentLabel';
import { MediaAttachment } from '@/features/learning-collaboration/MediaAttachment';
import { PracticeDimensions } from './PracticeDimensions';
import { colors, spacing } from '@/theme';
function Attempt({
  attempt,
  index,
  analyzing,
  readOnly = false,
  disableAudioPlayback = false,
  onAnalyze,
}: {
  attempt: PracticeAttempt;
  index: number;
  analyzing: boolean;
  readOnly?: boolean;
  disableAudioPlayback?: boolean;
  onAnalyze?: () => void;
}) {
  const a = attempt.analysis;
  return <View style={s.attempt}>
    <AppText variant="cardTitle">我的回答</AppText>
    <AppText variant="caption" color={colors.mutedForeground}>第 {index + 1} 次回答 · {new Date(attempt.createdAt).toLocaleString()}</AppText>
    {disableAudioPlayback ? (
      <AppText variant="caption" color={colors.mutedForeground}>通话进行中，结束通话后可回放历史录音。</AppText>
    ) : (
      <MediaAttachment id={attempt.mediaId} compact />
    )}
    {attempt.transcript ? <AppText color={colors.foreground}>{attempt.transcript}</AppText> : null}
    {a ? <>
      <View style={[s.row, { marginTop: spacing[3] }]}>
        <AppText variant="cardTitle">本题点评</AppText>
        <AiGeneratedContentLabel />
        {a.version === 4 || a.audioEvidence?.status === 'unavailable'
          ? <AppText variant="caption" color={colors.mutedForeground}>基于文字</AppText> : null}
      </View>
      {a.dimensions ? <PracticeDimensions dimensions={a.dimensions} /> : <View style={{gap:spacing[3]}}>
        {[a.content, a.language, a.organization].filter(Boolean).map((text, i) => <AppText key={i}>{text}</AppText>)}
      </View>}
      {(a.polished || a.improvementNote) ? <View style={s.improvement}>
        <AppText variant="cardTitle">表达提升</AppText>
        {a.polished ? <AppText color={colors.foreground}>{a.polished}</AppText> : null}
        {a.improvementNote ? <AppText color={colors.mutedForeground}>{a.improvementNote}</AppText> : null}
      </View> : null}
      {!readOnly && (a.version ?? 0) < 4 ? <Button style={{ alignSelf: 'flex-start' }} size="sm" variant="outline" disabled={analyzing} onPress={onAnalyze}>{analyzing ? '正在更新点评' : '更新本题点评'}</Button> : null}
    </> : !readOnly ? <Button size="sm" variant="outline" disabled={analyzing} onPress={onAnalyze}>
      {analyzing ? '正在分析回答' : '生成本次点评'}
    </Button> : null}
  </View>;
}
function Answers({ attempts, locked, analyzing, readOnly = false, disableAudioPlayback = false, onAnalyze }: {
  attempts: PracticeAttempt[]; locked: boolean; analyzing: string[]; readOnly?: boolean; disableAudioPlayback?: boolean; onAnalyze?: (id: string) => void;
}) {
  const [selected, setSelected] = useState<string>();
  const attempt = attempts.find(a=>a.id===selected) ?? attempts.at(-1);
  if (!attempt) return null;
  return <View style={{gap:spacing[3]}}>
    {attempts.length > 1 ? <View style={s.row}>{attempts.map((a,i)=><Button key={a.id} size="sm" variant={a.id===attempt.id?'secondary':'outline'} onPress={()=>setSelected(a.id)}>第 {i+1} 次</Button>)}</View> : null}
    {locked ? <View style={s.attempt}>
      {disableAudioPlayback ? (
        <AppText variant="caption" color={colors.mutedForeground}>通话进行中，结束通话后可回放历史录音。</AppText>
      ) : (
        <MediaAttachment id={attempt.mediaId} compact />
      )}
      <AppText>{attempt.transcript}</AppText>
    </View> :
      <Attempt attempt={attempt} index={attempts.indexOf(attempt)} analyzing={analyzing.includes(attempt.id)} readOnly={readOnly} disableAudioPlayback={disableAudioPlayback} onAnalyze={()=>onAnalyze?.(attempt.id)} />}
  </View>;
}

export function PracticeReportView({
  report,
  analyzing,
  queue = false,
  busy = false,
  readOnly = false,
  disableAudioPlayback = false,
  onAnalyze,
  onChoose,
  onRemove,
  onRetry,
}: {
  report: PracticeReport;
  queue?: boolean;
  busy?: boolean;
  analyzing: string[];
  readOnly?: boolean;
  disableAudioPlayback?: boolean;
  onAnalyze?: (id: string) => void;
  onChoose?: (id: string) => void;
  onRemove?: (id: string) => void;
  onRetry?: (id: string) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'pending'>('all'),
    [open, setOpen] = useState<string>();
  const exam = report.mode === 'exam',
    locked = exam && !report.endedAt;
  const all = report.questions.filter(q => !q.removed);
  const pending = all.filter(q => q.kind === 'practice' && !report.attempts.some(a => a.questionId === q.id));
  const live = queue && !report.endedAt && !readOnly;
  const questions = live || filter === 'all' ? all : pending;
  const positions = new Map(all.filter(q => q.kind === 'practice').map((q, i) => [q.id, i + 1]));
  const tabs = [
    { id: 'all', title: report.endedAt ? '全部题目' : '全部记录', count: all.length },
    { id: 'pending', title: '待练题目', count: pending.length },
  ] as const;
  return (
    <View style={s.panel}>
      {!live && <View style={s.tabs} accessibilityRole="tablist" accessibilityLabel="对练题目筛选">
        {tabs.map(tab => <Pressable key={tab.id} style={[s.tab, filter === tab.id && s.active]}
          accessibilityRole="tab" accessibilityState={{ selected: filter === tab.id }} onPress={() => setFilter(tab.id)}>
          <AppText style={s.tabText}>{tab.title} ({tab.count})</AppText>
        </Pressable>)}
      </View>}
      <View style={s.list}>
      {!questions.length ? (
        <View style={s.empty}>
          <Check size={28} color={colors.mutedForeground} />
          <AppText variant="cardTitle">
            {filter === 'pending'
              ? '没有未完成题目'
              : report.endedAt ? '本轮没有练习记录' : '开始对练后，记录会出现在这里'}
          </AppText>
        </View>
      ) : (
        questions.map((q, index) => {
          const attempts = report.attempts.filter((a) => a.questionId === q.id);
          const current = live && q.id === report.currentId;
          const hidden = locked && q.id !== report.currentId && !attempts.length;
          const canChoose = live && !exam && q.kind === 'practice' && !current && !!onChoose;
          const details = () => setOpen(open === q.id ? undefined : q.id);
          const Disclosure = open === q.id ? ChevronDown : ChevronRight;
          const title = hidden ? '待作答' : q.text;
          const status = current ? '进行中' : attempts.length ? '已完成' : '待开始';
          return (
            <View key={q.id} style={[s.item, current && s.currentRow]}>
              {index > 0 && <View style={s.separator} />}
              <View style={s.row}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={canChoose ? '切换到第 ' + positions.get(q.id) + ' 题，' + title : undefined}
                  accessibilityState={canChoose ? { disabled: busy } : { expanded: open === q.id, disabled: hidden || busy }}
                  disabled={hidden || busy}
                  onPress={canChoose ? () => onChoose?.(q.id) : details}
                  style={s.question}
                >
                  <RecordIcon icon={current ? Mic : attempts.length ? CheckCircle2 : Clock} color={current ? colors.primary : attempts.length ? '#1D7A36' : '#636366'} />
                  <View style={s.copy}>
                    <AppText style={s.questionText} numberOfLines={live && open !== q.id ? 2 : undefined}>
                      {live && positions.has(q.id) ? positions.get(q.id) + '. ' : ''}{title}
                    </AppText>
                    <AppText style={s.meta}>
                      {exam ? '模拟考试' : q.category}
                      {q.kind === 'discussion' ? ' · 答疑' : ''}
                    </AppText>
                  </View>
                  {q.kind === 'practice' ? <AppText style={[s.pill, !!attempts.length && s.answered, current && s.inProgress]}>
                    {live ? status : attempts.length ? '已答' : '待练'}
                  </AppText> : null}
                  {!hidden && !canChoose && <Disclosure size={15} color="#8E8E93" />}
                </Pressable>
                {canChoose && <Pressable accessibilityRole="button" accessibilityState={{ expanded: open === q.id }}
                  accessibilityLabel={'第 ' + positions.get(q.id) + ' 题详情'} onPress={details} style={s.detailButton}>
                  <Disclosure size={17} color={colors.mutedForeground} />
                </Pressable>}
                {!live && !readOnly && !exam && !report.endedAt ? (
                  <Button
                    size="sm"
                    variant="outline"
                    accessibilityLabel={`移除题目 ${q.text}`}
                    onPress={() => onRemove?.(q.id)}
                  >
                    <Trash2 size={16} color={colors.mutedForeground} />
                  </Button>
                ) : null}
              </View>
              {open === q.id && !hidden ? (
                <View style={{ gap: spacing[3] }}>
                  <Answers attempts={attempts} locked={locked} analyzing={analyzing} readOnly={readOnly} disableAudioPlayback={disableAudioPlayback} onAnalyze={onAnalyze} />
                  {!attempts.length ? (
                    <AppText variant="caption">
                      {q.kind === 'discussion'
                        ? q.explanation || '答疑已记录，等待老师解答。'
                        : '尚未回答'}
                    </AppText>
                  ) : null}
                  {!readOnly && !exam && q.kind === 'practice' ? (
                    <View style={s.row}>
                      {!report.endedAt && !live ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onPress={() => onChoose?.(q.id)}
                        >
                          练习这道题
                        </Button>
                      ) : null}
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onPress={() => onRetry?.(q.id)}
                      >
                        {attempts.length ? '再答一次' : '录音作答'}
                      </Button>
                      {live && onRemove && <Button size="sm" variant="outline" disabled={busy}
                        accessibilityLabel={'移除题目 ' + q.text} onPress={() => onRemove(q.id)}>移出题单</Button>}
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })
      )}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  panel: { gap: 16 },
  tabs: { flexDirection: 'row', backgroundColor: 'rgba(118,118,128,0.12)', padding: 3, borderRadius: 12 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 31, paddingHorizontal: 3, borderRadius: 9 },
  active: { backgroundColor: colors.card, boxShadow: '0px 1px 4px rgba(0,0,0,0.08)' },
  tabText: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  list: { borderRadius: 20, overflow: 'hidden', backgroundColor: '#F5F5F7' },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  item: { gap: 12, paddingVertical: 12, paddingLeft: 16, paddingRight: 14 },
  separator: { backgroundColor: 'rgba(60,60,67,0.12)', position: 'absolute', left: 58, right: 0, top: 0, height: 0.5 },
  question: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  copy: { flex: 1, gap: 2 },
  questionText: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  meta: { fontSize: 12.5, lineHeight: 17, color: colors.mutedForeground },
  pill: { color: colors.mutedForeground, backgroundColor: 'rgba(118,118,128,0.11)', borderRadius: 999, overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 4, fontSize: 12, lineHeight: 16 },
  detailButton: { width: 34, marginRight: -6, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  currentRow: { backgroundColor: '#EDF5FF' },
  inProgress: { color: '#0065CE', backgroundColor: 'rgba(0,122,255,.10)' },
  answered: { color: '#1D7A36', backgroundColor: 'rgba(36,138,61,0.11)' },
  improvement: { gap: 8, borderRadius: 16, backgroundColor: '#F5F5F7', padding: 14 },
  attempt: {
    gap: spacing[3],
    padding: 14,
    backgroundColor: colors.card,
    borderRadius: 18,
  },
  empty: { padding: spacing[8], alignItems: 'center', gap: spacing[3] },
});
