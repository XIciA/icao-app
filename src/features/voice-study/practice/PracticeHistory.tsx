import type { PracticeReportSummary } from '@icao/contracts/voice-practice';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { ChevronRight, Mic, Sparkles } from '@/components/ui/icons';
import { RecordIcon } from '@/components/visual/ServiceIcon';
import { colors } from '@/theme';

export type HistoryFilter = 'all' | 'exam' | 'practice';
const options = [
  { id: 'all', label: '全部' }, { id: 'exam', label: '模拟考试' }, { id: 'practice', label: '口语对练' },
] as const;

function subtitle(report: PracticeReportSummary) {
  const date = new Date(report.createdAt);
  if (!Number.isFinite(date.getTime())) return '';
  const duration = Math.max(0, Math.floor((Date.parse(report.endedAt ?? report.updatedAt) - date.getTime()) / 1000));
  const pad = (value: number) => String(value).padStart(2, '0');
  const time = date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  if (!report.endedAt || !Number.isFinite(duration)) return time;
  return time + ' · ' + Math.floor(duration / 60) + ' 分 ' + duration % 60 + ' 秒';
}

export function PracticeHistory({ items, filter, onFilter, currentId, onOpen, onDelete }: {
  items: PracticeReportSummary[];
  filter: HistoryFilter;
  onFilter(kind: HistoryFilter): void;
  currentId?: string;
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
        <AppText style={s.tabLabel}>{label} ({groups[id].length})</AppText>
      </Pressable>)}
    </View>
    <View style={s.list}>
      {rows.map((report, index) => {
        const exam = report.mode === 'exam';
        const live = currentId === report.id;
        return <View key={report.id} style={s.row}>
          {index > 0 && <View style={s.separator} />}
          <Pressable style={s.link} accessibilityRole="button" onPress={() => onOpen(report.id)}>
            <RecordIcon icon={exam ? Sparkles : Mic} color={exam ? '#5856D6' : '#007AFF'} />
            <View style={s.copy}>
              <AppText style={s.title} numberOfLines={2}>{report.title || (exam ? 'OPI 模拟考试' : '口语对练')}</AppText>
              <AppText style={s.meta}>{subtitle(report)}{!live && !report.endedAt ? ' · 未结束' : ''}</AppText>
            </View>
            <AppText style={[s.pill, exam && s.exam]}>{report.answered}/{report.total} 题</AppText>
            <ChevronRight color="#C7C7CC" size={14} />
          </Pressable>
          {live ? <AppText style={s.meta}>进行中</AppText> :
            <Pressable accessibilityRole="button" accessibilityLabel={'删除报告 ' + report.title} onPress={() => onDelete(report.id)} style={s.remove}>
              <AppText style={s.removeLabel}>删除</AppText>
            </Pressable>}
        </View>;
      })}
      {!rows.length && <AppText color={colors.mutedForeground} style={s.empty}>暂无该类型的报告</AppText>}
    </View>
  </>;
}

const s = StyleSheet.create({
  tabs: { flexDirection: 'row', backgroundColor: 'rgba(118,118,128,0.12)', padding: 3, borderRadius: 12 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 7, paddingHorizontal: 3, borderRadius: 9 },
  activeTab: { backgroundColor: colors.card, boxShadow: '0px 1px 4px rgba(0,0,0,0.08)' },
  tabLabel: { fontSize: 12.5, lineHeight: 17, fontWeight: '500', textAlign: 'center' },
  list: { borderRadius: 20, overflow: 'hidden', backgroundColor: '#F5F5F7' },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 12, gap: 8 },
  separator: { position: 'absolute', top: 0, left: 58, right: 0, height: 0.5, backgroundColor: 'rgba(60,60,67,0.12)' },
  link: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 10, minHeight: 54, paddingVertical: 12 },
  copy: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '500', lineHeight: 20 },
  meta: { fontSize: 12.5, color: colors.mutedForeground, fontVariant: ['tabular-nums'], lineHeight: 17 },
  pill: { borderRadius: 999, backgroundColor: 'rgba(118,118,128,0.11)', overflow: 'hidden', color: colors.mutedForeground, fontSize: 12, lineHeight: 16, fontWeight: '500', paddingHorizontal: 9, paddingVertical: 4, fontVariant: ['tabular-nums'] },
  exam: { color: '#0066D6', backgroundColor: 'rgba(0,122,255,0.11)' },
  remove: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  removeLabel: { color: colors.destructive, fontSize: 12.5, lineHeight: 18 },
  empty: { padding: 24, textAlign: 'center' },
});
