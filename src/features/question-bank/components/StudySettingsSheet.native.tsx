import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { AppText, BottomSheet } from '@/components/ui';
import { X } from '@/components/ui/icons';
import { AutoTranscriptionSetting } from '@/features/ai/AutoTranscriptionSetting';
import { colors, spacing } from '@/theme';

type Props = {
  visible: boolean; onClose: () => void;
  memorize: boolean; onMemorizeChange: (value: boolean) => void;
  autoPlay: boolean; onAutoPlayChange: (value: boolean) => void;
  supportsRecording: boolean; error?: string; children?: ReactNode;
};
export function StudySettingsSheet({ visible, onClose, memorize, onMemorizeChange, autoPlay, onAutoPlayChange, supportsRecording, error, children }: Props) {
  return <BottomSheet visible={visible} onClose={onClose} accessibilityLabel="学习设置" dismissOnHandleDrag>
    <View style={styles.header}><AppText variant="sectionTitle">学习设置</AppText><Pressable accessibilityRole="button" accessibilityLabel="关闭学习设置" onPress={onClose} style={styles.close}><X size={20} color={colors.foreground} /></Pressable></View>
    <View style={styles.section}><View style={styles.row}><AppText variant="button">背题模式</AppText><Switch accessibilityLabel="背题模式" value={memorize} onValueChange={onMemorizeChange} /></View><AppText variant="caption">开启后，各题默认显示答案；答案按钮与此开关联动。</AppText></View>
    <View style={styles.section}><View style={styles.row}><AppText variant="button">切题后自动播放</AppText><Switch accessibilityLabel="切题后自动播放" value={autoPlay} onValueChange={onAutoPlayChange} /></View></View>
    {supportsRecording && visible ? <AutoTranscriptionSetting /> : null}
    {children}
    {error ? <AppText accessibilityRole="alert" color={colors.destructive}>{error}</AppText> : null}
  </BottomSheet>;
}
const styles = StyleSheet.create({ header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, section: { paddingVertical: spacing[4], gap: spacing[2] }, row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] } });
