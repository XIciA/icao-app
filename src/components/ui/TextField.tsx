import { useState, type ComponentProps, type ReactNode } from 'react';
import { Platform, StyleSheet, TextInput, View } from 'react-native';

import { colors, fonts, radii, spacing } from '@/theme';

import { AppText } from './AppText';

type Props = ComponentProps<typeof TextInput> & {
  label?: string;
  error?: string;
  trailing?: ReactNode;
};

export function TextField({ label, error, trailing, style, onFocus, onBlur, editable = true, multiline, ...props }: Props) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.group}>
      {label ? <AppText variant="button" style={styles.label}>{label}</AppText> : null}
      <View
        style={[
          styles.field,
          multiline ? styles.fieldMultiline : null,
          focused ? styles.fieldFocused : null,
          error ? styles.fieldError : null,
          !editable ? styles.fieldDisabled : null,
        ]}
      >
        <TextInput
          editable={editable}
          multiline={multiline}
          placeholderTextColor={colors.tertiary}
          {...props}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[styles.input, multiline ? styles.inputMultiline : null, style]}
        />
        {trailing}
      </View>
      {error ? (
        <AppText variant="caption" color={colors.destructive}>
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing[1.5] },
  label: { fontSize: 13.5, lineHeight: 18, fontWeight: '600', color: colors.foreground },
  field: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderColor: 'rgba(60, 60, 67, 0.16)',
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: 'row',
    minHeight: 46,
    paddingHorizontal: spacing[3.5],
  },
  fieldMultiline: { alignItems: 'flex-start' },
  fieldFocused: { borderColor: colors.primary },
  fieldError: { borderColor: colors.destructive },
  fieldDisabled: { backgroundColor: colors.secondary, opacity: 0.72 },
  input: {
    ...Platform.select({ web: { outlineWidth: 0, outlineStyle: 'solid' as const } }),
    color: colors.foreground,
    flex: 1,
    minWidth: 0,
    fontFamily: fonts.sansRegular,
    fontSize: 15.5,
    lineHeight: 21,
    paddingVertical: spacing[3],
  },
  inputMultiline: {
    minHeight: 88,
    textAlignVertical: 'top',
  },
});
