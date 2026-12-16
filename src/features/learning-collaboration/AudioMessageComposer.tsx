import { TeachingFilePicker } from './TeachingFilePicker';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Platform, StyleSheet, TextInput, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { AppText, Button } from '@/components/ui';
import { FileText, Trash2 } from '@/components/ui/icons';
import { TeachingRecordingControl } from './TeachingRecordingControl';
import { StudyAudioPlayer } from '@/features/question-bank/components/StudyAudioPlayer';
import { recordingRepository } from '@/features/question-bank/recording/recording-repository';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { colors, radii, spacing } from '@/theme';
import { getNativeCommerceEnvironmentState, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment.native';
import { captureCollaborationOwner } from './client';
import { uploadCollaborationAudio } from './recording-archive';

type ComposerProps = {
  allowFiles?: boolean;
  onSubmit: (text: string, mediaIds: string[]) => Promise<void>;
  label?: string;
  placeholder?: string;
};

export function AudioMessageComposer(props: ComposerProps) {
  const owner = useSyncExternalStore(subscribeNativeCommerceEnvironment, getNativeCommerceEnvironmentState, getNativeCommerceEnvironmentState);
  return <OwnedAudioMessageComposer key={`${owner.accountId}:${owner.generation}`} {...props} />;
}

function OwnedAudioMessageComposer({
  onSubmit,
  allowFiles = false,
  label = '发送',
  placeholder = '写下你的问题或回复，也可以录一段语音…',
}: ComposerProps) {
  const session = useRef(Crypto.randomUUID()).current;
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const [recording, setRecording] = useState<RecordingAsset>();
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recordingActive, setRecordingActive] = useState(false);
  const [error, setError] = useState('');
  const uploaded = useRef<{ asset: string; id: string } | undefined>(undefined);
  const uploadRequest = useRef<{ asset: string; id: string } | undefined>(undefined);
  const sending = useRef(false);

  useEffect(() => () => { recordingRepository.cleanupSession(session); }, [session]);

  async function submit() {
    if (sending.current || recordingActive || attachmentBusy || (!text.trim() && !recording && !files.length)) return;
    const assertOwner = captureCollaborationOwner();
    sending.current = true; setBusy(true); setError('');
    try {
      const mediaIds: string[] = files.map(f => f.id);
      if (recording) {
        if (uploaded.current?.asset !== recording.id) {
          if (uploadRequest.current?.asset !== recording.id) uploadRequest.current = { asset: recording.id, id: Crypto.randomUUID() };
          const media = await uploadCollaborationAudio(recording, uploadRequest.current.id);
          uploaded.current = { asset: recording.id, id: media.id };
        }
        mediaIds.push(uploaded.current!.id);
      }
      assertOwner();
      await onSubmit(text.trim(), mediaIds);
      assertOwner();
      setText(''); setFiles([]); setRecording(undefined); uploaded.current = undefined; uploadRequest.current = undefined; recordingRepository.cleanupSession(session);
    } catch { setError('未发送成功，文字和录音已保留，请重试。'); }
    finally { sending.current = false; setBusy(false); }
  }

  const canSend = !busy && !recordingActive && !attachmentBusy && Boolean(text.trim() || recording || files.length);

  return (
    <View style={styles.root}>
      <View style={[styles.composerBox, focused ? styles.composerFocused : null]}>
        <TextInput
          accessibilityLabel="文字内容"
          placeholder={placeholder}
          placeholderTextColor={colors.tertiary}
          multiline
          value={text}
          onChangeText={setText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          editable={!busy}
          maxLength={10000}
          style={styles.input}
        />
        {recording || files.length > 0 ? (
          <View style={styles.attachments}>
            {recording ? (
              <View style={styles.audioPreview}>
                <View style={styles.audioPlayerWrap}>
                  <StudyAudioPlayer uri={recording.uri} label="我的语音" playbackKey={recording.id} durationHint={recording.durationMillis / 1000} />
                </View>
                <Button
                  size="sm"
                  variant="softDestructive"
                  leading={<Trash2 size={13} color={colors.destructive} />}
                  disabled={busy || recordingActive}
                  onPress={() => {
                    recordingRepository.discard(recording);
                    setRecording(undefined);
                    uploaded.current = undefined;
                  }}
                >
                  移除语音
                </Button>
              </View>
            ) : null}
            {files.map((f) => (
              <View key={f.id} style={styles.file}>
                <FileText size={15} color={colors.primary} />
                <AppText style={styles.filename} numberOfLines={2} variant="caption">
                  {f.name}
                </AppText>
                <Button
                  size="sm"
                  variant="ghost"
                  textColor={colors.destructive}
                  disabled={busy}
                  onPress={() => setFiles((v) => v.filter((x) => x.id !== f.id))}
                >
                  移除附件
                </Button>
              </View>
            ))}
          </View>
        ) : null}
        <View style={styles.toolbar} testID="audio-composer-toolbar">
          <View style={styles.toolbarLeft} testID="audio-composer-tools">
            <TeachingRecordingControl
              disabled={busy || attachmentBusy}
              sessionId={session}
              recording={recording}
              onRecorded={(asset) => {
                setRecording(asset);
                uploaded.current = undefined;
              }}
              onClear={() => setRecording(undefined)}
              onInteractionChange={setRecordingActive}
            />
            {allowFiles ? (
              <TeachingFilePicker
                onBusy={setAttachmentBusy}
                disabled={busy || files.length >= 9}
                onUploaded={(id, name) => setFiles((v) => [...v, { id, name }])}
              />
            ) : null}
          </View>
          <View style={styles.toolbarRight} testID="audio-composer-submit">
            <Button
              size="sm"
              style={styles.sendButton}
              disabled={!canSend}
              loading={busy}
              onPress={() => { void submit(); }}
            >
              {busy ? '正在发送…' : label}
            </Button>
          </View>
        </View>
      </View>
      {error ? (
        <AppText accessibilityRole="alert" color={colors.destructive} variant="caption">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing[2] },
  composerBox: {
    backgroundColor: colors.card,
    borderColor: 'rgba(60, 60, 67, 0.16)',
    borderRadius: radii.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  composerFocused: {
    borderColor: colors.primary,
  },
  input: {
    ...Platform.select({ web: { outlineWidth: 0, outlineStyle: 'solid' as const } }),
    color: colors.foreground,
    fontSize: 15.5,
    lineHeight: 22,
    minHeight: 84,
    maxHeight: 200,
    paddingHorizontal: spacing[3.5],
    paddingTop: spacing[3],
    paddingBottom: spacing[2.5],
    textAlignVertical: 'top',
  },
  attachments: {
    backgroundColor: colors.secondary,
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: spacing[2],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2.5],
  },
  audioPreview: {
    gap: spacing[2],
    alignItems: 'flex-start',
  },
  audioPlayerWrap: {
    width: '100%',
  },
  file: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radii.sm,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing[2],
    paddingLeft: spacing[2.5],
    paddingRight: spacing[1],
    paddingVertical: spacing[1.5],
  },
  filename: { color: colors.foreground, flex: 1, minWidth: 0 },
  toolbar: {
    alignItems: 'flex-end',
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[2],
    justifyContent: 'space-between',
    paddingHorizontal: spacing[2.5],
    paddingVertical: spacing[2],
  },
  toolbarLeft: {
    alignItems: 'center',
    flexDirection: 'row',
    flexGrow: 1,
    flexShrink: 1,
    flexWrap: 'wrap',
    gap: spacing[2],
    minWidth: 0,
  },
  toolbarRight: {
    flexShrink: 0,
    marginLeft: 'auto',
  },
  sendButton: {
    minWidth: 82,
  },
});
