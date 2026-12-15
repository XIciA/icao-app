import { GuideAnchor, useGuide } from '@/features/usage-guide/GuideBindings';
import { ChevronLeft, Check, ChevronDown, ChevronRight, type LucideIcon } from '@/components/ui/icons';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { GlassSurface, glassShell } from '@/components/visual/GlassSurface';
import { Artwork } from '@/components/visual/Artwork';
import { AppText, BottomSheet } from '@/components/ui';
import { colors, radii, spacing } from '@/theme';

export type QuestionBankSwitcherItem<Value extends string> = {
  icon: LucideIcon;
  label: string;
  summary?: string;
  artId?: string;
  value: Value;
};

export function QuestionBankSwitcherHeader<Value extends string>({
  accessibilityLabel = '切换题库',
  guideId,
  items,
  onBack,
  onSelect,
  right,
  rightWidth = 44,
  showDivider = false,
  fixedTitle,
  value,
}: {
  accessibilityLabel?: string;
  guideId?: string;
  items: readonly QuestionBankSwitcherItem<Value>[];
  onBack: () => void;
  onSelect: (value: Value) => void;
  right?: ReactNode;
  rightWidth?: number;
  showDivider?: boolean;
  fixedTitle?: string;
  value: Value;
}) {
  const guide = useGuide();
  const [visible, setVisible] = useState(false);
  const selected = useMemo(() => items.find((item) => item.value === value) ?? items[0], [items, value]);

  return (
    <>
      <View style={[styles.header, showDivider ? styles.headerDivider : null]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回"
          hitSlop={8}
          onPress={onBack}
          style={({ pressed }) => [styles.circle, { marginRight: rightWidth - 40 }, pressed ? styles.pressed : null]}
        >
          <GlassSurface />
          <ChevronLeft color={colors.foreground} size={20} />
        </Pressable>
        {fixedTitle || !selected ? <AppText numberOfLines={1} style={styles.staticTitle}>{fixedTitle ?? '题库'}</AppText> : <Pressable
          accessibilityLabel={accessibilityLabel}
          accessibilityRole="button"
          hitSlop={4}
          onPress={() => setVisible(true)}
          style={({ pressed }) => [styles.moduleButton, pressed ? styles.modulePressed : null]}
        >
          {guideId ? <GuideAnchor id={guideId} /> : null}
          <AppText numberOfLines={1} style={styles.moduleTitle} variant="cardTitle">{selected.label}</AppText>
          <ChevronDown color="#8e8e93" size={14} />
        </Pressable>}
        <View style={[styles.headerButton, { width: rightWidth }]}>{right}</View>
      </View>

      <BottomSheet accessibilityLabel={accessibilityLabel} onClose={() => setVisible(false)} visible={visible}>
        <View style={styles.sheetContent}>{guideId ? <GuideAnchor id={guideId} /> : null}
          <AppText variant="sectionTitle">切换题库</AppText>
          {items.map((item) => {
            const Icon = item.icon;
            const active = item.value === value;
            return (
              <Pressable
                accessibilityLabel={`切换到${item.label}`}
                accessibilityRole="button"
                key={item.value}
                onPress={() => {
                  setVisible(false);
                  if (!active) onSelect(item.value);
                  if (guideId) guide?.event(guideId);
                }}
                style={({ pressed }) => [styles.sheetRow, active ? styles.sheetRowActive : null, pressed ? styles.sheetRowPressed : null]}
              >
                {item.artId ? <Artwork id={item.artId} style={styles.sheetIcon} resizeMode="cover" /> : <View style={styles.sheetIcon}><Icon color={colors.primary} size={19} /></View>}
                <View style={styles.sheetCopy}>
                  <AppText variant="button">{item.label}</AppText>
                  {item.summary ? <AppText numberOfLines={1} variant="micro">{item.summary}</AppText> : null}
                </View>
                {active ? <Check color={colors.primary} size={17} /> : <ChevronRight color={colors.mutedForeground} size={17} />}
              </Pressable>
            );
          })}
        </View>
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  header: { maxWidth: 1180, width: '100%', alignSelf: 'center', alignItems: 'center', flexDirection: 'row', minHeight: 56, paddingHorizontal: 14 },
  headerDivider: { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  headerButton: { alignItems: 'center', borderRadius: radii.full, height: 44, justifyContent: 'center', width: 44 },
  circle: { ...glassShell, alignItems:'center', justifyContent:'center', width:40, height:40 },
  pressed: { opacity: 0.68 },
  moduleButton: { alignItems: 'center', borderRadius: radii.full, flex: 1, flexDirection: 'row', gap: 4, justifyContent: 'center', minHeight: 46, minWidth: 0 },
  modulePressed: { opacity: 0.72 },
  moduleTitle: { flexShrink: 1, fontWeight: '600', fontSize: 17, letterSpacing: -0.3 },
  staticTitle: { flex: 1, fontSize: 17, fontWeight: '600', letterSpacing: -0.3, textAlign: 'center' },
  sheetContent: { gap: spacing[2], paddingBottom: spacing[4] },
  sheetRow: { alignItems: 'center', borderRadius: radii.xl, flexDirection: 'row', gap: spacing[3], minHeight: 60, padding: spacing[3] },
  sheetRowActive: { backgroundColor: colors.primary06, borderColor: colors.primary20 },
  sheetRowPressed: { opacity: 0.78 },
  sheetIcon: { alignItems: 'center', backgroundColor: colors.primary10, borderRadius: radii.lg, height: 36, justifyContent: 'center', width: 36 },
  sheetCopy: { flex: 1, minWidth: 0 },
});
