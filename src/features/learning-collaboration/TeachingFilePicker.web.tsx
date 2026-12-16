import { useRef, useState } from 'react';
import { View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { AppText, Button } from '@/components/ui';
import { Upload } from '@/components/ui/icons';
import { colors, spacing } from '@/theme';
import { teachingAttachmentErrorMessage, uploadTeachingFile } from './recording-archive';
import type { TeachingFilePickerProps } from './TeachingFilePicker';
export function TeachingFilePicker({ disabled, onUploaded, onBusy }: TeachingFilePickerProps) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  return <View style={{ alignItems: 'flex-start', gap: spacing[2] }}><Button size="sm" variant="secondary" disabled={disabled || busy} leading={<Upload size={14} color={colors.primary} />} onPress={() => input.current?.click()}>{busy ? '正在上传' : '添加附件'}</Button><input ref={input} style={{ display: 'none' }} type="file" aria-label="添加作业附件" disabled={disabled || busy} accept=".jpg,.jpeg,.png,.webp,.pdf,.txt,.docx,.xlsx,.zip" onChange={async event => {
    const file = event.target.files?.[0]; if (!file) return; const element = event.target;
    setBusy(true); onBusy(true); setError('');
    try { if (file.size > 32 * 1024 * 1024) throw new Error('附件不能超过 32 MB'); const media = await uploadTeachingFile(file, randomUUID()); onUploaded(media.id, media.name); }
    catch (error) { setError(teachingAttachmentErrorMessage(error)); }
    finally { element.value = ''; setBusy(false); onBusy(false); }
  }} />{error ? <AppText accessibilityRole="alert" variant="caption" color={colors.destructive}>{error}</AppText> : null}</View>;
}
