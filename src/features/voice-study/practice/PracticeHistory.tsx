import type { PracticeReportSummary } from '@icao/contracts/voice-practice';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { ChevronRight, ClipboardList, Mic, Sparkles, Trash2 } from '@/components/ui/icons';
import { EmptyState } from '@/components/states/EmptyState';
import { RecordIcon } from '@/components/visual/ServiceIcon';
import { colors } from '@/theme';
import { practiceDuration } from './duration';

export type HistoryFilter = 'all' | 'exam' | 'practice';
const options = [
  { id: 'all', label: '全部' }, { id: 'exam', label: '模拟考试' }, { id: 'practice', label: '口语对练' },
] as const;

function subtitle(report: PracticeReportSummary) {
  const date = new Date(report.createdAt);
  if (!Number.isFinite(date.getTime())) return '';

  const pad = (value: number) => String(value).padStart(2, '0');
  const time = date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  return time;
}

export function historyTitle(report: PracticeReportSummary) {
  if (report.mode === 'exam') return report.title || 'OPI 模拟考试';
  return !report.title || ['口语对练', 'ICAO 口语对练'].includes(report.title) ? 'AI 口语对练' : report.title;
}

export function PracticeHistory({ items, filter, onFilter, currentId, deletingId, busy = false, onOpen, onDelete }: {
  items: PracticeReportSummary[];
  filter: HistoryFilter;
  onFilter(kind: HistoryFilter): void;
  currentId?: string;
  deletingId?: string;
  busy?: boolean;
  onOpen(id: string): void;
  onDelete(id: string): void;
}) {
  const exams = items.filter(report => report.mode === 'exam');
  const practice = items.filter(report => report.mode !== 'exam');
  const groups = { exam: exams, practice, all: items };
  const rows = groups[filter];
  return <>
    <View style={s.tabs} accessibilityRole="tablist" accessibilityLabel="筛选历史报告">
      {options.map(({ id, label }) => <Pressable key={id} style={[s.tab, id === filter && s.activeTab]}
        accessibilityRole="tab" accessibilityState={{ selected: filter === id }} onPress={() => onFilter(id)}>
        <AppText style={[s.tabLabel, id === filter && s.activeTabLabel]}>{label} ({groups[id].length})</AppText>
      </Pressable>)}
    </View>
    {rows.length ? (
      <View style={s.list}>
        {rows.map((report, index) => {
          const exam = report.mode === 'exam';
          const live = currentId === report.id;
          const deleting = deletingId === report.id;
          const rowTitle = historyTitle(report);
          const duration = report.endedAt && practiceDuration(report.duration);
          return <View key={report.id} style={s.row}>
            {index > 0 && <View style={s.separator} />}
            <Pressable
              disabled={busy}
              style={({ pressed }) => [s.link, pressed && !busy ? s.pressed : null]}
              accessibilityRole="button"
              onPress={() => onOpen(report.id)}
            >
              <RecordIcon icon={exam ? Sparkles : Mic} color={exam ? '#5856D6' : '#007AFF'} />
              <View style={s.copy}>
                <AppText style={s.title} numberOfLines={2}>{rowTitle}</AppText>
                <AppText style={s.meta}>{subtitle(report)}</AppText>
                {duration ? <AppText style={s.meta}>{duration.label} {duration.value}</AppText> :
                  !live && !report.endedAt ? <AppText style={s.meta}>未结束</AppText> : null}
              </View>
              <AppText style={[s.pill, exam && s.exam]}>{report.answered}/{report.total} 题</AppText>
              <ChevronRight color="#C7C7CC" size={14} />
            </Pressable>
            {live ? (
              <AppText style={s.liveTag}>进行中</AppText>
            ) : deleting ? (
              <View accessibilityLabel="正在删除报告" style={s.remove}>
                <ActivityIndicator color={colors.destructive} size="small" />
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={'删除报告 ' + rowTitle}
                disabled={busy}
                hitSlop={4}
                onPress={() => onDelete(report.id)}
                style={({ pressed }) => [s.remove, pressed && !busy ? s.removePressed : null, busy ? s.removeDisabled : null]}
              >
                <Trash2 color={colors.tertiary} size={16} strokeWidth={1.85} />
              </Pressable>
            )}
          </View>;
        })}
      </View>
    ) : (
      <EmptyState
        compact
        icon={ClipboardList}
        title="暂无该类型的报告"
        description="切换上方分类可查看其他对练记录。"
        actionLabel={filter !== 'all' ? '查看全部报告' : undefined}
        onAction={filter !== 'all' ? () => onFilter('all') : undefined}
      />
    )}
  </>;
}

const s = StyleSheet.create({
  tabs: { flexDirection: 'row', backgroundColor: 'rgba(118,118,128,0.12)', padding: 3, borderRadius: 12 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 7, paddingHorizontal: 3, borderRadius: 9 },
  activeTab: { backgroundColor: colors.card, boxShadow: '0px 1px 4px rgba(0,0,0,0.08)' },
  tabLabel: { fontSize: 12.5, lineHeight: 17, fontWeight: '500', color: '#3A3A3C', textAlign: 'center' },
  activeTabLabel: { color: colors.foreground, fontWeight: '600' },
  list: { borderRadius: 20, overflow: 'hidden', backgroundColor: '#F5F5F7' },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 6, gap: 4 },
  separator: { position: 'absolute', top: 0, left: 58, right: 0, height: 0.5, backgroundColor: 'rgba(60,60,67,0.12)' },
  link: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 10, minHeight: 54, paddingVertical: 12 },
  pressed: { opacity: 0.72 },
  copy: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '500', lineHeight: 20 },
  meta: { fontSize: 12.5, color: colors.mutedForeground, fontVariant: ['tabular-nums'], lineHeight: 17 },
  pill: { borderRadius: 999, backgroundColor: 'rgba(118,118,128,0.11)', overflow: 'hidden', color: colors.mutedForeground, fontSize: 12, lineHeight: 16, fontWeight: '500', paddingHorizontal: 9, paddingVertical: 4, fontVariant: ['tabular-nums'] },
  exam: { color: '#0066D6', backgroundColor: 'rgba(0,122,255,0.11)' },
  liveTag: { fontSize: 12, lineHeight: 16, fontWeight: '500', color: colors.primary, paddingHorizontal: 8 },
  remove: { alignItems: 'center', borderRadius: 22, height: 44, justifyContent: 'center', width: 44 },
  removePressed: { backgroundColor: 'rgba(215, 0, 21, 0.10)' },
  removeDisabled: { opacity: 0.4 },
});
