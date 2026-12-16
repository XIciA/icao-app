import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { AppUpdatePrompt } from '@/features/app-updates/AppUpdatePrompt';
import { nativeApplicationVersion } from 'expo-application';
import { useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { APP_BRAND_TAGLINE } from '@/components/brand/tagline';
import { AppBrandLogo } from '@/components/brand/AppBrandLogo';
import { TopBar } from '@/components/navigation/TopBar';
import { ChevronRight } from '@/components/ui/icons';
import { AppText, Card, Screen } from '@/components/ui';
import { WebsiteFiling } from '@/components/ui/WebsiteFiling';
import { APP_DISPLAY_VERSION } from '@/config/app-version';
import { APP_FILING_NUMBER, APP_FILING_QUERY_URL } from '@/config/native-compliance';
import { colors, spacing } from '@/theme';

export function AboutPage() {
  const router = useRouter();
  const [error, setError] = useState('');
  const isWeb = Platform.OS === 'web';
  async function openFiling() {
    setError('');
    try { await Linking.openURL(APP_FILING_QUERY_URL); }
    catch { setError('暂时无法打开备案查询，请稍后重试。'); }
  }
  return (
    <Screen canvas="#f2f2f7" scroll header={<TopBar title="关于听你五个" onBack={() => router.canGoBack() ? router.back() : router.replace('/account/settings')} />}>
      <View style={styles.content}>
        <View style={styles.brand}>
          <AppBrandLogo size="md" />
          <AppText style={styles.name}>听你五个</AppText>
          <AppText color={colors.mutedForeground} variant="caption">{APP_BRAND_TAGLINE}</AppText>
          <AppText color={colors.mutedForeground} style={styles.tabular} variant="caption">版本 {nativeApplicationVersion || APP_DISPLAY_VERSION}</AppText>
        </View>
        {isWeb ? null : <AppUpdatePrompt manual />}
        <View style={styles.section}>
          <AppText accessibilityRole="header" style={styles.eyebrow}>条款与支持</AppText>
          <View style={styles.list}>
            {([
              ['用户服务协议', '/legal/agreement'],
              ['隐私保护政策', '/legal/privacy'],
              ['联系客服与教研团队', '/info/feedback?center=1&compose=1'],
            ] as const).map(([label, path], index) =>
              <Pressable accessibilityRole="button" onPress={() => router.push(path)} style={({ pressed }) => [styles.row, pressed && styles.pressed]} key={path}>
                <View style={[styles.rowInner, index > 0 && styles.separator]}>
                  <AppText style={styles.rowLabel}>{label}</AppText>
                  <ChevronRight size={16} color="#c7c7cc" />
                </View>
              </Pressable>)}
          </View>
        </View>
        <Card style={styles.details}>
          <AppText color={colors.mutedForeground} variant="caption">开发及运营主体</AppText>
          <AppText>云启航科（成都）科技有限公司</AppText>
          {isWeb ? null : (
            <Pressable accessibilityRole="link" accessibilityLabel={`查询 App 备案信息：${APP_FILING_NUMBER}`} onPress={() => void openFiling()} style={({ pressed }) => [styles.filing, pressed && styles.pressed]}>
              <AppText color={colors.mutedForeground} variant="caption">App 备案号</AppText>
              <AppText color={colors.primary} style={styles.tabular}>{APP_FILING_NUMBER}</AppText>
            </Pressable>
          )}
          {error ? <AppText accessibilityLiveRegion="polite" color={colors.destructive} variant="caption">{error}</AppText> : null}
        </Card>
        <WebsiteFiling />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  eyebrow: { fontSize: 13, fontWeight: '500', lineHeight: 18, color: '#6e6e73', paddingLeft: 14 },
  list: { backgroundColor: 'white', borderRadius: 20, overflow: 'hidden' },
  row: { paddingLeft: 16 },
  rowInner: { minHeight: 50, flexDirection: 'row', gap: 12, paddingVertical: 12, paddingRight: 16, justifyContent: 'space-between', alignItems: 'center' },
  separator: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  rowLabel: { flex: 1, fontSize: 16, lineHeight: 21 },
  pressed: { opacity: 0.72 },
  tabular: { fontVariant: ['tabular-nums'] },
  content: { alignSelf: 'center', width: '100%', maxWidth: 660, paddingBottom: 56, gap: 16 },
  name: { fontSize: 21, fontWeight: '700', lineHeight: 28, letterSpacing: -.42 },
  brand: { alignItems: 'center', gap: 8, paddingTop: 14, paddingBottom: 4 },
  details: { backgroundColor: '#fff', borderRadius: 20, borderWidth: 0, padding: 16, gap: 7 },
  filing: { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth, marginTop: spacing[2], paddingTop: spacing[4], gap: spacing[2], minHeight: 48 },
});
