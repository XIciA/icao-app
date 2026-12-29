import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';
import { colors } from '@/theme';

const startedAt = Date.now();

/** Identical, precomposed artwork before and after the native splash handoff. */
export function StartupBrandScreen({ error, description, onRetry, busy = false }: { error?: string; description?: string; onRetry?: () => void; busy?: boolean } = {}) {
  const [showHint, setShowHint] = useState(Date.now() - startedAt >= 1500);
  useEffect(() => {
    const timer = setTimeout(() => setShowHint(true), Math.max(0, 1500 - (Date.now() - startedAt)));
    return () => clearTimeout(timer);
  }, []);
  const { width, height, fontScale } = useLayoutDimensions();
  // Leave equal room above and below the artwork, even before the delayed hint appears.
  const hintHeight = 20 + 12 + Math.ceil(19 * fontScale) + 3;
  const size = Math.min(Platform.OS === 'android' ? 216 : 320, width, Math.max(96, height - 2 * (hintHeight + 24)));
  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} testID={error ? 'startup-recovery-screen' : 'global-loading-screen'}>
      {error ? null : <View style={{ height: hintHeight }} />}
      <Image onLoad={() => { if (Platform.OS !== 'web') void SplashScreen.hideAsync().catch(() => undefined); }} accessibilityLabel="听你五个" resizeMode="contain"
        source={require('../../../assets/images/startup-brand.png')}
        style={{ width: size, height: size }} testID="startup-brand" />
      <View style={error ? styles.recovery : [styles.hint, { opacity: showHint ? 1 : 0 }]}
        accessibilityElementsHidden={!error && !showHint} importantForAccessibility={error || showHint ? 'auto' : 'no-hide-descendants'}>
        {error ? <>
          <Text accessibilityRole="header" style={styles.error}>{error}</Text>
          {description ? <Text style={[styles.caption, styles.description]}>{description}</Text> : null}
          {onRetry ? <Pressable accessibilityRole="button" accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={onRetry} style={styles.retry}>
            <Text style={styles.retryLabel}>{busy ? '正在检查…' : '重新尝试'}</Text>
          </Pressable> : null}
        </> : <>
          <ActivityIndicator accessibilityLabel="正在打开…" accessibilityRole="progressbar" color={colors.primary} size="small" testID="global-loading-spinner" />
          <Text style={styles.caption}>正在打开…</Text>
        </>}
      </View>
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { alignItems: 'center', flexGrow: 1, justifyContent: 'center', paddingVertical: 24 },
  hint: { alignItems: 'center', gap: 12, marginTop: 3 },
  recovery: { alignItems: 'center', width: '90%', maxWidth: 330, gap: 10, borderRadius: 20, paddingVertical: 18, paddingHorizontal: 16, backgroundColor: colors.secondary },
  error: { color: colors.foreground, fontSize: 16.5, fontWeight: '700', textAlign: 'center' },
  description: { textAlign: 'center', maxWidth: 300 },
  retry: { alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', minHeight: 44, backgroundColor: colors.primary, borderRadius: 13, paddingHorizontal: 16, paddingVertical: 12 },
  retryLabel: { color: colors.primaryForeground, fontSize: 14, fontWeight: '600', textAlign: 'center' },
  caption: { color: colors.mutedForeground, fontSize: 13, lineHeight: 19 },
});
