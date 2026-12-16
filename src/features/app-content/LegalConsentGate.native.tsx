import type { LegalConsentStatus } from '@icao/contracts/app-content';
import { usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';

import { TopBar } from '@/components/navigation/TopBar';
import { AppModal } from '@/components/platform/AppModal';
import { AppText, Button, Screen } from '@/components/ui';
import { ApiClientError } from '@/platform/api-client';
import { colors } from '@/theme';
import { ChevronRight, FileText, ShieldCheck } from '@/components/ui/icons';
import { RecordIcon } from '@/components/visual/ServiceIcon';
import { acceptLegalDocuments, getLegalConsentStatus } from './legal-consent.native';
import { LegalDocumentBody } from './LegalDocumentBody.native';

type Props = {
  accountId?: string;
  status?: LegalConsentStatus;
  onStatus(status: LegalConsentStatus): void;
  onSignOut(): Promise<void>;
};

export function LegalConsentGate({ accountId, status, onStatus, onSignOut }: Props) {
  const pathname = usePathname();
  const [document, setDocument] = useState<'agreement' | 'privacy'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const actionRef = useRef(false);
  const initialCheckAccount = useRef<string | undefined>(undefined);
  const visible = !!accountId && status?.accountId === accountId && status.required;
  const safeToCheck = ['/', '/profile', '/discover', '/account/settings'].includes(pathname);

  useEffect(() => { setDocument(undefined); setError(''); }, [accountId, status?.agreement.version, status?.privacy.version]);
  useEffect(() => {
    if (!accountId || !safeToCheck || visible) return;
    let active = true;
    let checking = false;
    async function check() {
      if (checking) return;
      checking = true;
      try {
        const next = await getLegalConsentStatus(accountId!);
        // A late background response cannot open a modal after the user starts a question or recording.
        if (active) onStatus(next);
      } catch { /* Keep the last confirmed state; recheck on the next safe entry or foreground. */ }
      finally { checking = false; }
    }
    if (initialCheckAccount.current !== accountId) initialCheckAccount.current = accountId;
    else void check();
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') void check(); });
    return () => { active = false; foreground.remove(); };
  }, [accountId, onStatus, pathname, safeToCheck, visible]);

  async function confirm() {
    if (!status || !visible || actionRef.current) return;
    actionRef.current = true;
    setBusy(true);
    setError('');
    try {
      const receipt = await acceptLegalDocuments(status.accountId, status);
      onStatus({ ...status, required: false, receipt });
    } catch (cause) {
      if (cause instanceof ApiClientError && cause.code === 'legal_version_changed') {
        try { onStatus(await getLegalConsentStatus(status.accountId)); }
        catch { /* Retain the exact currently displayed documents until a refresh succeeds. */ }
        setError('协议有新的更新，请查看后再次确认。');
      } else setError('暂时无法保存确认，请检查网络后重试。');
    } finally { actionRef.current = false; setBusy(false); }
  }

  async function decline() {
    if (actionRef.current) return;
    actionRef.current = true;
    setBusy(true);
    setError('');
    try { await onSignOut(); }
    catch { setError('退出未完成，请重试。'); }
    finally { actionRef.current = false; setBusy(false); }
  }

  if (!visible || !status) return null;
  return <AppModal animationType="fade" presentationStyle="fullScreen" visible onRequestClose={() => { if (!busy && document) setDocument(undefined); }}>
    <Screen canvas={document ? undefined : '#f2f2f7'} contentStyle={document ? styles.documentScreen : styles.screen} scroll header={document ? <TopBar onBack={() => setDocument(undefined)} title={status[document].title} /> : undefined}>
      {document ? <>
        <LegalDocumentBody document={status[document]} />
      </> : <View style={styles.content}>
        <View style={styles.head}>
          <RecordIcon icon={ShieldCheck} color={status.receipt ? colors.primary : '#636366'} size={60} />
          <AppText accessibilityRole="header" style={styles.title}>{status.receipt ? '协议已更新' : '确认用户协议'}</AppText>
          <AppText style={styles.description}>{status.receipt
            ? '请查看以下更新，确认后继续使用。'
            : '请阅读并同意用户协议与隐私政策后继续使用。'}</AppText>
        </View>
        {[...new Set([status.agreement.changeSummary, status.privacy.changeSummary].filter(Boolean))].map((summary) =>
          <View key={summary} style={styles.summary}><AppText style={styles.summaryText}>{summary}</AppText></View>)}
        <View style={styles.documents}>
          <Pressable accessibilityRole="button" onPress={() => setDocument('agreement')} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <RecordIcon icon={FileText} color={colors.primary} />
            <View style={styles.rowBody}>
              <AppText style={styles.rowText}>查看用户协议</AppText>
              <ChevronRight color="#c7c7cc" size={16} />
            </View>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setDocument('privacy')} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <RecordIcon icon={ShieldCheck} color="#248a3d" />
            <View style={[styles.rowBody, styles.separator]}>
              <AppText style={styles.rowText}>查看隐私政策</AppText>
              <ChevronRight color="#c7c7cc" size={16} />
            </View>
          </Pressable>
        </View>
        {error ? <View style={styles.error}><AppText accessibilityRole="alert" color={colors.destructive} variant="caption">{error}</AppText></View> : null}
        <Button disabled={busy} loading={busy} onPress={() => void confirm()} size="lg">同意并继续</Button>
        <Button disabled={busy} onPress={() => void decline()} textColor={colors.destructive} variant="ghost">不同意，退出登录</Button>
      </View>}
    </Screen>
  </AppModal>;
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 18, justifyContent: 'center', paddingTop: 20, paddingBottom: 40 },
  documentScreen: { paddingHorizontal: 0, paddingBottom: 48 },
  content: { alignSelf: 'center', width: '100%', maxWidth: 480, borderRadius: 24, backgroundColor: 'white', gap: 14, padding: 20, paddingTop: 24 },
  head: { alignItems: 'center', gap: 10 },
  title: { textAlign: 'center', fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -.48 },
  description: { maxWidth: 340, textAlign: 'center', fontSize: 14, lineHeight: 21.3, color: '#6e6e73' },
  summary: { backgroundColor: '#f5f5f7', borderRadius: 16, paddingVertical: 13, paddingHorizontal: 15 },
  summaryText: { fontSize: 13.5, lineHeight: 21, color: '#3a3a3c' },
  documents: { backgroundColor: '#f5f5f7', borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingLeft: 15 },
  rowBody: { flex: 1, flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 54, paddingRight: 15, paddingVertical: 12 },
  separator: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowText: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: '500' },
  pressed: { opacity: 0.74 },
  error: { paddingVertical: 13, paddingHorizontal: 14, borderRadius: 15, backgroundColor: '#fff5f5', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(215,0,21,.22)' },
});
