import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { AppText, BottomSheet } from '@/components/ui';
import { X, BookOpen, Volume2 } from '@/components/ui/icons';
import { AutoTranscriptionSetting } from '@/features/ai/AutoTranscriptionSetting';
import { colors, radii, spacing } from '@/theme';

type Props = {
  visible: boolean; onClose: () => void;
  memorize: boolean; onMemorizeChange: (value: boolean) => void;
  autoPlay: boolean; onAutoPlayChange: (value: boolean) => void;
  supportsRecording: boolean; error?: string;
};
export function StudySettingsSheet({ visible, onClose, memorize, onMemorizeChange, autoPlay, onAutoPlayChange, supportsRecording, error }: Props) {
  return <BottomSheet visible={visible} onClose={onClose} accessibilityLabel="学习设置" dismissOnHandleDrag>
    <View style={styles.header}><AppText variant="sectionTitle">学习设置</AppText><Pressable accessibilityRole="button" accessibilityLabel="关闭学习设置" onPress={onClose} style={styles.close}><X size={20} color={colors.foreground} /></Pressable></View>
    <View style={styles.section}><View style={styles.row}><View style={styles.label}><View style={styles.icon}><BookOpen size={20} color={colors.primary} /></View><AppText variant="button">背题模式</AppText></View><Switch accessibilityLabel="背题模式" value={memorize} onValueChange={onMemorizeChange} /></View></View>
    <View style={styles.section}><View style={styles.row}><View style={styles.label}><View style={styles.icon}><Volume2 size={20} color={colors.primary} /></View><AppText variant="button">切题后自动播放</AppText></View><Switch accessibilityLabel="切题后自动播放" value={autoPlay} onValueChange={onAutoPlayChange} /></View></View>
    {supportsRecording && visible ? <AutoTranscriptionSetting /> : null}
    {error ? <AppText accessibilityRole="alert" color={colors.destructive}>{error}</AppText> : null}
  </BottomSheet>;
}
const styles = StyleSheet.create({ header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, label: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] }, icon: { width: 40, height: 40, borderRadius: radii.lg, backgroundColor: colors.primary10, alignItems: 'center', justifyContent: 'center' }, section: { paddingVertical: spacing[4], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }, row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] } });
