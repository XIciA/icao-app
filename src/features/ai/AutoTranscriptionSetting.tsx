import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Switch } from '@/components/ui/Switch';
import { AppText, Button } from '@/components/ui';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { colors, spacing } from '@/theme';
import { acceptAiConsent, hasAiConsent } from './ai-client.native';
import { autoTranscriptionAcknowledged, autoTranscriptionEnabled, autoTranscriptionOwnerKey, setAutoTranscriptionEnabled } from './auto-transcription.native';

export function AutoTranscriptionSetting() {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmOwner, setConfirmOwner] = useState<string>();
  const [error, setError] = useState('');
  useEffect(() => { let active = true; void autoTranscriptionEnabled().then((value) => { if (active) setEnabled(value); }); return () => { active = false; }; }, []);
  async function change(value: boolean, acceptedOwner?: string) {
    if (busy) return;
    const owner = autoTranscriptionOwnerKey();
    if (!owner || (acceptedOwner && acceptedOwner !== owner)) {
      setConfirmOwner(undefined);
      setError(owner ? '当前账号已切换，请重新设置自动转写。' : '请先登录后再开启自动转写。');
      return;
    }
    setBusy(true); setError('');
    try {
      if (value) {
        const consent = await hasAiConsent();
        const acknowledged = acceptedOwner || (consent && await autoTranscriptionAcknowledged());
        if (autoTranscriptionOwnerKey() !== owner) {
          setConfirmOwner(undefined);
          setError('当前账号已切换，请重新设置自动转写。');
          return;
        }
        if (!acknowledged) { setConfirmOwner(owner); return; }
        if (!consent) await acceptAiConsent();
      }
      await setAutoTranscriptionEnabled(value, owner);
      setEnabled(value); setConfirmOwner(undefined);
    } catch { setConfirmOwner(undefined); setError('设置未保存，请检查登录和网络后重试。'); }
    finally { setBusy(false); }
  }
  return <>
    <View style={{ paddingVertical: spacing[4], gap: spacing[2] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ gap: 3, flex: 1 }}>
          <AppText style={{ fontSize: 15.5, lineHeight: 21, fontWeight: '500' }}>录音结束后自动转写</AppText>
          <AppText variant="caption" color={colors.mutedForeground}>会消耗 AI 点数</AppText>
        </View>
        <Switch accessibilityLabel="录音后自动转写" disabled={busy} value={enabled} onValueChange={(value) => { void change(value); }} />
      </View>

      {error ? <AppText color={colors.destructive} variant="caption">{error}</AppText> : null}
    </View>
    <BottomSheet visible={Boolean(confirmOwner)} onClose={() => { if (!busy) setConfirmOwner(undefined); }}>
      <View style={{ gap: spacing[3] }}>
        <AppText variant="sectionTitle">开启录音后自动转写</AppText>
        <AppText>开启后，普通学习中新完成的录音会经服务器发送给腾讯云语音识别。暂存录音处理后删除，异常残留最长保留 24 小时。</AppText>
        <AppText>主动点击 AI评分时，回答文字及必要题目材料会发送给 DeepSeek 进行学习分析。回答和结果可随学习记录同步。你可随时关闭自动转写，或在“隐私与数据”撤回 AI 数据处理同意。</AppText>
        <Button disabled={busy} onPress={() => { if (confirmOwner) void change(true, confirmOwner); }}>同意并开启</Button>
        <Button disabled={busy} variant="outline" onPress={() => setConfirmOwner(undefined)}>暂不开启</Button>
      </View>
    </BottomSheet>
  </>;
}
