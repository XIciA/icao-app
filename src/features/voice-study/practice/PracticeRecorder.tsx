import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { AppText, Button } from '@/components/ui';
import { TeachingRecordingControl } from '@/features/learning-collaboration/TeachingRecordingControl';
import { recordingRepository } from '@/features/question-bank/recording/recording-repository';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { StudyAudioPlayer } from '@/features/question-bank/components/StudyAudioPlayer';
import {
  acceptAiConsent,
  hasAiConsent,
  transcribeRecording,
} from '@/features/ai/ai-client.native';
import { captureCollaborationOwner } from '@/features/learning-collaboration/client';
export function PracticeRecorder({
  onSave,
  label,
}: {
  onSave: (asset: RecordingAsset, text: string) => Promise<void>;
  label: string;
}) {
  const session = useRef(randomUUID()).current,
    operation = useRef<{ id: string; asset: string } | undefined>(undefined);
  const [asset, setAsset] = useState<RecordingAsset>(),
    [busy, setBusy] = useState(false),
    [text, setText] = useState(''),
    [error, setError] = useState(''),
    [consented, setConsented] = useState(false);
  useEffect(
    () => () => {
      recordingRepository.cleanupSession(session);
    },
    [session],
  );
  async function submit(value: RecordingAsset) {
    const assertOwner = captureCollaborationOwner();
    setAsset(value);
    setBusy(true);
    setError('');
    try {
      if (operation.current?.asset !== value.id)
        operation.current = { id: randomUUID(), asset: value.id };
      const result = await transcribeRecording(
        value.uri,
        undefined,
        operation.current.id,
      );
      assertOwner();
      if (!result.transcript.trim()) throw new Error('没有识别到文字，请重录');
      setText(result.transcript);
      await onSave(value, result.transcript);
      assertOwner();
    } catch (e) {
      setError(e instanceof Error ? e.message : '未保存，请重试');
      throw e;
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 12 }}>
      <AppText variant="cardTitle">{label}</AppText>
      {!consented ? (
        <>
          <AppText variant="caption">
            录音将上传用于转写与保存，文字仅供查看；录音结束后自动保存。
          </AppText>
          <Button
            onPress={() => {
              setBusy(true);
              void (async () => {
                if (!(await hasAiConsent())) await acceptAiConsent();
                setConsented(true);
              })()
                .catch(() => setError('暂时无法开启录音'))
                .finally(() => setBusy(false));
            }}
            disabled={busy}
          >
            同意并开启录音
          </Button>
        </>
      ) : (
        <TeachingRecordingControl
          sessionId={session}
          recording={asset}
          disabled={busy}
          onRecorded={submit}
          onClear={() => setAsset(undefined)}
          onInteractionChange={() => undefined}
        />
      )}
      {text ? <AppText>{text}</AppText> : null}
      {asset ? (
        <StudyAudioPlayer
          uri={asset.uri}
          label="原始录音"
          playbackKey={asset.id}
          durationHint={asset.durationMillis / 1000}
        />
      ) : null}
      {error ? (
        <>
          <AppText accessibilityRole="alert">{error}</AppText>
          {asset ? (
            <Button
              disabled={busy}
              variant="outline"
              onPress={() => {
                void submit(asset).catch(() => undefined);
              }}
            >
              重试保存
            </Button>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
