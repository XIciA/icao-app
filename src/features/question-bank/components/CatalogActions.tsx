import { Pressable, StyleSheet, View } from 'react-native';
import { GlassSurface, glassShell } from '@/components/visual/GlassSurface';
import { AppText } from '@/components/ui';
import { bankTools, type BankTool } from './bank-tools';
import { Check, Download } from '@/components/ui/icons';
import { GuideAnchor, useGuide } from '@/features/usage-guide/GuideBindings';
import type { QuestionBankId } from '../types';

export function CatalogAction({ label, onPress, active, children }: {
  label: string; onPress: () => void; active?: boolean; children: React.ReactNode;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={5}
    style={({ pressed }) => [styles.circle, active && styles.active, pressed && styles.pressed]}><GlassSurface />{children}</Pressable>;
}

export function MenuTrigger({ bankId, active, onOpen, onExport }: {
  bankId: QuestionBankId; active: boolean; onOpen: () => void; onExport: () => void;
}) {
  const guide = useGuide();
  const exportStep = bankId === 'sentences900' && guide?.current === 'export';
  return <CatalogAction label={exportStep ? '导出900句 PDF' : bankId === 'sentences900' ? '900句浏览方式' : '更多操作'}
    onPress={exportStep ? onExport : onOpen} active={active}>
    {bankId === 'sentences900' && <GuideAnchor id="export-open" />}
    {exportStep ? <Download size={18} color="#1d1d1f" /> : <View style={styles.dots}>
      {[0, 1, 2].map(id => <View key={id} style={[styles.dot, active && styles.dotActive]} />)}
    </View>}
  </CatalogAction>;
}

type Props = {
  bankId: QuestionBankId; sceneMode: boolean; onClose: () => void; onMode: (scene: boolean) => void;
  onTool: (tool: BankTool) => void;
};
export function CatalogMenu({ bankId, sceneMode, onClose, onMode, onTool }: Props) {
  return <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={onClose}>
    <Pressable accessibilityRole="button" accessibilityLabel="关闭菜单" style={StyleSheet.absoluteFill} onPress={onClose} />
    <View pointerEvents="box-none" style={styles.anchor}>
      <View style={styles.menu}>
        {bankId === 'sentences900' && <>
          {[false, true].map(scene => <Pressable key={String(scene)} accessibilityRole="radio" accessibilityState={{ checked: sceneMode === scene }}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]} onPress={() => { onClose(); onMode(scene); }}>
            <View style={styles.check}>{scene === sceneMode && <Check size={16} />}</View>
            <AppText style={[styles.label, scene === sceneMode && styles.bold]}>{scene ? '按场景' : '按等级'}</AppText>
          </Pressable>)}
          <View style={styles.divider} />
        </>}
        {bankTools(bankId).map(({ id, label, accessibilityLabel, Icon }) => (
          <View key={id}>
            {id === 'voice-study' && <View style={styles.divider} />}
            <Pressable accessibilityLabel={accessibilityLabel ?? label} accessibilityRole="button"
              style={({ pressed }) => [styles.action, pressed && styles.pressed]}
              onPress={() => { onClose(); onTool(id); }}>
              <Icon color="#3a3a3c" size={16} /><AppText style={styles.label}>{label}</AppText>
            </Pressable>
          </View>
        ))}
      </View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  circle: { ...glassShell, alignItems: 'center', justifyContent: 'center', width: 40, height: 40, borderRadius: 20 },
  active: { backgroundColor: 'rgba(0,122,255,.11)', borderColor: 'rgba(0,122,255,.20)' },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  dot: { width: 3.5, height: 3.5, borderRadius: 2, backgroundColor: '#1d1d1f' },
  dotActive: { backgroundColor: '#007aff' },
  anchor: { position: 'absolute', top: 54, maxWidth: 1180, width: '100%', alignSelf: 'center', alignItems: 'flex-end', paddingHorizontal: 14 },
  menu: { backgroundColor:'rgba(255,255,255,.98)', minWidth: 196, maxWidth: '100%', gap: 1, borderRadius: 22, padding: 6,
    boxShadow: '0 20px 54px rgba(15,23,42,.16), 0 4px 14px rgba(15,23,42,.07), 0 0 0 0.5px rgba(60,60,67,.09)' },
  action: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 43, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14 },
  label: { fontSize: 15, lineHeight: 20, flexShrink: 1 },
  bold: { fontWeight: '600' },
  check: { width: 16 },
  divider: { height: 0.5, backgroundColor: 'rgba(60,60,67,.12)', marginVertical: 4, marginHorizontal: 10 },
  pressed: { backgroundColor: '#efeff4' },
});
