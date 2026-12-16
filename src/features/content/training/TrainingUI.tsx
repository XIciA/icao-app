import { Asset } from 'expo-asset';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { StudyAudioPlayer } from '@/features/question-bank/components/StudyAudioPlayer';
import { colors, radii, spacing } from '@/theme';
import { trainingAudioAssets } from './audio-assets';
import { emergencyAudioAssets } from './emergency-audio-assets';

export function DrillAudio({ id, name, auto, onPlayed }: {
  id: string; name: string; auto: boolean; onPlayed: () => void;
}) {
  const [uri, setUri] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setFailed(false); setUri(undefined);
    void (async () => {
      const asset = await Asset.fromModule(trainingAudioAssets[id] ?? emergencyAudioAssets[id]).downloadAsync();
      if (active) setUri(asset.localUri ?? asset.uri);
    })().catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [id, attempt]);
  return <StudyAudioPlayer key={attempt} label={name} generatedAudio uri={uri} playbackKey={`training:${id}`}
    autoPlayRequest={auto ? 1 : 0} resolving={!uri && !failed} resourceError={failed ? '音频未能加载，请重试' : undefined}
    onPlayed={onPlayed} onRetry={() => setAttempt(n => n + 1)} />;
}

export function Choices<T extends string>({ options, value, change, disabled }: {
  options: readonly T[]; value?: T; change: (next: T) => void; disabled?: boolean;
}) {
  return <View style={s.choices}>{options.map(option => <Pressable key={option} accessibilityRole="button"
    disabled={disabled} accessibilityState={{ selected: option === value, disabled }} onPress={() => change(option)}
    style={[s.choice, option === value && s.selected]}>
    <AppText variant="button" color={option === value ? colors.foreground : colors.mutedForeground}>{option}</AppText>
  </Pressable>)}</View>;
}

export function Meter({ done, total }: { done: number; total: number }) {
  return <View style={s.track} accessibilityRole="progressbar" accessibilityLabel="练习进度" accessibilityValue={{ min: 0, now: done, max: total }}>
    {!!done && <View style={[s.fill, { width: `${done / total * 100}%` }]} />}
  </View>;
}

export const s = StyleSheet.create({
  page: { gap: spacing[4], paddingTop: spacing[4], paddingBottom: 64, width: '100%', maxWidth: 700, alignSelf: 'center' },
  section: { gap: spacing[4], backgroundColor: colors.card, borderRadius: radii.xl },
  list: { backgroundColor: colors.card, borderRadius: radii.xl, paddingHorizontal: spacing[4] },
  row: { flexDirection: 'row', gap: spacing[3], justifyContent: 'space-between', alignItems: 'center' },
  line: { paddingVertical: spacing[4], minHeight: 48 },
  separator: { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth },
  icon: { width: 38, height: 38, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center' },
  stack: { gap: spacing[1], flex: 1 },
  track: { backgroundColor: colors.border, height: 5, borderRadius: radii.full, overflow: 'hidden' },
  fill: { height: 5, borderRadius: radii.full, backgroundColor: colors.primary },
  choices: { flexDirection: 'row', padding: 3, borderRadius: radii.md, backgroundColor: colors.border },
  choice: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: spacing[2], minHeight: 42, borderRadius: radii.sm },
  selected: { backgroundColor: colors.card },
  panel: { backgroundColor: colors.primary06, borderRadius: radii.md, padding: spacing[4], gap: spacing[2] },
  center: { textAlign: 'center' },
  flex: { flex: 1 },
  pressed: { opacity: 0.65 },
});
