import { TeachingFilePicker } from './TeachingFilePicker';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { AppText, Button } from '@/components/ui';
import { ExamSpeakingPractice } from '@/features/question-bank/components/ExamSpeakingPractice.native';
import { StudyAudioPlayer } from '@/features/question-bank/components/StudyAudioPlayer';
import { recordingRepository } from '@/features/question-bank/recording/recording-repository';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { colors, radii, spacing } from '@/theme';
import { getNativeCommerceEnvironmentState, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment.native';
import { captureCollaborationOwner } from './client';
import { uploadCollaborationAudio } from './recording-archive';
type ComposerProps = { allowFiles?:boolean; onSubmit: (text: string, mediaIds: string[]) => Promise<void>; label?: string; placeholder?: string };
export function AudioMessageComposer(props: ComposerProps) {
  const owner = useSyncExternalStore(subscribeNativeCommerceEnvironment, getNativeCommerceEnvironmentState, getNativeCommerceEnvironmentState);
  return <OwnedAudioMessageComposer key={`${owner.accountId}:${owner.generation}`} {...props}/>;
}
function OwnedAudioMessageComposer({ onSubmit, allowFiles=false, label = '发送', placeholder = '写下你的问题或回复，也可以录一段语音…' }: ComposerProps) {
  const session = useRef(Crypto.randomUUID()).current;
  const [text, setText] = useState('');
  const [files,setFiles]=useState<{id:string;name:string}[]>([]);
  const [recording, setRecording] = useState<RecordingAsset>();
  const [attachmentBusy,setAttachmentBusy]=useState(false);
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
      const mediaIds: string[] = files.map(f=>f.id);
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
  return <View style={styles.root}>
    <TextInput accessibilityLabel="文字内容" placeholder={placeholder} placeholderTextColor={colors.mutedForeground} multiline value={text} onChangeText={setText} editable={!busy} maxLength={10000} style={styles.input} />
    <View pointerEvents={busy ? 'none' : 'auto'}><ExamSpeakingPractice cardId="teaching-message" sessionId={session} recording={recording} onRecorded={asset => { setRecording(asset); uploaded.current = undefined; }} onClear={() => setRecording(undefined)} onInteractionChange={setRecordingActive} /></View>
    {recording ? <><StudyAudioPlayer uri={recording.uri} label="我的语音" playbackKey={recording.id} durationHint={recording.durationMillis / 1000} /><Button size="sm" variant="ghost" disabled={busy} onPress={() => { recordingRepository.discard(recording); setRecording(undefined); uploaded.current = undefined; }}>移除语音</Button></> : null}
    <AppText variant="caption" color={colors.mutedForeground}>{allowFiles?'文字、录音或附件至少提交一项。':'文字、语音至少填写一项，也可以一起发送。'}</AppText>{allowFiles?<><TeachingFilePicker onBusy={setAttachmentBusy} disabled={busy||files.length>=9} onUploaded={(id,name)=>setFiles(v=>[...v,{id,name}])}/>{files.map(f=><View key={f.id}><AppText>{f.name}</AppText><Button size="sm" variant="ghost" disabled={busy} onPress={()=>setFiles(v=>v.filter(x=>x.id!==f.id))}>移除附件</Button></View>)}</>:null}
    {error ? <AppText accessibilityRole="alert">{error}</AppText> : null}
    <Button disabled={busy || recordingActive || attachmentBusy || (!text.trim() && !recording && !files.length)} onPress={() => { void submit(); }}>{busy ? '正在发送…' : label}</Button>
  </View>;
}
const styles = StyleSheet.create({ root: { gap: spacing[3] }, input: { backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: radii.lg, color: colors.foreground, padding: spacing[3], minHeight: 100, textAlignVertical: 'top', fontSize: 16 } });
