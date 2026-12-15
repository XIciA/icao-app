import { Pressable, StyleSheet, View } from 'react-native';
import { Switch } from '@/components/ui/Switch';
import { AppText, BottomSheet } from '@/components/ui';
import { X } from '@/components/ui/icons';
import { AutoTranscriptionSetting } from '@/features/ai/AutoTranscriptionSetting';
import { colors } from '@/theme';

type Props = {
  visible: boolean; onClose: () => void;
  memorize: boolean; onMemorizeChange: (value: boolean) => void;
  autoPlay: boolean; onAutoPlayChange: (value: boolean) => void;
  showTranslation: boolean; onTranslationChange: (value: boolean) => void;
  supportsRecording: boolean; error?: string;
};
type SettingProps = { title: string; hint?: string; enabled: boolean; onChange: (enabled: boolean) => void };
function Setting({ title, hint, enabled, onChange }: SettingProps) {
  return <View style={styles.row}>
    <View style={styles.label}>
      <AppText style={styles.title}>{title}</AppText>
      {hint ? <AppText color={colors.mutedForeground} variant="caption">{hint}</AppText> : null}
    </View>
    <Switch accessibilityLabel={title} value={enabled} onValueChange={onChange} />
  </View>;
}

export function StudySettingsSheet({ visible, onClose, memorize, onMemorizeChange, autoPlay, onAutoPlayChange, showTranslation, onTranslationChange, supportsRecording, error }: Props) {
  return <BottomSheet visible={visible} onClose={onClose} accessibilityLabel="学习设置" dismissOnHandleDrag>
    <View style={styles.header}>
      <AppText variant="sectionTitle">学习设置</AppText>
      <Pressable accessibilityRole="button" accessibilityLabel="关闭学习设置" hitSlop={6} onPress={onClose} style={styles.close}>
        <X size={18} color={colors.mutedForeground} />
      </Pressable>
    </View>
    <View style={styles.section}>
      <Setting title="背题模式" hint="与「答案」联动，切题默认展开" enabled={memorize} onChange={onMemorizeChange} />
      <Setting title="切题后自动播放" enabled={autoPlay} onChange={onAutoPlayChange} />
      <Setting title="显示中文翻译" enabled={showTranslation} onChange={onTranslationChange} />
      {supportsRecording && visible ? <AutoTranscriptionSetting /> : null}
    </View>
    {error ? <AppText accessibilityRole="alert" color={colors.destructive}>{error}</AppText> : null}
  </BottomSheet>;
}
const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  close: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', backgroundColor: '#efeff4', borderRadius: 17 },
  label: { flex: 1, gap: 3 },
  title: { fontSize: 15.5, lineHeight: 21, fontWeight: '500' },
  section: { backgroundColor: '#F5F5F7', borderRadius: 18, paddingHorizontal: 16, marginBottom: 14 },
  row: { minHeight: 54, paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: colors.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
});
