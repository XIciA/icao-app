import { membershipReminder } from './membership-reminder';
import Storage from '@/platform/storage';
import { useAuth } from '@/features/auth/AuthProvider';
import { useCommerceRuntime } from '@/features/native-commercial-testflight/CommerceRuntimeProvider';
import { audioSessionOrchestrator } from '@/platform/audio';
import { usePathname } from 'expo-router';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { AppText, BottomSheet, Button } from '@/components/ui';
import { AlertCircle, AlertTriangle, Crown, Download } from '@/components/ui/icons';
import { colors, radii, spacing } from '@/theme';
import { checkAppUpdate, dismissAppUpdate, openAppUpdate } from './app-updates.native';
import type { AppUpdate } from './update-model';
import { downloadAndroidUpdate, installAndroidUpdate } from './android-update.native';

export function AppUpdatePrompt({ manual = false }: { manual?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const auth = useAuth();
  const commerce = useCommerceRuntime();
  const accountId = auth.account?.accountId;
  const expiry = commerce.entitlement?.membership.expiresAt;
  const environment = commerce.entitlement?.environment;
  const [reminder,setReminder] = useState<ReturnType<typeof membershipReminder>>();
  const shownThisEntry = useRef(false);
  const [entry,setEntry] = useState(0);
  const [update, setUpdate] = useState<AppUpdate>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [downloadProgress, setDownloadProgress] = useState<number>();
  const [downloaded, setDownloaded] = useState<{ key: string; uri: string }>();
  const [installBusy, setInstallBusy] = useState(false);
  const installLock = useRef(false);
  const downloadController = useRef<AbortController | undefined>(undefined);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; downloadController.current?.abort(); };
  }, []);
  // Learning, recording, editing, payment and AI routes never show an automatic prompt.
  const safe = manual || ['/', '/home'].includes(pathname);
  const authBlocked = auth.restoring || auth.accountRestoreUnavailable || auth.accountDeletionPending || (Boolean(auth.session) && !auth.canAccessApp);
  const native = Platform.OS === 'ios' || Platform.OS === 'android';
  useEffect(() => {
    if (!safe) { shownThisEntry.current = false; setReminder(undefined); setUpdate(undefined); }
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') { shownThisEntry.current = false; setEntry(value => value + 1); } });
    return () => subscription.remove();
  }, [safe]);
  useEffect(() => { shownThisEntry.current = false; setReminder(undefined); setUpdate(undefined); }, [accountId, environment]);
  useEffect(() => { setReminder(current => current?.expiresAt === expiry ? current : undefined); }, [expiry]);
  useEffect(() => {
    if (manual || authBlocked || !safe || shownThisEntry.current || commerce.phase === 'loading' || commerce.phase === 'reconciling') return;
    let active = true;
    const run = async () => {
      if (audioSessionOrchestrator.getActiveOwner()) return;
      const candidate = membershipReminder(expiry);
      if (candidate && accountId) {
        const key = `icao.membership-reminder.v1.${accountId}.${environment}.${candidate.expiresAt}.${candidate.phase}`;
        const seen = await Storage.getItem(key);
        if (!active || audioSessionOrchestrator.getActiveOwner()) return;
        if (!seen) { await Storage.setItem(key, '1'); if (active && !audioSessionOrchestrator.getActiveOwner()) { shownThisEntry.current = true; setReminder(candidate); } return; }
      }
      if (!native) return;
      const next = await checkAppUpdate();
      if (active && next && !audioSessionOrchestrator.getActiveOwner()) { shownThisEntry.current = true; setUpdate(next); }
    };
    void run().catch(() => undefined);
    return () => { active = false; };
  }, [authBlocked, accountId, commerce.phase, entry, environment, expiry, manual, native, safe]);
  async function check() {
    if (busy) return;
    setBusy(true); setMessage('');
    try { const next = await checkAppUpdate(true); setUpdate(next); if (!next) setMessage('当前渠道暂无可用的新版本。'); }
    catch { setMessage('暂时无法检查更新，请稍后重试。'); }
    finally { setBusy(false); }
  }
  async function goUpdate() {
    if (!update || installLock.current) return;
    if (Platform.OS !== 'android' || update.channel === 'android-apk') {
      try {
        await openAppUpdate(update);
        await dismissAppUpdate(update);
        if (mounted.current) setUpdate(undefined);
      } catch { setMessage('无法打开更新入口，请稍后重试。'); }
      return;
    }
    installLock.current = true;
    setInstallBusy(true); setMessage('');
    const controller = new AbortController();
    downloadController.current = controller;
    try {
      const key = `${update.channel}:${update.build}:${update.url}`;
      let uri = downloaded?.key === key ? downloaded.uri : undefined;
      if (!uri) {
        setDownloadProgress(0);
        uri = await downloadAndroidUpdate(update, setDownloadProgress, controller.signal);
        if (!mounted.current || controller.signal.aborted) return;
        setDownloaded({ key, uri });
      }
      setDownloadProgress(undefined);
      setMessage('正在校验安装包…');
      const result = await installAndroidUpdate(update, uri);
      if (mounted.current) setMessage(result === 'permission-required'
        ? '请允许安装此来源的应用，返回后点击“继续安装”。'
        : '已打开系统安装界面。如未完成安装，可点击“继续安装”。');
    } catch {
      if (mounted.current && !controller.signal.aborted) {
        setDownloaded(undefined);
        setMessage('下载或安装未完成，请检查网络、存储空间和安装权限后重试。');
      }
    } finally {
      installLock.current = false;
      downloadController.current = undefined;
      if (mounted.current) { setInstallBusy(false); setDownloadProgress(undefined); }
    }
  }
  function later() { if (installLock.current) return; if (update) void dismissAppUpdate(update).catch(() => undefined); setUpdate(undefined); }
  const isErrorMessage = message.includes('未完成') || message.includes('无法');
  const isWarningMessage = message.includes('允许安装此来源');
  return <>
    <BottomSheet accessibilityLabel="会员到期提醒" visible={Boolean(reminder && safe && !manual && !authBlocked)} onClose={() => setReminder(undefined)}>
      {reminder ? (
        <View style={styles.sheetStack}>
          <View style={styles.sheetCard}>
            <View style={styles.cardHeader}>
              <View style={styles.headerLead}>
                <View style={[styles.tier2Icon, reminder.phase === 'expired' ? styles.iconRed : styles.iconAmber]}>
                  <Crown color={reminder.phase === 'expired' ? colors.destructive : colors.accent} size={16} strokeWidth={1.8} />
                </View>
                <AppText style={styles.sheetTitle} variant="sectionTitle">
                  {reminder.phase === 'expired' ? '会员已到期' : '会员即将到期'}
                </AppText>
              </View>
              <View style={[styles.pill, reminder.phase === 'expired' ? styles.iconRed : styles.iconAmber]}>
                <AppText color={reminder.phase === 'expired' ? colors.destructive : colors.accent} style={styles.pillText} variant="micro">
                  {reminder.phase === 'expired' ? '已过期' : '即将到期'}
                </AppText>
              </View>
            </View>
            <View style={styles.kvBlock}>
              <AppText style={styles.tabular}>到期日期：{new Date(reminder.expiresAt).toLocaleDateString('zh-CN')}</AppText>
            </View>
            <AppText color={colors.mutedForeground} style={styles.intro} variant="caption">
              续费后可继续使用会员题库和服务，已有学习记录会为你保留。
            </AppText>
          </View>
          <Button onPress={() => { setReminder(undefined); router.push('/account/membership'); }}>去续费</Button>
          <Button onPress={() => setReminder(undefined)} variant="secondary">暂时不用</Button>
        </View>
      ) : null}
    </BottomSheet>
    {manual ? (
      <View style={styles.manualWrap}>
        <Button disabled={busy} onPress={() => { void check(); }} surface="grouped" variant="secondary">
          {busy ? '正在检查…' : '检查更新'}
        </Button>
        {message && !update ? (
          <AppText
            color={isErrorMessage ? colors.destructive : colors.mutedForeground}
            style={styles.manualMessage}
            variant="caption"
          >
            {message}
          </AppText>
        ) : null}
      </View>
    ) : null}
    <BottomSheet accessibilityLabel="发现新版本" visible={Boolean(update && safe && !reminder && (manual || !authBlocked))} onClose={later}>
      {update ? (
        <View style={styles.sheetStack}>
          <View style={styles.sheetCard}>
            <View style={styles.cardHeader}>
              <View style={styles.headerLead}>
                <View style={[styles.tier2Icon, styles.iconBlue]}>
                  <Download color={colors.primary} size={16} strokeWidth={1.8} />
                </View>
                <View style={styles.headerCopy}>
                  <AppText style={[styles.sheetTitle, styles.tabular]} variant="sectionTitle">
                    发现新版本 {update.version}
                  </AppText>
                  <AppText color={colors.mutedForeground} variant="micro">
                    {update.channel === 'ios-testflight'
                      ? '在 TestFlight 中更新测试版本。'
                      : update.channel === 'android-apk'
                        ? '前往官网下载新版，下载后按系统提示安装，保留账号与学习数据。'
                        : update.channel === 'android-test'
                          ? '在应用内下载新版，完成后由系统确认覆盖安装，保留账号与学习数据。'
                          : '前往 App Store 更新。'}
                  </AppText>
                </View>
              </View>
              <View style={[styles.pill, styles.iconBlue]}>
                <AppText color={colors.primary} style={styles.pillText} variant="micro">新版本</AppText>
              </View>
            </View>
            {update.notes ? (
              <ScrollView nestedScrollEnabled showsVerticalScrollIndicator style={styles.notesScroll}>
                <AppText style={styles.notes}>{update.notes}</AppText>
              </ScrollView>
            ) : null}
            {downloadProgress !== undefined ? (
              <View
                accessibilityRole="progressbar"
                accessibilityValue={{ min: 0, max: 100, now: Math.floor(downloadProgress * 100) }}
                style={styles.progressWrap}
              >
                <AppText style={styles.tabular} variant="caption">
                  正在下载 {Math.floor(downloadProgress * 100)}%
                </AppText>
                <View style={styles.track}>
                  <View style={[styles.trackFill, { width: `${Math.min(100, Math.max(0, downloadProgress * 100))}%` }]} />
                </View>
              </View>
            ) : null}
            {message ? (
              <View
                accessibilityRole={isErrorMessage ? 'alert' : undefined}
                style={[
                  styles.callout,
                  isErrorMessage ? styles.calloutError : isWarningMessage ? styles.calloutWarn : null,
                ]}
              >
                {isErrorMessage ? (
                  <AlertCircle color={colors.destructive} size={15} strokeWidth={1.8} />
                ) : isWarningMessage ? (
                  <AlertTriangle color={colors.accent} size={15} strokeWidth={1.8} />
                ) : null}
                <AppText
                  color={isErrorMessage ? colors.destructive : isWarningMessage ? '#8C4600' : colors.mutedForeground}
                  style={styles.calloutText}
                  variant="caption"
                >
                  {message}
                </AppText>
              </View>
            ) : null}
          </View>
          <Button disabled={installBusy} onPress={() => { void goUpdate(); }}>
            {installBusy
              ? downloadProgress !== undefined
                ? '正在下载…'
                : '正在准备安装…'
              : update.channel === 'android-apk'
                ? '立即更新'
                : Platform.OS === 'android'
                  ? downloaded
                    ? '继续安装'
                    : '下载并安装'
                  : '去更新'}
          </Button>
          {downloadProgress !== undefined ? (
            <Button onPress={() => downloadController.current?.abort()} variant="secondary">取消下载</Button>
          ) : (
            <Button disabled={installBusy} onPress={later} variant="secondary">稍后再说</Button>
          )}
        </View>
      ) : null}
    </BottomSheet>
  </>;
}

const styles = StyleSheet.create({
  sheetStack: { gap: spacing[2.5] },
  sheetCard: {
    backgroundColor: colors.secondary,
    borderRadius: 18,
    gap: spacing[3],
    padding: spacing[4],
  },
  cardHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing[2.5],
    justifyContent: 'space-between',
  },
  headerLead: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: spacing[2.5],
    minWidth: 0,
  },
  headerCopy: { flex: 1, gap: 2, minWidth: 0 },
  sheetTitle: { flexShrink: 1, fontSize: 18, lineHeight: 24, letterSpacing: -0.3 },
  tier2Icon: {
    alignItems: 'center',
    borderRadius: 8.5,
    height: 30,
    justifyContent: 'center',
    width: 30,
  },
  iconBlue: { backgroundColor: 'rgba(0, 122, 255, 0.11)' },
  iconAmber: { backgroundColor: 'rgba(201, 96, 0, 0.11)' },
  iconRed: { backgroundColor: 'rgba(215, 0, 21, 0.10)' },
  pill: {
    alignItems: 'center',
    borderRadius: radii.full,
    height: 24,
    justifyContent: 'center',
    paddingHorizontal: 9,
  },
  pillText: { fontVariant: ['tabular-nums'], fontWeight: '600' },
  kvBlock: {
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing[2.5],
  },
  tabular: { fontVariant: ['tabular-nums'] },
  intro: { lineHeight: 19.5 },
  notesScroll: {
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    maxHeight: 216,
    paddingTop: spacing[2.5],
  },
  notes: { color: '#3A3A3C', fontSize: 14, lineHeight: 21 },
  progressWrap: { gap: spacing[1.5] },
  track: {
    backgroundColor: 'rgba(60, 60, 67, 0.12)',
    borderRadius: radii.full,
    height: 6,
    overflow: 'hidden',
  },
  trackFill: {
    backgroundColor: colors.primary,
    borderRadius: radii.full,
    height: '100%',
  },
  callout: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing[2],
  },
  calloutError: {
    backgroundColor: '#FFF5F5',
    borderColor: 'rgba(215, 0, 21, 0.18)',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  calloutWarn: {
    backgroundColor: '#FFF8EB',
    borderColor: 'rgba(201, 96, 0, 0.20)',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  calloutText: { flex: 1, lineHeight: 19 },
  manualWrap: { gap: spacing[2] },
  manualMessage: { textAlign: 'center' },
});
