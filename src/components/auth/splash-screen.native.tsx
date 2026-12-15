import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { StyleSheet, View } from 'react-native';

import { AppBrandLogo } from '@/components/brand/AppBrandLogo';
import { AppText, Button, Screen } from '@/components/ui';
import { TextLink } from './auth-ui-native';

export function SplashScreen() {
  const router = useRouter();
  return (
    <Screen scroll contentStyle={styles.splash}>
      <View style={styles.splashMain}>
        <AppBrandLogo accessibilityLabel="听你五个 App 标志" size="lg" testID="welcome-brand-logo" />
        <AppText style={styles.brandName} variant="pageTitle">听你五个</AppText>
        <AppText style={styles.brandEnglish} variant="micro">READ YOU 5 · AVIATION ENGLISH</AppText>
        <AppText style={styles.slogan} variant="caption">在职飞行员一站一站学，助你稳稳拿下 ICAO 4 级与 5 级</AppText>
      </View>
      <View style={styles.actions}>
        <Button onPress={() => router.replace('/auth/login')} style={styles.action} size="lg">登录 / 注册</Button>
        <Button onPress={() => router.replace('/(tabs)')} style={styles.action} variant="secondary" size="lg">先以游客身份逛逛</Button>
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
  splash: { paddingTop: 14, paddingBottom: 28, gap: 18, justifyContent: 'space-between' },
  splashMain: { alignItems: 'center', flexGrow: 1, justifyContent: 'center', gap: 12, paddingVertical: 24, paddingHorizontal: 12 },
  brandName: { fontSize: 32, fontWeight: '700', letterSpacing: -.896, lineHeight: 37.12, textAlign: 'center' },
  brandEnglish: { fontSize: 11, fontWeight: '600', letterSpacing: 1.98, color: '#8e8e93', textAlign: 'center' },
  slogan: { fontSize: 15, lineHeight: 23, color: '#6e6e73', maxWidth: 280, marginTop: 2, textAlign: 'center' },
  actions: { gap: 10, alignSelf: 'center', width: '100%', maxWidth: 340 },
  action: { borderRadius: 14, minHeight: 48 },
  legal: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: 4 },
});
