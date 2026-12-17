import { useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Switch } from '@/components/ui/Switch';
import { AppText, BottomSheet } from '@/components/ui';
import { ChevronRight, Flag, MessageCircle, X, type LucideIcon } from '@/components/ui/icons';
import { colors } from '@/theme';
import type { QuestionBankId } from '../types';
import { bankTools, type BankTool } from './bank-tools';

export type StudyMoreAction = BankTool | 'ask' | 'correct';

type Props = {
  visible: boolean; onClose: () => void;
  bankId: QuestionBankId;
  canAsk: boolean;
  onAction: (action: StudyMoreAction) => void;
  memorize: boolean; onMemorizeChange: (value: boolean) => void;
  autoPlay: boolean; onAutoPlayChange: (value: boolean) => void;
  showTranslation: boolean; onTranslationChange: (value: boolean) => void;
  error?: string;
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

function MenuRow({ label, onPress, Icon, color, accessibilityLabel }: {
  label: string; onPress: () => void; Icon: LucideIcon; color: string; accessibilityLabel?: string;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
    onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
    <View style={[styles.icon, { backgroundColor: color + '18' }]}><Icon size={17} color={color} /></View>
    <AppText style={[styles.label, styles.title]}>{label}</AppText>
    <ChevronRight color="#B4B4B9" size={16} />
  </Pressable>;
}

export function StudySettingsSheet({ visible, onClose, bankId, canAsk, onAction, memorize, onMemorizeChange, autoPlay, onAutoPlayChange, showTranslation, onTranslationChange, error }: Props) {
  const selected = useRef<StudyMoreAction | undefined>(undefined);
  function choose(action: StudyMoreAction) {
    if (selected.current) return;
    selected.current = action;
    onClose();
  }
  function runAfterClose() {
    const action = selected.current;
    selected.current = undefined;
    if (action) onAction(action);
  }
  return <BottomSheet visible={visible} onClose={onClose} onClosed={runAfterClose} accessibilityLabel="更多操作" dismissOnHandleDrag>
    <View style={styles.header}>
      <AppText variant="sectionTitle">更多操作</AppText>
      <Pressable accessibilityRole="button" accessibilityLabel="关闭更多操作" hitSlop={6} onPress={onClose} style={styles.close}>
        <X size={18} color={colors.mutedForeground} />
      </Pressable>
    </View>
    <AppText color={colors.mutedForeground} style={styles.heading}>学习设置</AppText>
    <View style={styles.section}>
      <Setting title="背题模式" hint="与「答案」联动，切题默认展开" enabled={memorize} onChange={onMemorizeChange} />
      <Setting title="切题后自动播放" enabled={autoPlay} onChange={onAutoPlayChange} />
      <Setting title="显示中文翻译" enabled={showTranslation} onChange={onTranslationChange} />
    </View>
    {error ? <AppText accessibilityRole="alert" color={colors.destructive}>{error}</AppText> : null}
    <AppText color={colors.mutedForeground} style={styles.heading}>题库工具</AppText>
    <View style={styles.section}>
      {bankTools(bankId).map(({ id, ...row }) => <MenuRow key={id} {...row} onPress={() => choose(id)} />)}
    </View>
    <AppText color={colors.mutedForeground} style={styles.heading}>本题帮助</AppText>
    <View style={styles.section}>
      {canAsk && <MenuRow label="答疑" Icon={MessageCircle} color="#007AFF" onPress={() => choose('ask')} />}
      <MenuRow label="纠错" Icon={Flag} color="#FF9500" onPress={() => choose('correct')} />
    </View>
  </BottomSheet>;
}
const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  close: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', backgroundColor: '#efeff4', borderRadius: 17 },
  label: { flex: 1, gap: 3 },
  heading: { fontSize: 13, lineHeight: 18, fontWeight: '600', paddingLeft: 4, marginBottom: 7 },
  title: { fontSize: 15.5, lineHeight: 21, fontWeight: '500' },
  section: { backgroundColor: '#F5F5F7', borderRadius: 18, paddingHorizontal: 15, marginBottom: 13, overflow: 'hidden' },
  row: { minHeight: 48, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  icon: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
