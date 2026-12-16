import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { randomUUID } from 'expo-crypto';
import { AppText, Button } from '@/components/ui';
import { Upload } from '@/components/ui/icons';
import { colors, spacing } from '@/theme';
import { teachingAttachmentErrorMessage, uploadTeachingAttachment } from './recording-archive';

export type TeachingFilePickerProps = {
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onUploaded: (id: string, name: string) => void;
};

const mimeTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/zip',
];

export function TeachingFilePicker({
  disabled,
  onBusy,
  onUploaded,
}: TeachingFilePickerProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function pick() {
    if (busy) return;
    setBusy(true);
    onBusy(true);
    setError('');
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: mimeTypes,
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled) return;
      const file = result.assets[0];
      if (!file || file.size === 0 || (file.size ?? 0) > 32 * 1024 * 1024) {
        throw new Error('附件不能超过 32 MB');
      }
      const media = await uploadTeachingAttachment(
        {
          uri: file.uri,
          name: file.name,
          mimeType: file.mimeType ?? ({
            jpg: 'image/jpeg',
            jpeg: 'image/jpeg',
            png: 'image/png',
            webp: 'image/webp',
            pdf: 'application/pdf',
            txt: 'text/plain',
            docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            zip: 'application/zip',
          }[file.name.split('.').at(-1)?.toLowerCase() ?? ''] ?? 'application/octet-stream'),
        },
        randomUUID(),
      );
      onUploaded(media.id, media.name);
    } catch (e) {
      setError(teachingAttachmentErrorMessage(e));
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }

  return (
    <View style={styles.root}>
      <Button
        size="sm"
        variant="secondary"
        leading={<Upload size={14} color={colors.primary} />}
        disabled={disabled || busy}
        onPress={() => {
          void pick();
        }}
      >
        {busy ? '正在上传' : '添加附件'}
      </Button>
      {error ? (
        <AppText accessibilityRole="alert" color={colors.destructive} variant="caption">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing[1.5], flexShrink: 1 },
});
