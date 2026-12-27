import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, BottomSheet } from '@/components/ui';
import { colors } from '@/theme';

import type {
  VocabularySpeechSettingKey,
  VocabularySpeechSettings,
} from '../speech-settings';

export type VocabularySpeechSettingsSheetProps = {
  visible: boolean;
  settings: VocabularySpeechSettings;
  onChange: (key: VocabularySpeechSettingKey, value: boolean) => void;
  onClose: () => void;
};

type SwitchRowProps = {
  settingKey: VocabularySpeechSettingKey;
  title: string;
  subtitle?: string;
  value: boolean;
  disabled?: boolean;
  master?: boolean;
  divider?: boolean;
  onValueChange: (value: boolean) => void;
};

function SpeechSettingSwitch({
  settingKey,
  label,
  value,
  disabled = false,
  onValueChange,
}: {
  settingKey: VocabularySpeechSettingKey;
  label: string;
  value: boolean;
  disabled?: boolean;
  onValueChange: (value: boolean) => void;
}) {
  const trackColor = disabled
    ? value
      ? '#C7C7CC'
      : '#E5E5EA'
    : value
      ? '#34C759'
      : '#E9E9EA';

  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      hitSlop={{ top: 7, bottom: 7, left: 4, right: 4 }}
      onPress={() => {
        if (!disabled) onValueChange(!value);
      }}
      style={[styles.switchTrack, { backgroundColor: trackColor }]}
      testID={`vocabulary-speech-switch-${settingKey}`}
    >
      <View
        style={[
          styles.switchThumb,
          { transform: [{ translateX: value ? 20 : 0 }] },
        ]}
        testID={`vocabulary-speech-thumb-${settingKey}`}
      />
    </Pressable>
  );
}

function SettingRow({
  settingKey,
  title,
  subtitle,
  value,
  disabled = false,
  master = false,
  divider = false,
  onValueChange,
}: SwitchRowProps) {
  return (
    <View>
      {divider ? <View style={styles.divider} /> : null}
      <View style={[styles.row, master && styles.masterRow]}>
        <View style={[styles.rowText, disabled && styles.rowTextDisabled]}>
          <AppText style={[styles.rowTitle, master && styles.masterTitle]}>
            {title}
          </AppText>
          {subtitle ? <AppText style={styles.rowSub}>{subtitle}</AppText> : null}
        </View>
        <SpeechSettingSwitch
          disabled={disabled}
          label={title}
          onValueChange={onValueChange}
          settingKey={settingKey}
          value={value}
        />
      </View>
    </View>
  );
}

export function VocabularySpeechSettingsSheet({
  visible,
  settings,
  onChange,
  onClose,
}: VocabularySpeechSettingsSheetProps) {
  const subDisabled = !settings.auto;

  return (
    <BottomSheet
      accessibilityLabel="背词设置"
      dismissOnHandleDrag
      onClose={onClose}
      visible={visible}
    >
      <View style={styles.header}>
        <AppText accessibilityRole="header" style={styles.headerTitle} variant="sectionTitle">
          背词设置
        </AppText>
        <Pressable
          accessibilityLabel="完成"
          accessibilityRole="button"
          hitSlop={8}
          onPress={onClose}
          style={({ pressed }) => [styles.doneButton, pressed && styles.pressed]}
        >
          <AppText style={styles.doneLabel}>完成</AppText>
        </Pressable>
      </View>

      <View style={styles.groupedSurface}>
        <View style={styles.groupCard}>
          <SettingRow
            master
            onValueChange={(next) => onChange('auto', next)}
            settingKey="auto"
            subtitle="关闭后记住下方开关"
            title="自动朗读"
            value={settings.auto}
          />
          <SettingRow
            disabled={subDisabled}
            divider
            onValueChange={(next) => onChange('enter', next)}
            settingKey="enter"
            title="切词时朗读单词"
            value={settings.enter}
          />
          <SettingRow
            disabled={subDisabled}
            divider
            onValueChange={(next) => onChange('repeat', next)}
            settingKey="repeat"
            title="自评后重读单词"
            value={settings.repeat}
          />
          <SettingRow
            disabled={subDisabled}
            divider
            onValueChange={(next) => onChange('example', next)}
            settingKey="example"
            title="自评后朗读例句"
            value={settings.example}
          />
        </View>
        <AppText style={styles.footnote}>
          三本词书共用。关闭后仍可手动播放。
        </AppText>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerTitle: {
    color: colors.foreground,
    fontSize: 19,
    lineHeight: 24,
    letterSpacing: -0.35,
  },
  doneButton: {
    alignItems: 'center',
    borderRadius: 10,
    justifyContent: 'center',
    minHeight: 36,
    paddingHorizontal: 10,
  },
  doneLabel: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.2,
    lineHeight: 21,
  },
  pressed: {
    opacity: 0.65,
  },
  groupedSurface: {
    backgroundColor: colors.grouped,
    borderRadius: 20,
    gap: 10,
    padding: 12,
  },
  groupCard: {
    backgroundColor: colors.card,
    borderColor: 'rgba(15, 23, 42, 0.05)',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  divider: {
    backgroundColor: colors.border,
    height: StyleSheet.hairlineWidth,
    marginLeft: 16,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 14,
    justifyContent: 'space-between',
    minHeight: 54,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  masterRow: {
    minHeight: 58,
  },
  rowText: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  rowTextDisabled: {
    opacity: 0.45,
  },
  rowTitle: {
    color: colors.foreground,
    fontSize: 16,
    fontWeight: '500',
    letterSpacing: -0.2,
    lineHeight: 21,
  },
  masterTitle: {
    fontWeight: '600',
  },
  rowSub: {
    color: colors.mutedForeground,
    fontSize: 12.5,
    lineHeight: 17,
  },
  switchTrack: {
    borderRadius: 999,
    flexShrink: 0,
    height: 31,
    justifyContent: 'center',
    padding: 2,
    width: 51,
  },
  switchThumb: {
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    elevation: 2,
    height: 27,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 4,
    width: 27,
  },
  footnote: {
    color: colors.mutedForeground,
    fontSize: 12.5,
    lineHeight: 19,
    paddingHorizontal: 14,
  },
});
