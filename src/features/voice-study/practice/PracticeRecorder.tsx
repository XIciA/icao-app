import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { AppText, Button } from '@/components/ui';
import { AI_REVIEW_CONSENT_DESCRIPTION } from '@/features/ai/ai-consent-description';
import { TeachingRecordingControl } from '@/features/learning-collaboration/TeachingRecordingControl';
import { recordingRepository } from '@/features/question-bank/recording/recording-repository';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { StudyAudioPlayer } from '@/features/question-bank/components/StudyAudioPlayer';
import {
  acceptAiConsent,
  hasAiConsent,
  lookupAiOperation,
  transcribePracticeRecording,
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
    operation = useRef<{ id: string; asset: string; text?: string } | undefined>(undefined),
    pending = useRef<AbortController | undefined>(undefined);
  const [asset, setAsset] = useState<RecordingAsset>(),
    [busy, setBusy] = useState(false),
    [text, setText] = useState(''),
    [error, setError] = useState(''),
    [consented, setConsented] = useState(false);
  useEffect(
    () => () => {
      pending.current?.abort();
      recordingRepository.cleanupSession(session);
    },
    [session],
  );
  async function submit(value: RecordingAsset) {
    if (pending.current) return;
    const assertOwner = captureCollaborationOwner();
    const controller = new AbortController();
    pending.current = controller;
    setAsset(value);
    setBusy(true);
    setError('');
    try {
      if (operation.current?.asset !== value.id) {
        setText('');
        operation.current = { id: randomUUID(), asset: value.id };
      } else if (!operation.current.text) {
        // A lost response may already have been charged. Only a released
        // operation may be replaced, never an uncertain or pending one.
        const existing = await lookupAiOperation(operation.current.id, controller.signal);
        assertOwner();
        if (existing.state === 'released') operation.current.id = randomUUID();
        if (existing.state === 'completed' && existing.capability === 'transcription' && 'transcript' in existing.result)
          operation.current.text = existing.result.transcript;
      }
      const current = operation.current;
      current.text ??= (await transcribePracticeRecording(value.uri, controller.signal, current.id)).transcript;
      assertOwner();
      if (controller.signal.aborted) return;
      if (!current.text.trim()) throw new Error('没有听清，请重新录音。');
      setText(current.text);
      await onSave(value, current.text);
      assertOwner();
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error && /[\u4e00-\u9fff]/u.test(e.message) ? e.message : '未保存，请重试。');
      throw e;
    } finally {
      pending.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <View style={{ gap: 12 }}>
      <AppText variant="cardTitle">{label}</AppText>
      {!consented ? (
        <>
          <AppText variant="caption">
            录音将发送至火山方舟识别语音。录音结束后自动保存，仅语音识别消耗 AI 点数，不会自动生成点评或总评。
          </AppText>
          <AppText variant="caption">{AI_REVIEW_CONSENT_DESCRIPTION}</AppText>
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
