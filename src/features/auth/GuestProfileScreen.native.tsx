import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { AppText, Button, Card, Screen } from '@/components/ui';
import { Avatar } from '@/components/account/account-ui';
import { ProfileLayout, ServiceRow } from '@/features/profile/ProfileLayout';
import { Crown, Download, MessageCircle, Settings, UserRound } from '@/components/ui/icons';
import { colors, spacing } from '@/theme';
import { useLoginEntry } from './use-login-entry';
import { useAuth } from './AuthProvider';
import { accountEntryLabel, publicAccountStatus } from './public-account-status';
import { useRef, useState } from 'react';

export function GuestProfileScreen() {
  const login = useLoginEntry();
  const router = useAppRouter();
  const auth = useAuth();
  const status = publicAccountStatus(auth);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const retrying = useRef(false);
  async function retry() {
    if (retrying.current) return;
    retrying.current = true; setBusy(true); setError('');
    try { await auth.retryAccountRestore(); }
    catch { setError('检查未完成，请稍后重试。'); }
    finally { retrying.current = false; setBusy(false); }
  }
  if (status !== 'guest') return <Screen scroll bottomInset contentStyle={styles.screen}>
    <AppText variant="pageTitle">我的</AppText>
    <Card style={styles.card}>
      {status === 'restoring'
        ? <ActivityIndicator accessibilityRole="progressbar" accessibilityLabel={accountEntryLabel(status)} color={colors.primary} />
        : <Avatar icon={UserRound} size={60} />}
      <AppText accessibilityRole="header" variant="cardTitle" style={styles.statusTitle}>{status === 'unavailable' ? '暂时无法确认账号状态' : accountEntryLabel(status)}</AppText>
      <AppText variant="caption" style={styles.caption}>
        {status === 'unavailable' ? '账号状态尚未确认，请重新检查。你可以继续浏览题库目录。'
          : status === 'deleting' ? '账号注销正在处理，你可以查看进度或继续浏览题库目录。'
            : status === 'confirmation-required' ? '请完成当前账号的协议确认，即可继续学习。'
              : '正在恢复已有登录，请稍候。题库目录仍可浏览。'}
      </AppText>
      {error ? <AppText accessibilityRole="alert" color={colors.destructive} variant="caption">{error}</AppText> : null}
      {status !== 'restoring' ? <Button style={styles.statusAction} disabled={busy} onPress={status === 'unavailable' ? () => { void retry(); } : () => login('/account/profile')}>
        {busy ? '正在检查…' : accountEntryLabel(status)}
      </Button> : null}
      <Button style={styles.statusAction} variant="ghost" onPress={() => router.push('/(tabs)')}>浏览题库</Button>
    </Card>
  </Screen>;
  return <ProfileLayout identity={
    <View style={styles.guestCard}>
      <View style={styles.guestHead}>
        <View style={styles.avatar}><UserRound size={24} color="#6e6e73" /></View>
        <View style={styles.copy}><AppText style={styles.name}>登录听你五个</AppText>
          <AppText style={styles.sub}>同步学习进度、单词收藏与教学空间</AppText>
        </View>
      </View>
      <Button style={styles.loginButton} onPress={() => login('/(tabs)/profile')}>登录 / 注册</Button>
    </View>}>
    <ServiceRow first icon={Crown} tone="gold" label="会员权益" detail="了解方案" onPress={() => router.push('/account/membership')} />
    {Platform.OS === 'web'
      ? <ServiceRow icon={Download} tone="blue" label="下载 App" onPress={() => router.push('/download')} />
      : <ServiceRow icon={Download} tone="cyan" label="下载管理" onPress={() => login('/account/downloads')} />}
    <ServiceRow icon={MessageCircle} tone="orange" label="反馈中心" onPress={() => login('/info/feedback?center=1&compose=1&source=exam_report')} />
    <ServiceRow icon={Settings} tone="slate" label="设置" onPress={() => login('/account/settings')} />
  </ProfileLayout>;
}
const styles = StyleSheet.create({
  screen: { gap: spacing[4], paddingTop: spacing[3], paddingBottom: 172 },
  card: { alignItems: 'center', alignSelf: 'center', width: '100%', maxWidth: 420, borderRadius: 20, gap: spacing[4], paddingVertical: spacing[6], backgroundColor: colors.secondary },
  statusTitle: { textAlign: 'center' },
  statusAction: { width: '100%', maxWidth: 280 },
  caption: { color: colors.mutedForeground, textAlign: 'center' },
  guestCard:{backgroundColor:'#f5f5f7',borderRadius:20,padding:18,paddingTop:20,gap:16},
  guestHead:{flexDirection:'row',gap:14,alignItems:'center'},
  avatar:{width:60,height:60,borderRadius:30,alignItems:'center',justifyContent:'center',backgroundColor:'white'},
  copy:{flex:1,gap:4},name:{fontSize:20,lineHeight:25,fontWeight:'600',letterSpacing:-.44},
  sub:{fontSize:13.5,color:'#6e6e73',lineHeight:19},loginButton:{minHeight:44,borderRadius:22},
});
