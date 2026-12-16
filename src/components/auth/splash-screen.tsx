import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { APP_BRAND_TAGLINE } from '@/components/brand/tagline';
import { AppBrandLogo } from '@/components/brand/AppBrandLogo';
import { AppText, Button, Screen } from '@/components/ui';
import { SoftGlow } from '@/components/visual/SoftGlow';
import { colors, spacing } from '@/theme';
import { TextLink } from './auth-ui';

export function SplashScreen() {
  const router = useRouter();
  return (
    <Screen contentStyle={styles.splash}>
      <SoftGlow intensity={0.9} size={350} style={styles.glow} />
      <View style={styles.splashMain}>
        <AppBrandLogo accessibilityLabel="听你五个 App 标志" size="md" testID="welcome-brand-logo" />
        <AppText style={styles.brandName} variant="pageTitle">听你五个</AppText>
        <AppText color={colors.mutedForeground} style={styles.slogan} variant="caption">{APP_BRAND_TAGLINE}</AppText>
      </View>
      <View style={styles.actions}>
        <Button onPress={() => router.replace('/auth/login')} size="lg">登录 / 注册</Button>
        <LegalLinks />
      </View>
    </Screen>
  );
}

function LegalLinks() {
  const router = useRouter();
  return (
    <View style={styles.legal}>
      <AppText variant="micro">登录即代表同意 </AppText>
      <TextLink label="《用户协议》" onPress={() => router.push('/legal/agreement')} />
      <AppText variant="micro"> 与 </AppText>
      <TextLink label="《隐私政策》" onPress={() => router.push('/legal/privacy')} />
    </View>
  );
}

const styles = StyleSheet.create({
  splash: { paddingBottom: spacing[5], position: 'relative' },
  glow: { right: -155, top: -175 },
  splashMain: { alignItems: 'center', flex: 1, justifyContent: 'center' },
  brandName: { marginTop: spacing[5] },
  slogan: { lineHeight: 21, marginTop: spacing[4], textAlign: 'center' },
  actions: { gap: spacing[3] },
  legal: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: spacing[1] },
});
