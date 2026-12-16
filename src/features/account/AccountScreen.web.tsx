import { useLocalSearchParams, useRouter } from 'expo-router';
import { Bookmark, History, Info, LogOut, Shield, UserRound } from '@/components/ui/icons';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen, Tag } from '@/components/ui';
import { RecordIcon } from '@/components/visual/ServiceIcon';
import { APP_DISPLAY_VERSION } from '@/config/app-version';
import { isEdgeOneProductionWeb } from '@/config/web-runtime';
import { useAuth } from '@/features/auth/AuthProvider';
import { readAnnotationStore } from '@/features/question-bank/annotations/annotation-store';
import { sqliteLearningStore } from '@/features/question-bank/platform/learning-store';
import { loadWebContentRelease } from '@/features/web-content/release';
import { colors, radii, spacing } from '@/theme';

export function AccountScreen() {
  const { slug } = useLocalSearchParams<{ slug?: string }>();
  if (slug === 'settings') return <SettingsPage />;
  return <ExperienceAccountPage />;
}

function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Screen canvas={colors.grouped} contentStyle={styles.screen} header={<TopBar title={title} />} scroll>
      {children}
    </Screen>
  );
}

function ExperienceAccountPage() {
  const auth = useAuth();
  const cloud = isEdgeOneProductionWeb();
  const [counts, setCounts] = useState<{ annotations: number; records: number }>();
  const [countsFailed, setCountsFailed] = useState(false);
  const [contentRelease, setContentRelease] = useState('读取中…');
  useEffect(() => {
    let active = true;
    setCounts(undefined);
    setCountsFailed(false);
    setContentRelease('读取中…');
    const release = cloud ? Promise.resolve(undefined) : loadWebContentRelease();
    void Promise.all([sqliteLearningStore.getRecords(), readAnnotationStore(), release])
      .then(([records, annotations, loadedRelease]) => {
        if (!active) return;
        setCounts({ records: records.length, annotations: Object.keys(annotations.entries).length });
        setContentRelease(cloud ? '与 App 共用云端题库' : loadedRelease?.releaseId ?? '已发布');
      })
      .catch(() => {
        if (!active) return;
        setCountsFailed(true);
        setContentRelease('暂不可用');
      });
    return () => { active = false; };
  }, [cloud]);
  const annotationValue = counts ? `${counts.annotations} 项` : countsFailed ? '暂不可用' : '读取中…';
  const recordValue = counts ? `${counts.records} 条` : countsFailed ? '暂不可用' : '读取中…';
  return (
    <Page title={cloud ? '我的账号' : 'Web 体验账号'}>
      <View style={styles.hero}>
        <View style={styles.avatar}><UserRound color={colors.primary} size={28} /></View>
        <AppText style={styles.heroName}>{auth.session?.user.displayName ?? '飞行学员'}</AppText>
        <View style={styles.heroTag}><Tag>{cloud ? '三端同步' : 'Web 体验版'}</Tag></View>
      </View>
      <View style={styles.content}>
        <Card style={styles.notice}>
          <AppText variant="button">{cloud ? '学习数据已启用云同步' : '数据保存在当前浏览器'}</AppText>
          <AppText variant="caption">{cloud ? '使用同一手机号登录 iOS、Android 和网页，即可读取同一份学习进度。录音文件仍只保存在录制设备。' : '不与 iOS、Android 同步；清理浏览器数据或更换设备后记录会丢失。'}</AppText>
        </Card>
        <View style={styles.section}>
          <AppText style={styles.groupTitle}>本机与同步状态</AppText>
          <View style={styles.rows}>
            <Row first icon={Bookmark} label="本机标注与笔记" tint="#30b0c7" value={annotationValue} />
            <Row icon={History} label="本机学习记录" tint={colors.primary} value={recordValue} />
            <Row icon={Info} label={cloud ? '题库来源' : '内容镜像'} tint="#5856d6" value={contentRelease} />
            <Row icon={Shield} label="完整账户与云同步" tint={cloud ? '#1d7a36' : '#636366'} value={cloud ? '已启用' : '体验版不提供'} />
          </View>
        </View>
        <AppText style={styles.footnote} variant="caption">{cloud ? '网页与 App 共用正式账号、题库和学习数据。' : 'App 是正式学习产品；网页用于独立体验核心题库、音频和 AI 能力。'}</AppText>
      </View>
    </Page>
  );
}

function SettingsPage() {
  const auth = useAuth();
  const router = useRouter();
  const cloud = isEdgeOneProductionWeb();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const logoutBusyRef = useRef(false);

  async function signOut() {
    if (logoutBusyRef.current) return;
    logoutBusyRef.current = true;
    setSigningOut(true);
    setSignOutError('');
    try {
      await auth.signOut();
      router.replace('/auth/login');
    } catch {
      setSignOutError('退出失败，请稍后重试。');
    } finally {
      logoutBusyRef.current = false;
      setSigningOut(false);
    }
  }

  function confirmSignOut() {
    if (logoutBusyRef.current) return;
    Alert.alert(
      '退出当前浏览器？',
      cloud
        ? '退出后当前浏览器的登录状态将被清除，再次登录同一账号即可继续同步学习进度。'
        : '退出后返回邀请码入口；当前浏览器已保存的本地体验记录仍会保留。',
      [
        { text: '取消', style: 'cancel' },
        { text: '退出', style: 'destructive', onPress: () => { void signOut(); } },
      ],
      { cancelable: true },
    );
  }

  return (
    <Page title="设置">
      <View style={styles.content}>
        <Card style={styles.notice}>
          <AppText variant="button">{cloud ? '听你五个 Web' : 'Web 体验版'}</AppText>
          <AppText style={styles.tabular} variant="caption">版本 {APP_DISPLAY_VERSION} · {cloud ? '手机号账号 · 三端云同步。' : '本机保存 · 不提供云同步和完整账号管理。'}</AppText>
        </Card>
        {signOutError ? <AppText accessibilityRole="alert" color={colors.destructive} variant="caption">{signOutError}</AppText> : null}
        <Button
          disabled={signingOut}
          leading={<LogOut color={colors.destructive} size={16} />}
          loading={signingOut}
          onPress={confirmSignOut}
          size="lg"
          surface="grouped"
          textColor={colors.destructive}
          variant="secondary"
        >
          退出当前浏览器
        </Button>
      </View>
    </Page>
  );
}

function Row({ icon, tint = colors.primary, label, value, first = false }: { icon: typeof Info; tint?: string; label: string; value: string; first?: boolean }) {
  return (
    <View style={styles.row}>
      {!first ? <View pointerEvents="none" style={styles.rowDivider} /> : null}
      <RecordIcon color={tint} icon={icon} />
      <AppText style={styles.rowTitle}>{label}</AppText>
      <AppText numberOfLines={1} style={styles.rowValue}>{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { alignSelf: 'center', maxWidth: 696, paddingBottom: 52, paddingHorizontal: 0, width: '100%' },
  hero: { alignItems: 'center', gap: spacing[2], paddingHorizontal: 18, paddingTop: spacing[4], paddingBottom: spacing[2] },
  heroTag: { alignSelf: 'center' },
  heroName: { fontSize: 22, fontWeight: '700', letterSpacing: -0.4, lineHeight: 28, textAlign: 'center' },
  avatar: { alignItems: 'center', backgroundColor: colors.card, borderRadius: radii.full, height: 68, justifyContent: 'center', width: 68 },
  content: { gap: 16, paddingHorizontal: 18, paddingTop: 10 },
  notice: { backgroundColor: colors.card, borderRadius: 20, gap: spacing[2], padding: 18 },
  section: { gap: spacing[2] },
  groupTitle: { color: '#6e6e73', fontSize: 13, fontWeight: '500', lineHeight: 18, marginLeft: 14 },
  rows: { backgroundColor: colors.card, borderRadius: 20, overflow: 'hidden' },
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing[3], minHeight: 52, paddingHorizontal: 16, paddingVertical: 12, position: 'relative' },
  rowDivider: { backgroundColor: colors.border, height: StyleSheet.hairlineWidth, left: 58, position: 'absolute', right: 0, top: 0 },
  rowTitle: { flex: 1, fontSize: 16, fontWeight: '500', lineHeight: 21 },
  rowValue: { color: '#8e8e93', fontSize: 14, fontVariant: ['tabular-nums'], lineHeight: 19, maxWidth: '46%' },
  footnote: { paddingHorizontal: 14 },
  tabular: { fontVariant: ['tabular-nums'] },
});
