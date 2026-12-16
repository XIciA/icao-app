import { TrainingSharing } from './TrainingSharing';
import type { TeachingDashboard } from '@icao/contracts/learning-collaboration';
import { useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText, Button, Screen } from '@/components/ui';
import { ProfileLearningCard } from '@/features/profile/ProfileLearningCard.native';
import { colors } from '@/theme';

type Props = { dashboard: TeachingDashboard; onSync: (teacher: string) => Promise<void>; onBack: () => void };

/** Students can preview their own progress here. Only teachers can read a shared snapshot. */
export function StudentSharingOverview({ dashboard, onSync, onBack }: Props) {
  const wide = useAppViewportDimensions().width >= 740;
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
  return <Screen scroll canvas="#f2f2f7" contentStyle={styles.page} header={<TopBar title="共享学习空间" onBack={onBack} />}>
    <View style={[styles.layout, wide && styles.wide]}>
      <View style={[styles.card, wide && styles.half]}>
        <View style={styles.header}>
          <View style={styles.copy}>
            <AppText style={styles.label}>{relation ? `授课教师 · ${relation.name}` : '尚未分配教师'}</AppText>
            <AppText style={styles.title}>{shared ? '已开启共享' : '未开启共享'}</AppText>
          </View>
          <View style={[styles.pill, shared && styles.active]}>
            <AppText style={[styles.label, shared && styles.green]}>{shared ? '已开启' : '未开启'}</AppText>
          </View>
        </View>
        {last && Number.isFinite(last.getTime()) && <AppText style={styles.note}>最近同步 {last.toLocaleString('zh-CN')}</AppText>}
        {relation ? <Button onPress={sync} disabled={busy} loading={busy}>{shared ? '同步给老师' : '开启并同步'}</Button>
          : <AppText style={styles.note}>请联系管理员分配教师。</AppText>}
      </View>
      <View style={[styles.progress, wide && styles.half]}>
        <ProfileLearningCard sharing />
        <AppText style={styles.note}>以上为当前账号的学习进度。老师可查看最近一次同步的内容。</AppText>
      </View>
    </View>
    {relation && <View style={[styles.layout, {marginTop:16}]}>
      <TrainingSharing key={relation.teacherId} teacherId={relation.teacherId} name={relation.name}/>
    </View>}
  </Screen>;
}

const styles = StyleSheet.create({
  page: { paddingTop: 12, paddingBottom: 56 },
  layout: { width: '100%', alignSelf: 'center', maxWidth: 940, gap: 16 },
  wide: { flexDirection: 'row', gap: 22, alignItems: 'flex-start' },
  half: { flex: 1, minWidth: 0 },
  card: { backgroundColor: '#fff', padding: 18, gap: 14, borderRadius: 20 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  copy: { flex: 1, gap: 4 },
  title: { fontSize: 22, lineHeight: 28, letterSpacing: -.44, fontWeight: '700' },
  label: { fontSize: 13, lineHeight: 18, color: '#6e6e73', fontWeight: '500' },
  pill: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 18, backgroundColor: colors.secondary },
  active: { backgroundColor: 'rgba(36,138,61,.1)' },
  green: { color: '#248a3d' },
  progress: { gap: 8 },
  note: { color: '#6e6e73', fontSize: 13, lineHeight: 19 },
});
