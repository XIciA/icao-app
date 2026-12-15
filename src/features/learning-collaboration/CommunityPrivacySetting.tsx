import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Switch } from '@/components/ui/Switch';
import { AppText, BottomSheet, Button } from '@/components/ui';
import { Users } from '@/components/ui/icons';
import { colors, radii, spacing } from '@/theme';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { setCommunityEnabled, useCommunitySetting } from './community-setting';

export function CommunityPrivacySetting() {
  const setting = useCommunitySetting(); const login = useLoginEntry();
  const [confirm, setConfirm] = useState(false);
  useEffect(() => { setConfirm(false); }, [setting.owner]);
  async function update(enabled: boolean) { try { await setCommunityEnabled(enabled); setConfirm(false); } catch { /* store exposes retryable feedback */ } }
  return <>
    <View style={styles.row}>
      <View style={styles.icon}><Users size={22} color={colors.primary} /></View>
      <View style={styles.text}><AppText variant="button">共学</AppText><AppText variant="caption" color={colors.mutedForeground}>匿名共享标签、高亮与笔记</AppText></View>
      {setting.authenticated ? <Switch accessibilityLabel="共学" value={setting.enabled ?? true} disabled={setting.enabled === undefined || setting.busy} onValueChange={value => value ? void update(true) : setConfirm(true)} /> : <Button size="sm" variant="outline" onPress={() => login('/account/privacy')}>登录</Button>}
    </View>
    {setting.error ? <View style={styles.feedback}><AppText accessibilityRole="alert" variant="caption" color={colors.destructive}>{setting.error}</AppText><Button size="sm" variant="outline" onPress={() => void setting.refresh()}>重试</Button></View> : null}
    <BottomSheet visible={confirm} onClose={() => { if (!setting.busy) setConfirm(false); }} accessibilityLabel="关闭共学确认">
      <View style={styles.feedback}><AppText variant="sectionTitle" color={colors.destructive}>关闭共学？</AppText><AppText>建议保持开启：查看他人的学习发现，也匿名分享自己的标签、高亮与笔记。</AppText><AppText variant="caption" color={colors.mutedForeground}>关闭后不再共享，也看不到共学模块。自己的学习资料和已分享给老师的内容仍保留。</AppText>
        <Button disabled={setting.busy} onPress={() => setConfirm(false)}>保持开启</Button><Button disabled={setting.busy} loading={setting.busy} variant="outline" onPress={() => void update(false)}><AppText color={colors.destructive}>关闭共学</AppText></Button>
        {setting.error ? <AppText accessibilityRole="alert" color={colors.destructive} variant="caption">{setting.error}</AppText> : null}
      </View>
    </BottomSheet>
  </>;
}
const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], padding: spacing[3], minHeight: 58 }, icon: { width: 34, height: 34, borderRadius: radii.md, backgroundColor: colors.primary10, alignItems: 'center', justifyContent: 'center' }, text: { flex: 1, gap: spacing[1] }, feedback: { padding: spacing[3], gap: spacing[3] } });
