import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, type GestureType } from 'react-native-gesture-handler';
import { CheckCircle2, Mic, Square } from '@/components/ui/icons';
import { AppText, Button } from '@/components/ui';
import { colors } from '@/theme';
import { studyMaterial } from './study-material';
import { SpeakingRecordingControllerHost, type SpeakingRecordingController } from '../recording/use-speaking-recording-controller';
import type { RecordingAsset, RecordingCommitHandler } from '../recording/types';

function formatRecordingDuration(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

type Props = { cardId: string; sessionId: string; recording?: RecordingAsset; onRecorded: RecordingCommitHandler; onClear: () => void; onInteractionChange?: (active: boolean) => void; onRecordingIntent?: () => void; interactionGesture?: GestureType };
export function ExamSpeakingPractice(props: Props) {
  return <SpeakingRecordingControllerHost cardId={props.cardId} sessionId={props.sessionId} recording={props.recording} onClear={props.onClear} onRecorded={props.onRecorded} onInteractionChange={props.onInteractionChange}>
    {(controller) => <ExamRecordingControl {...props} controller={controller} />}
  </SpeakingRecordingControllerHost>;
}
function ExamRecordingControl({ controller, recording: committedRecording, onRecordingIntent, onInteractionChange, interactionGesture }: Props & { controller: SpeakingRecordingController }) {
  const recording = controller.phase === 'recording';
  const busy = ['requestingPermission', 'preparing', 'finalizing'].includes(controller.phase);
  const recordedAsset = !recording && !busy ? (controller.asset ?? committedRecording) : undefined;
  if (recordedAsset) {
    const duration = formatRecordingDuration(recordedAsset.durationMillis);
    return <View style={styles.root}>
      <View accessible accessibilityRole="text" accessibilityLabel={`已录音 ${duration}`} style={styles.recorded}>
        <CheckCircle2 color="#248A3D" size={18} strokeWidth={2.1} />
        <AppText color="#1D7A36" style={styles.recordedLabel}>已录音 · {duration}</AppText>
      </View>
    </View>;
  }
  const foreground = colors.primaryForeground;
  const label = busy
    ? (controller.phase === 'finalizing' ? '正在保存…' : '正在准备…')
    : recording
      ? `点击停止 · ${formatRecordingDuration(controller.durationMillis)}`
      : '开始口述作答';
  const control = <Pressable
    accessibilityRole="button"
    accessibilityLabel={recording ? '停止录音' : '开始录音'}
    disabled={busy}
    onPress={() => {
      if (busy) return;
      if (recording) { void controller.pressOut(); return; }
      onRecordingIntent?.();
      onInteractionChange?.(true);
      controller.pressIn();
    }}
    style={[styles.record, recording ? styles.recording : studyMaterial.primaryGradient]}
  >
    {recording ? <Square color={foreground} size={17} /> : <Mic color={foreground} size={17} />}
    <AppText color={foreground} style={styles.recordLabel} variant="button">{label}</AppText>
  </Pressable>;
  return <View style={styles.root}>
    {interactionGesture ? <GestureDetector gesture={interactionGesture}>{control}</GestureDetector> : control}
    {controller.error ? <AppText color={colors.destructive} variant="caption">
      {controller.permissionDenied ? '需要麦克风权限；也可以不作答，继续下一题。' : '录音未完成，可以重试或继续下一题。'}
    </AppText> : null}
    {controller.permissionDenied ? <Button variant="outline" size="sm" onPress={() => { void controller.retryPermission(); }}>重新授权麦克风</Button> : null}
  </View>;
}
const styles = StyleSheet.create({
  root: { gap: 8 },
  record: { ...studyMaterial.blueControl, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, minHeight: 48, paddingHorizontal: 16 },
  recordLabel: { fontVariant: ['tabular-nums'] },
  recording: { ...studyMaterial.recordingGradient, backgroundColor: colors.destructive, boxShadow: 'none' },
  recorded: {
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(36, 138, 61, 0.10)',
  },
  recordedLabel: { fontSize: 15, lineHeight: 20, fontWeight: '600', letterSpacing: -0.15, fontVariant: ['tabular-nums'] },
});
