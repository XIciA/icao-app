import { Link, useRouter, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { isEdgeOneProductionWeb } from '@/config/web-runtime';
import { APP_UPDATE_MANIFEST_URL, newerAppUpdate, parseAppUpdates, type AppUpdate } from '@/features/app-updates/update-model';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { AppBrandLogo } from '@/components/brand/AppBrandLogo';
import { APP_BRAND_TAGLINE } from '@/components/brand/tagline';
import { TopBar } from '@/components/navigation/TopBar';
import { useWebLayout } from '@/components/platform/web-layout';
import { AppText, Screen } from '@/components/ui';
import { BookOpen, ChevronRight, CloudCheck, Headphones, RefreshCw, Sparkles } from '@/components/ui/icons';

export const APP_STORE_DOWNLOAD_URL = 'https://apps.apple.com/cn/app/id6800583111';
const androidDownloadCandidate = process.env.EXPO_PUBLIC_ICAO_ANDROID_DOWNLOAD_URL ?? '';
export const ANDROID_DOWNLOAD_URL = /^https:\/\/cloud\.readyoufife\.com\/storage\/v1\/object\/public\/app-releases\/android\/[A-Za-z0-9._-]+\.apk$/u.test(androidDownloadCandidate)
  ? androidDownloadCandidate : undefined;

const advantages = [
  [BookOpen, '五大题库离线练'], [Headphones, '后台随身听'],
  [Sparkles, 'ICAO 口语对练'], [CloudCheck, '账号云端同步'],
] as const;

function PlatformMark({ apple, size, color }: { apple: boolean; size: number; color: string }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
    {apple ? <Path fill={color} d="M16.7 12.6c0-2 1.6-3.1 1.7-3.2-1-1.4-2.5-1.6-3-1.6-1.3-.1-2.5.8-3.2.8-.6 0-1.6-.8-2.7-.8-1.4 0-2.8.9-3.5 2.1-1.5 2.6-.4 6.5 1.1 8.6.7 1 1.5 2.1 2.6 2 1.1 0 1.5-.7 2.8-.7 1.3 0 1.7.7 2.8.6 1.2 0 1.9-1 2.6-2 .8-1.1 1.2-2.2 1.2-2.3-.1 0-2.4-.9-2.4-3.5ZM14.6 6.4c.6-.8 1.1-1.9 1-3-.9.1-2 .6-2.7 1.4-.6.7-1.2 1.9-1 2.9 1 .1 2.1-.5 2.7-1.3Z" /> : <>
      <Path d="M4 14a8 8 0 0 1 16 0v4H4Zm2-9L4 2m14 3 2-3" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M8 11h.01M16 11h.01" stroke={color} strokeWidth={2.8} strokeLinecap="round" />
    </>}
  </Svg>;
}

function DownloadCard({ apple = false, wide, compact, version, url, hint, retry, preview }: {
  apple?: boolean; wide: boolean; compact: boolean; version: string; url?: string;
  hint: string; retry?: () => void; preview?: AppUpdate;
}) {
  return <View style={[styles.card, wide && styles.wideCard, compact && styles.smallCard]}>
    <View style={[styles.row, compact && styles.smallRow]}>
      <View style={styles.mark}>
        <PlatformMark apple={apple} color={apple ? '#1d1d1f' : '#1d7a36'} size={22} />
      </View>
      <View style={styles.copy}>
        <AppText accessibilityRole="header" style={styles.name}>{apple ? 'iPhone 版' : 'Android 版'}</AppText>
        <AppText style={styles.subtitle}>{apple ? (compact ? 'iOS 15.1 及以上' : 'iPhone · iOS 15.1 及以上') : retry ? '暂无法获取下载链接' : compact ? '官方安装包' : 'Android 手机 · 官方安装包'}</AppText>
      </View>
      <View style={[styles.badge, retry && styles.failedBadge]}>
        <AppText style={[styles.version, retry && styles.error]}>{version}</AppText>
      </View>
    </View>
    {url ? <Link href={url as Href} asChild>
      <Pressable accessibilityRole="link" style={({ pressed }) => [styles.cta, pressed && styles.pressed]}>
        <PlatformMark apple={apple} color="#fff" size={18} />
        <AppText style={styles.action}>{apple ? '前往 App Store' : '下载安卓 APK'}</AppText>
      </Pressable>
    </Link> : retry ? <Pressable accessibilityRole="button" onPress={retry} style={({ pressed }) => [styles.cta, styles.retry, pressed && styles.pressed]}>
      <RefreshCw size={16} color="#007aff" />
      <AppText style={[styles.action, styles.blue]}>重新获取下载链接</AppText>
    </Pressable> : <View style={[styles.cta, styles.retry]}><AppText style={styles.subtitle}>{hint}</AppText></View>}
    <View style={styles.foot}>
      {url || retry ? <AppText accessibilityLiveRegion="polite" style={[styles.hint, retry && styles.error]}>{hint}</AppText> : null}
      {preview ? <Link href={preview.url as Href} asChild>
        <Pressable accessibilityRole="link" style={({ pressed }) => [styles.preview, pressed && styles.pressed]}>
          <AppText style={[styles.version, styles.blue]}>下载安卓测试版 v{preview.version}</AppText>
          <ChevronRight color="#007aff" size={13} />
        </Pressable>
      </Link> : null}
    </View>
  </View>;
}

export function AppDownloadScreen({ onBack }: { onBack?: () => void } = {}) {
  const router = useRouter();
  const { width, isMobile } = useWebLayout();
  const wide = !isMobile;
  const compact = width < 370;
  const usePublishedRelease = isEdgeOneProductionWeb();
  const [preview, setPreview] = useState<AppUpdate>();
  const [release, setRelease] = useState<AppUpdate>();
  const [downloadState, setDownloadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!usePublishedRelease) return;
    const controller = new AbortController();
    let active = true;
    setDownloadState('loading');
    const timeout = setTimeout(() => controller.abort(), 8000);
    void fetch(APP_UPDATE_MANIFEST_URL, { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('download_manifest_unavailable');
        const manifest = await response.json();
        const releases = parseAppUpdates(manifest);
        const published = newerAppUpdate(releases, 'android-apk', '0.0.0', '0');
        if (active) {
          setRelease(published);
          setPreview(published ? newerAppUpdate(releases, 'android-test', published.version, String(published.build)) : undefined);
          setDownloadState('ready');
        }
      })
      .catch(() => { if (active) setDownloadState('error'); })
      .finally(() => clearTimeout(timeout));
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [usePublishedRelease, attempt]);
  const androidUrl = usePublishedRelease ? release?.url : ANDROID_DOWNLOAD_URL;
  const autoDownloadStarted = useRef(false);
  const [autoDownloadRequested, setAutoDownloadRequested] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !usePublishedRelease
      || !release || autoDownloadStarted.current
      || new URLSearchParams(window.location.search).get('android') !== 'auto') return;
    autoDownloadStarted.current = true;
    setAutoDownloadRequested(true);
    // Only a validated official release may be opened; query parameters never supply an APK URL.
    try { window.location.assign(release.url); } catch { /* The visible download link remains available. */ }
  }, [release, usePublishedRelease]);
  const loadingDownload = usePublishedRelease && downloadState === 'loading';
  const failedDownload = usePublishedRelease && downloadState === 'error';
  const version = release ? `v${release.version}` : androidUrl ? '正式版' : loadingDownload ? '查询中' : failedDownload ? '加载失败' : '暂未开放';
  const hint = androidUrl
    ? autoDownloadRequested ? '已尝试开始下载。如未开始，请点击上方“下载安卓 APK”' : '下载后打开安装包，按系统提示安装'
    : loadingDownload ? '正在查询已发布版本' : failedDownload ? '下载信息加载失败，请检查网络后重试' : '安卓版暂未开放下载';
  return (
    <Screen canvas="#fff" scroll contentStyle={wide ? styles.wideScreen : styles.screen}
      header={<TopBar title="下载 App" onBack={onBack ?? (() => router.replace('/(tabs)/discover'))} />}>
      <View style={[styles.content, wide && styles.wideContent]}>
        <View style={[styles.hero, wide && styles.wideHero]}>
          <View style={styles.logo}><AppBrandLogo size="lg" decorative /></View>
          <AppText style={styles.eyebrow}>把学习，带在身边</AppText>
          <AppText accessibilityRole="header" style={[styles.title, wide && styles.wideTitle]}>听你五个</AppText>
          <AppText style={[styles.intro, wide && styles.wideIntro]}>{APP_BRAND_TAGLINE}</AppText>
          <View style={[styles.specs, wide && styles.wideSpecs]}>
            {advantages.map(([Icon, label]) => <View key={label} style={[styles.spec, width < 535 && styles.pair]}>
              <Icon color="#007aff" size={15} strokeWidth={1.85} />
              <AppText style={styles.feature}>{label}</AppText>
            </View>)}
          </View>
        </View>
        <View style={wide ? styles.columns : styles.stack}>
          <DownloadCard apple wide={wide} compact={compact} version="App Store" url={APP_STORE_DOWNLOAD_URL} hint="在 App Store 下载与自动更新" />
          <DownloadCard wide={wide} compact={compact} version={version} url={androidUrl} hint={hint} preview={preview}
            retry={failedDownload ? () => setAttempt(value => value + 1) : undefined} />
        </View>
        <AppText style={styles.hint}>听你五个</AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingTop: 12, paddingBottom: 44 },
  wideScreen: { paddingTop: 28, paddingBottom: 56 },
  content: { gap: 26, maxWidth: 780, width: '100%', alignSelf: 'center' },
  wideContent: { gap: 34 },
  hero: { alignItems: 'center', paddingTop: 12, paddingBottom: 2, gap: 8 },
  wideHero: { paddingTop: 18, paddingBottom: 4, gap: 10 },
  logo: { marginBottom: 8, borderRadius: 20, boxShadow: '0 12px 28px rgba(0,122,255,.18), 0 2px 6px rgba(15,23,42,.08)' },
  eyebrow: { color: '#007aff', fontSize: 12.5, fontWeight: '600', lineHeight: 17, letterSpacing: 0.75 },
  title: { color: '#1d1d1f', fontSize: 34, fontWeight: '700', lineHeight: 40, letterSpacing: -1 },
  wideTitle: { fontSize: 42, lineHeight: 49 },
  intro: { color: '#6e6e73', fontSize: 15, lineHeight: 24, marginTop: 2, textAlign: 'center' },
  wideIntro: { fontSize: 16.5, lineHeight: 26 },
  specs: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 20, rowGap: 10, marginTop: 10 },
  wideSpecs: { columnGap: 26, rowGap: 12, marginTop: 12 },
  spec: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pair: { width: 118 },
  feature: { fontSize: 13, lineHeight: 18, color: '#3a3a3c', fontWeight: '500' },
  stack: { gap: 14 },
  columns: { flexDirection: 'row', gap: 18 },
  card: { backgroundColor: '#f5f5f7', borderRadius: 24, paddingHorizontal: 20, paddingTop: 22, paddingBottom: 18, gap: 18 },
  wideCard: { flex: 1, minWidth: 0, paddingHorizontal: 24, paddingTop: 26, paddingBottom: 22, gap: 20 },
  smallCard: { paddingHorizontal: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  smallRow: { gap: 7 },
  mark: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', boxShadow: '0 4px 12px rgba(15,23,42,.04)' },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 18, fontWeight: '700', lineHeight: 23, letterSpacing: -0.36, color: '#1d1d1f' },
  subtitle: { fontSize: 12.5, color: '#6e6e73', lineHeight: 17 },
  badge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99, backgroundColor: '#fff' },
  failedBadge: { backgroundColor: '#ffecee' },
  version: { color: '#6e6e73', fontSize: 12, lineHeight: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  error: { color: '#d70015' },
  cta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 99, backgroundColor: '#007aff', minHeight: 48 },
  pressed: { opacity: 0.65 },
  action: { fontSize: 15.5, fontWeight: '600', color: '#fff' },
  retry: { backgroundColor: '#fff' },
  blue: { color: '#007aff' },
  foot: { alignItems: 'center', gap: 6, marginTop: -4 },
  hint: { fontSize: 12, color: '#8e8e93', lineHeight: 18, textAlign: 'center' },
  preview: { flexDirection: 'row', gap: 2, alignItems: 'center', padding: 5 },
});
