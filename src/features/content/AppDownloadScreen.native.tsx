import { Link, useRouter, type Href } from 'expo-router';
import { useEffect, useId, useRef, useState } from 'react';
import { isEdgeOneProductionWeb } from '@/config/web-runtime';
import { APP_UPDATE_MANIFEST_URL, newerAppUpdate, parseAppUpdates, type AppUpdate } from '@/features/app-updates/update-model';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { Artwork } from '@/components/visual/Artwork';
import { TopBar } from '@/components/navigation/TopBar';
import { useWebLayout } from '@/components/platform/web-layout';
import { AppText, Button, Screen } from '@/components/ui';
import { ChevronRight, Download } from '@/components/ui/icons';
import { colors } from '@/theme';

export const APP_STORE_DOWNLOAD_URL = 'https://apps.apple.com/cn/app/id6800583111';
const androidDownloadCandidate = process.env.EXPO_PUBLIC_ICAO_ANDROID_DOWNLOAD_URL ?? '';
export const ANDROID_DOWNLOAD_URL = /^https:\/\/cloud\.readyoufife\.com\/storage\/v1\/object\/public\/app-releases\/android\/[A-Za-z0-9._-]+\.apk$/u.test(androidDownloadCandidate)
  ? androidDownloadCandidate : undefined;
function PlatformMark({ apple = false, color = colors.foreground }: { apple?: boolean; color?: string }) {
  if (!apple) return <Download size={17} color={color} strokeWidth={1.8} />;
  return <Svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" aria-hidden>
    <Rect x={5} y={2} width={14} height={20} rx={2} />
    <Path d="M12 18h.01" strokeWidth={2.4} />
  </Svg>;
}

export function AppDownloadScreen({ onBack }: { onBack?: () => void } = {}) {
  const router = useRouter();
  const gradient = 'download' + useId().replace(/[^a-z0-9]/gi, '');
  const { width, isMobile } = useWebLayout();
  const wide = width !== undefined ? width >= 740 : !isMobile;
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
  return (
    <Screen scroll contentStyle={styles.screen} header={<TopBar title="下载听你五个 App" onBack={onBack ?? (() => router.replace('/(tabs)/discover'))} />}>
      <View style={[styles.content, wide && styles.wide]}>
        <View style={wide ? styles.column : undefined}>
          <View style={styles.hero}>
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Artwork id="download-banner" style={styles.image} />
              <Svg width="100%" height="100%">
                <Defs>
                  <LinearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor="#081020" stopOpacity={0} />
                    <Stop offset="0.46" stopColor="#081020" stopOpacity={0.18} />
                    <Stop offset="1" stopColor="#081020" stopOpacity={0.78} />
                  </LinearGradient>
                </Defs>
                <Rect width="100%" height="100%" fill={'url(#' + gradient + ')'} />
              </Svg>
            </View>
            <AppText style={styles.eyebrow}>iOS · ANDROID · WEB</AppText>
            <AppText accessibilityRole="header" style={styles.title}>随时随地，三端同步备考进度</AppText>
            <AppText style={styles.intro}>支持 iOS 离线题库、后台随身听与录音评估</AppText>
          </View>
        </View>
        <View style={[styles.downloads, wide && styles.column]}>
          <AppText accessibilityRole="header" style={styles.label}>选择客户端版本</AppText>
          <View style={styles.list}>
            <Link href={APP_STORE_DOWNLOAD_URL} asChild>
              <Pressable accessibilityRole="link" style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}>
                <View style={styles.platformIcon}><PlatformMark apple color={colors.primary} /></View>
                <View style={styles.platformCopy}>
                  <AppText style={styles.name}>App Store（iPhone / iPad）</AppText>
                  <AppText style={styles.subtitle}>在 App Store 下载与更新</AppText>
                </View>
                <View style={styles.badge}><AppText style={styles.badgeText}>前往下载</AppText></View>
                <ChevronRight color="#c7c7cc" size={16} strokeWidth={1.75} />
              </Pressable>
            </Link>
            <View style={[styles.separator, styles.separatorWithIcon]} />
            {androidUrl ? <Link href={androidUrl as Href} asChild>
              <Pressable accessibilityRole="link" style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}>
                <View style={[styles.platformIcon, styles.android]}><PlatformMark color="#1d7a36" /></View>
                <View style={styles.platformCopy}>
                  <AppText style={styles.name}>Android 客户端</AppText>
                  <AppText style={[styles.subtitle, styles.tabular]}>{release ? `v${release.version}` : '正式版'}</AppText>
                </View>
                <View style={[styles.badge, styles.android]}><AppText style={[styles.badgeText, styles.green]}>下载安卓 APK</AppText></View>
                <ChevronRight color="#c7c7cc" size={16} strokeWidth={1.75} />
              </Pressable>
            </Link> : <View style={styles.row}>
              <View style={[styles.platformIcon, styles.android]}><PlatformMark color="#1d7a36" /></View>
              <View style={styles.platformCopy}>
                <AppText style={styles.name}>Android 客户端</AppText>
                <AppText style={styles.subtitle}>{loadingDownload ? '正在获取下载链接' : failedDownload ? '暂不可用' : '敬请期待'}</AppText>
              </View>
              {failedDownload ? <Button onPress={() => setAttempt((value) => value + 1)} size="sm" variant="tinted">重新获取下载链接</Button> : null}
            </View>}
            {preview ? (
              <>
                <View style={[styles.separator, styles.separatorPlain]} />
                <Link href={preview.url as Href} asChild>
                  <Pressable accessibilityRole="link" style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}>
                    <View style={styles.platformCopy}>
                      <AppText color={colors.primary} style={styles.tabular} variant="button">下载安卓测试版 {preview.version}</AppText>
                      <AppText style={styles.subtitle}>可与正式版同时安装，使用手机号登录正式账号</AppText>
                    </View>
                    <ChevronRight color="#c7c7cc" size={16} strokeWidth={1.75} />
                  </Pressable>
                </Link>
              </>
            ) : null}
          </View>
          <AppText style={styles.hint}>{androidUrl ? autoDownloadRequested ? '已尝试开始下载。如未开始，请点击上方“下载安卓 APK”；下载后按系统提示安装。' : '下载后打开安装包，按系统提示安装' : loadingDownload ? '正在查询已发布版本' : failedDownload ? '下载信息加载失败，请重试' : '安卓版暂未开放下载'}</AppText>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingTop: 8, paddingBottom: 56 },
  content: { gap: 16, maxWidth: 940, width: '100%', alignSelf: 'center' },
  wide: { flexDirection: 'row', gap: 22, alignItems: 'flex-start' },
  column: { flex: 1, minWidth: 0 },
  hero: { backgroundColor: '#192437', minHeight: 184, borderRadius: 22, padding: 20, gap: 6, overflow: 'hidden', justifyContent: 'flex-end' },
  image: { width: '100%', height: '100%' },
  eyebrow: { color: '#fff', opacity: 0.88, fontSize: 11, lineHeight: 15, fontWeight: '700', letterSpacing: 0.88 },
  title: { color: '#fff', fontSize: 22, fontWeight: '700', lineHeight: 27, letterSpacing: -0.44 },
  intro: { color: 'rgba(255,255,255,0.88)', fontSize: 13.5, lineHeight: 20 },
  downloads: { gap: 8, paddingTop: 4 },
  label: { fontSize: 13, fontWeight: '500', lineHeight: 18, color: '#6e6e73', marginLeft: 4, letterSpacing: 0.065 },
  list: { borderRadius: 20, backgroundColor: '#f5f5f7', overflow: 'hidden' },
  row: { minHeight: 54, paddingHorizontal: 15, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  rowPressed: { backgroundColor: 'rgba(60, 60, 67, 0.06)' },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  separatorWithIcon: { marginLeft: 57 },
  separatorPlain: { marginLeft: 15 },
  platformIcon: { width: 30, height: 30, borderRadius: 8.5, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0, 122, 255, 0.11)' },
  platformCopy: { flex: 1, minWidth: 112, gap: 2 },
  name: { fontSize: 15.5, fontWeight: '600', lineHeight: 21, letterSpacing: -0.18 },
  subtitle: { fontSize: 12.5, color: '#6e6e73', lineHeight: 17 },
  tabular: { fontVariant: ['tabular-nums'] },
  badge: { borderRadius: 999, height: 24, paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0, 122, 255, 0.10)' },
  badgeText: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.primary, fontVariant: ['tabular-nums'] },
  android: { backgroundColor: 'rgba(36, 138, 61, 0.11)' },
  green: { color: '#1d7a36' },
  hint: { fontSize: 13, color: '#8e8e93', lineHeight: 19.5, paddingHorizontal: 4 },
});
