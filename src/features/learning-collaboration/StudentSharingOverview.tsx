import { isWideLayout } from '@/components/platform/adaptive-layout';
import type { TeachingDashboard } from '@icao/contracts/learning-collaboration';
import { useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText, Button, Screen } from '@/components/ui';
import { RefreshCw, Upload } from '@/components/ui/icons';
import { ProfileLearningCard } from '@/features/profile/ProfileLearningCard.native';
import { colors } from '@/theme';

type Props = { dashboard: TeachingDashboard; onSync: (teacher: string) => Promise<void>; onBack: () => void };

/** Students can preview their own progress here. Only teachers can read a shared snapshot. */
export function StudentSharingOverview({ dashboard, onSync, onBack }: Props) {
  const wide = isWideLayout(useAppViewportDimensions().width);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const relation = dashboard.relations.find(item => item.studentId === dashboard.profile?.userId);
  const shared = !!relation?.sharedAt;
  const last = relation?.sharedAt ? new Date(relation.sharedAt) : undefined;
  const sync = () => {
    if (!relation) return;
    const run = async () => {
      if (lock.current) return;
      lock.current = true; setBusy(true);
      try { await onSync(relation.teacherId); }
      finally { lock.current = false; setBusy(false); }
    };
    if (!relation.sharedAt) Alert.alert('共享学习记录？', `将学习记录和已保存的录音分享给${relation.name}。`, [
      { text: '取消', style: 'cancel' }, { text: '共享并同步', onPress: () => void run() },
    ]);
    else void run();
  };
  return <Screen scroll contentStyle={styles.page} header={<TopBar title="共享学习空间" onBack={onBack} />}>
    <View style={[styles.layout, wide && styles.wide]}>
      <View style={[styles.card, wide && styles.half]}>
        <View style={styles.header}>
          <View style={styles.copy}>
            <AppText style={styles.label}>{relation ? `授课教师 · ${relation.name}` : '尚未分配教师'}</AppText>
            <AppText style={styles.title}>{shared ? '已开启共享' : '未开启共享'}</AppText>
          </View>
          <View style={[styles.pill, shared && styles.active]}>
            <AppText style={[styles.pillText, shared && styles.green]}>{shared ? '已开启' : '未开启'}</AppText>
          </View>
        </View>
        {last && Number.isFinite(last.getTime()) && <AppText style={styles.meta}>最近同步 {last.toLocaleString('zh-CN')}</AppText>}
        {relation ? (
          <Button
            onPress={sync}
            disabled={busy}
            loading={busy}
            leading={shared ? <RefreshCw size={15} color={colors.primaryForeground} /> : <Upload size={15} color={colors.primaryForeground} />}
          >
            {shared ? '同步给老师' : '开启并同步'}
          </Button>
        ) : <AppText style={styles.note}>请联系管理员分配教师。</AppText>}
      </View>
      <View style={[styles.progressColumn, wide && styles.half]}>
        <AppText style={styles.groupHeading}>当前学习进度</AppText>
        <View style={styles.progressFrame}>
          <ProfileLearningCard sharing />
          <AppText style={styles.frameNote}>以上为当前账号的学习进度。老师可查看最近一次同步的内容。</AppText>
        </View>
      </View>
    </View>
  </Screen>;
}

const styles = StyleSheet.create({
  page: { paddingTop: 12, paddingBottom: 56 },
  layout: { width: '100%', alignSelf: 'center', maxWidth: 940, gap: 18 },
  wide: { flexDirection: 'row', gap: 22, alignItems: 'flex-start' },
  half: { flex: 1, minWidth: 0 },
  card: { backgroundColor: '#F5F5F7', padding: 18, gap: 14, borderRadius: 20 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  copy: { flex: 1, gap: 4 },
  title: { fontSize: 21, lineHeight: 27, letterSpacing: -0.44, fontWeight: '700', color: colors.foreground },
  label: { fontSize: 13, lineHeight: 18, color: '#6E6E73', fontWeight: '500' },
  meta: { fontSize: 13, lineHeight: 18, color: '#6E6E73', fontVariant: ['tabular-nums'] },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(60, 60, 67, 0.08)' },
  active: { backgroundColor: 'rgba(36, 138, 61, 0.11)' },
  pillText: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: '#6E6E73' },
  green: { color: '#1D7A36' },
  progressColumn: { gap: 8 },
  groupHeading: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: '#6E6E73', paddingHorizontal: 4 },
  progressFrame: { backgroundColor: '#F5F5F7', borderRadius: 22, padding: 10, gap: 10 },
  frameNote: { color: '#6E6E73', fontSize: 12.5, lineHeight: 18, paddingHorizontal: 8, paddingBottom: 4 },
  note: { color: '#6E6E73', fontSize: 13, lineHeight: 19 },
});
