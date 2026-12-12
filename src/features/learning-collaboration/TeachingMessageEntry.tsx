import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { teachingTimeLabel, type TeachingMessage } from '@icao/contracts/learning-collaboration';
import { AppText, Button, TextField } from '@/components/ui';
import { Pencil } from '@/components/ui/icons';
import { colors, spacing } from '@/theme';
import { MediaAttachment } from './MediaAttachment';
export function TeachingMessageEntry({ value, author, onEdit }: { value: TeachingMessage; author?: string; onEdit?: (text: string) => Promise<void> }) {
  const [editing, setEditing] = useState(false), [text, setText] = useState(value.text), [busy, setBusy] = useState(false);
  return <View style={styles.message}>
    <View style={styles.meta}><View style={styles.identity}>
      <AppText variant="caption" color={colors.mutedForeground}>{author || (value.role === 'teacher' ? '老师' : '学生')} · {teachingTimeLabel(value.createdAt)}</AppText>
      {value.updatedAt ? <AppText variant="caption" color={colors.mutedForeground}>已修改 · {teachingTimeLabel(value.updatedAt)}</AppText> : null}
    </View>{onEdit && !editing ? <Button size="sm" variant="outline" leading={<Pencil size={14} color={colors.mutedForeground} />} onPress={() => { setText(value.text); setEditing(true); }}>修改</Button> : null}</View>
    {editing ? <><TextField label="修改文字" accessibilityLabel="修改文字" value={text} onChangeText={setText} multiline /><View style={styles.actions}><Button size="sm" disabled={busy || (!text.trim() && !value.mediaIds.length)} onPress={async () => { setBusy(true); try { await onEdit?.(text.trim()); setEditing(false); } catch (e) { Alert.alert('修改失败', e instanceof Error ? e.message : '请重试'); } finally { setBusy(false); } }}>保存修改</Button><Button size="sm" disabled={busy} variant="outline" onPress={() => setEditing(false)}>取消</Button></View></> : value.text ? <AppText selectable style={styles.body}>{value.text}</AppText> : null}
    {value.mediaIds.map(id => <MediaAttachment key={id} id={id} compact />)}
  </View>;
}
const styles = StyleSheet.create({ message: { gap: spacing[2], paddingVertical: spacing[2] }, meta: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] }, identity: { flex: 1, gap: spacing[1] }, body: { lineHeight: 26 }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] } });
