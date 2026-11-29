import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, BottomSheet, Button } from '@/components/ui';
import { Mic, MicOff, PhoneOff } from '@/components/ui/icons';
import { colors, radii, spacing } from '@/theme';
import { acceptAiConsent, hasAiConsent } from '@/features/ai/ai-client.native';
import { prepareVoiceSessionAudio, startVoiceSession, stopVoiceSession, subscribeVoiceSession, toggleVoiceMute, voiceSnapshot } from './voice-session';

export function VoiceStudyPanel({ mode = 'free', compact = false, consentRequestKey }: { mode?: 'free' | 'opi' | 'agent'; compact?: boolean; consentRequestKey?: string }) {
  const state = useSyncExternalStore(subscribeVoiceSession, voiceSnapshot, voiceSnapshot);
  const [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const active = state.status === 'connected' || state.status === 'connecting';
  const handledConsentRequest = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (mode !== 'opi' || !consentRequestKey || active || handledConsentRequest.current === consentRequestKey) return;
    handledConsentRequest.current = consentRequestKey; setConfirm(true);
  }, [mode, consentRequestKey, active]);
  async function connect() {
    setBusy(true); setError('');
    try { await prepareVoiceSessionAudio(); if (!await hasAiConsent()) await acceptAiConsent(); setConfirm(false); await startVoiceSession(mode); }
    catch { setError('暂时无法开启语音，请检查登录状态后重试。'); }
    finally { setBusy(false); }
  }
  return <>
    <View style={[styles.panel, compact && styles.compact]}>
      <View style={styles.row}>
        <AppText variant="button">{mode === 'opi' ? 'OPI AI 对练' : mode === 'agent' ? '语音学习' : 'AI 语音对练'}</AppText>
        {active ? <View style={styles.row}>
          <Pressable accessibilityLabel={state.muted ? '恢复麦克风' : '静音麦克风'} onPress={() => { void toggleVoiceMute(); }} style={styles.control}>{state.muted ? <MicOff color={colors.foreground} size={20} /> : <Mic color={colors.primary} size={20} />}</Pressable>
          <Pressable accessibilityLabel="结束语音通话" onPress={() => { void stopVoiceSession(); }} style={styles.control}><PhoneOff color={colors.destructive} size={20} /></Pressable>
        </View> : <Button size="sm" onPress={() => setConfirm(true)}>开始通话</Button>}
      </View>
      {state.message || error ? <AppText variant="caption">{error || state.message}</AppText> : null}
      {!compact && state.transcript ? <AppText>{state.transcript}</AppText> : null}
    </View>
    <BottomSheet visible={confirm} onClose={() => { if (!busy) setConfirm(false); }}>
      <View style={{ gap: spacing[3] }}>
        <AppText variant="sectionTitle">开启语音对练</AppText>
        <AppText>通话期间，麦克风声音及当前练习内容将经服务器发送给豆包实时语音服务，用于理解与回复。你可以随时静音或结束通话。</AppText>
        <AppText>{mode === 'free' ? '自由通话不会写入题目学习记录。' : '题目作答的录音和文字会保存在学习记录中。现有 AI 评分按原有规则处理；语音老师不会替代正式考试评分。'}</AppText>
        <Button disabled={busy} onPress={() => { void connect(); }}>同意并开始</Button>
        <Button disabled={busy} variant="outline" onPress={() => setConfirm(false)}>暂不开启</Button>
      </View>
    </BottomSheet>
  </>;
}
const styles = StyleSheet.create({
  panel: { padding: spacing[4], gap: spacing[2], borderRadius: radii.xl, backgroundColor: colors.card },
  compact: { paddingVertical: spacing[2], paddingHorizontal: spacing[3] },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] },
  control: { padding: spacing[2], borderRadius: radii.full },
});
