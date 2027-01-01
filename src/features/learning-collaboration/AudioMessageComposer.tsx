import { TeachingFilePicker } from './TeachingFilePicker';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Platform, StyleSheet, TextInput, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { AppText, Button } from '@/components/ui';
import { Trash2 } from '@/components/ui/icons';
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
  variant?: 'card' | 'docked';
  surface?: 'default' | 'inset';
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
  variant = 'card',
  surface = 'default',
}: ComposerProps) {
  const session = useRef(Crypto.randomUUID()).current;
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [files, setFiles] = useState<string[]>([]);
  const [recording, setRecording] = useState<RecordingAsset>();
  const [attachmentSession, setAttachmentSession] = useState(0);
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
      const mediaIds: string[] = [...files];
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
      setText(''); setFiles([]); setAttachmentSession(current => current + 1); setRecording(undefined); uploaded.current = undefined; uploadRequest.current = undefined; recordingRepository.cleanupSession(session);
    } catch { setError(files.length ? '未发送成功，已保留附件和填写内容，请重试。' : '未发送成功，文字和录音已保留，请重试。'); }
    finally { sending.current = false; setBusy(false); }
  }

  const canSend = !busy && !recordingActive && !attachmentBusy && Boolean(text.trim() || recording || files.length);
  const docked = variant === 'docked';
  const inset = surface === 'inset';
  const hasAttachments = Boolean(recording);

  const attachmentTray = hasAttachments ? (
    <View style={[styles.attachments, docked && styles.dockedAttachments, inset && styles.insetAttachments]}>
      {recording ? (
        <View style={[styles.audioPreview, docked && styles.dockedAudioPreview]}>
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
    </View>
  ) : null;

  return (
    <View style={[styles.root, docked && styles.dockedRoot]}>
      {error ? (
        <AppText accessibilityRole="alert" color={colors.destructive} variant="caption" style={docked ? styles.dockedError : undefined}>
          {error}
        </AppText>
      ) : null}
      {docked ? attachmentTray : null}
      <View
        style={[
          styles.composerBox,
          inset ? styles.composerInset : styles.composerSurface,
          docked && styles.composerDocked,
          focused ? styles.composerFocused : null,
        ]}
      >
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
          style={[styles.input, docked && styles.dockedInput]}
        />
        {!docked ? attachmentTray : null}
        {allowFiles ? <TeachingFilePicker key={attachmentSession} disabled={busy || recordingActive} ids={files}
          onChange={setFiles} onBusy={setAttachmentBusy} /> : null}
        <View style={[styles.toolbar, docked && styles.dockedToolbar]} testID="audio-composer-toolbar">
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
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing[2] },
  dockedRoot: { gap: 8 },
  composerBox: {
    borderColor: 'transparent',
    borderRadius: 16,
    borderWidth: 1.25,
    overflow: 'hidden',
  },
  composerSurface: {
    backgroundColor: '#F5F5F7',
  },
  composerInset: {
    backgroundColor: '#FFFFFF',
    borderColor: 'rgba(60, 60, 67, 0.08)',
  },
  composerDocked: {
    backgroundColor: '#F5F5F7',
    borderRadius: 20,
    borderColor: 'rgba(60, 60, 67, 0.08)',
  },
  composerFocused: {
    borderColor: 'rgba(0, 122, 255, 0.45)',
  },
  input: {
    ...Platform.select({ web: { outlineWidth: 0, outlineStyle: 'solid' as const } }),
    color: colors.foreground,
    fontSize: 15.5,
    lineHeight: 22,
    minHeight: 74,
    maxHeight: 190,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    textAlignVertical: 'top',
  },
  dockedInput: {
    minHeight: 40,
    maxHeight: 116,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 6,
    lineHeight: 21,
  },
  attachments: {
    backgroundColor: 'rgba(60, 60, 67, 0.04)',
    borderTopColor: 'rgba(60, 60, 67, 0.09)',
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: spacing[2],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2.5],
  },
  insetAttachments: {
    backgroundColor: '#F5F5F7',
  },
  dockedAttachments: {
    backgroundColor: '#F5F5F7',
    borderTopWidth: 0,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  audioPreview: {
    gap: spacing[2],
    alignItems: 'flex-start',
  },
  dockedAudioPreview: {
    gap: 8,
  },
  audioPlayerWrap: {
    width: '100%',
  },
  file: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: radii.md,
    flexDirection: 'row',
    gap: spacing[2],
    paddingLeft: spacing[2.5],
    paddingRight: spacing[1],
    paddingVertical: spacing[1.5],
  },
  dockedFile: {
    backgroundColor: '#FFFFFF',
  },
  fileBadge: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: 'rgba(0, 122, 255, 0.10)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  filename: { color: colors.foreground, flex: 1, minWidth: 0, fontWeight: '500' },
  toolbar: {
    alignItems: 'center',
    borderTopColor: 'rgba(60, 60, 67, 0.09)',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[2],
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  dockedToolbar: {
    borderTopWidth: 0,
    paddingHorizontal: 8,
    paddingTop: 2,
    paddingBottom: 7,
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
    minWidth: 78,
  },
  dockedError: {
    paddingHorizontal: 4,
  },
});
