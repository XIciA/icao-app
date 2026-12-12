import { StyleSheet, View } from 'react-native';
import { AppText, Button } from '@/components/ui';
import { Mic, Square } from '@/components/ui/icons';
import { SpeakingRecordingControllerHost } from '@/features/question-bank/recording/use-speaking-recording-controller';
import type { RecordingAsset, RecordingCommitHandler } from '@/features/question-bank/recording/types';
import { colors, spacing } from '@/theme';

type Props = { sessionId: string; recording?: RecordingAsset; disabled?: boolean; onRecorded: RecordingCommitHandler; onClear: () => void; onInteractionChange: (active: boolean) => void };
export function TeachingRecordingControl({ disabled, ...props }: Props) {
  return <SpeakingRecordingControllerHost cardId="teaching-message" {...props}>{controller => {
    const recording = controller.phase === 'recording';
    const busy = ['requestingPermission', 'preparing', 'finalizing'].includes(controller.phase);
    const label = busy ? controller.phase === 'finalizing' ? '正在保存' : '正在准备' : recording ? `停止录音 · ${Math.floor(controller.durationMillis / 1000)} 秒` : controller.asset ? '重新录音' : '录音';
    return <View style={styles.root}><View style={styles.actions}><Button variant={recording ? 'destructive' : 'outline'} disabled={disabled || busy} leading={recording ? <Square size={16} color={colors.primaryForeground} /> : <Mic size={16} color={colors.foreground} />} onPress={() => { if (recording) void controller.pressOut(); else { props.onInteractionChange(true); controller.pressIn(); } }}>{label}</Button>{controller.permissionDenied ? <Button variant="outline" disabled={disabled || busy} onPress={() => void controller.retryPermission()}>允许麦克风</Button> : null}</View>{controller.error ? <AppText accessibilityRole="alert" color={colors.destructive} variant="caption">{controller.permissionDenied ? '请允许使用麦克风后重试。' : controller.asset ? '录音未完成，原录音已保留。' : '录音未完成，请重试。'}</AppText> : null}</View>;
  }}</SpeakingRecordingControllerHost>;
}
const styles = StyleSheet.create({ root: { gap: spacing[2] }, actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing[2] } });
