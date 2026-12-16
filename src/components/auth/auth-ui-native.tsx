import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { TopBar } from '@/components/navigation/TopBar';
import { Eye, EyeOff, Check } from '@/components/ui/icons';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { AppText, Screen } from '@/components/ui';
import { colors, fonts, radii, spacing } from '@/theme';

// Shared implementation behind the explicit iOS and Android entry points.

export function AuthShell({ children, showBack = true, onBack, title }: { children: React.ReactNode; title?: string; showBack?: boolean; onBack?: () => void }) {
  return (
    <Screen keyboard scroll header={showBack ? <AuthTopBar onBack={onBack} title={title}/> : undefined} contentStyle={styles.screen}>
      {children}
    </Screen>
  );
}

export function AuthTopBar({ onBack, title }: { onBack?: () => void; title?: string } = {}) {
  const router = useRouter();
  const handleBack = () => {
    if (onBack) { onBack(); return; }
    if (Platform.OS === 'web') {
      router.back();
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace('/auth/login');
  };

  return <TopBar title={title ?? ''} onBack={handleBack}/>;
}

export function AuthHeading({ title, subtitle, icon }: { title: string; subtitle?: string; icon?: React.ReactNode }) {
  return (
    <View style={styles.heading}>
      {icon}
      <AppText accessibilityRole="header" style={styles.headingTitle}>{title}</AppText>
      {subtitle ? <AppText style={styles.subtitle}>{subtitle}</AppText> : null}
    </View>
  );
}

export function AuthField({
  label, icon: Icon, prefix, trailing, grouped = false, onFocus, onBlur, ...input
}: TextInputProps & { label: string; icon?: typeof Eye; prefix?: string; trailing?: React.ReactNode; grouped?: boolean }) {
  const [focused, setFocused] = useState(false);
  return <View style={[styles.authField, !grouped && styles.authFieldStandalone, !grouped && focused && styles.authFieldFocused]}>
    <AppText style={styles.label} color={focused ? colors.primary : '#6e6e73'}>{label}</AppText>
    <View style={styles.authInputWrapper}>
      {prefix ? <View style={styles.prefixGroup}><AppText style={styles.prefix}>{prefix}</AppText><View style={styles.prefixDivider} /></View> : null}
      {Icon && !prefix ? <Icon color={colors.mutedForeground} size={20} /> : null}
      <TextInput accessibilityLabel={label} placeholderTextColor="#8e8e93" {...input}
        onFocus={event => { setFocused(true); onFocus?.(event); }} onBlur={event => { setFocused(false); onBlur?.(event); }}
        style={[styles.rawInput, input.style]} />
      {trailing}
    </View>
  </View>;
}

export function PasswordField({
  label, value, onChangeText, placeholder, grouped = false,
}: { label: string; value: string; onChangeText: (v: string) => void; placeholder?: string; grouped?: boolean }) {
  const [visible, setVisible] = useState(false);
  return <AuthField grouped={grouped} label={label} value={value} onChangeText={onChangeText} placeholder={placeholder} secureTextEntry={!visible}
    trailing={<Pressable accessibilityRole="button" accessibilityLabel={visible ? '隐藏密码' : '显示密码'} hitSlop={10} onPress={() => setVisible(!visible)}>
      {visible ? <EyeOff color={colors.mutedForeground} size={17} /> : <Eye color={colors.mutedForeground} size={17} />}
    </Pressable>}
  />;
}

export function CodeField({ value, onChangeText }: { value: string; onChangeText: (v: string) => void; }) {
  const inputRef = useRef<TextInput>(null);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 100);
    return () => clearTimeout(focusTimer);
  }, []);

  const focusInput = () => inputRef.current?.focus();

  return (
    <View style={styles.codeField}>
      <Pressable
        accessibilityLabel="输入短信验证码"
        accessibilityRole="button"
        onPress={focusInput}
        style={styles.codeBoxes}
      >
        {Array.from({ length: 6 }).map((_, index) => (
          <View key={index} style={[styles.codeBox, focused && index === Math.min(value.length, 5) && styles.codeBoxActive]}>
            <AppText style={styles.codeDigit}>{value[index] ?? ''}</AppText>
          </View>
        ))}
      </Pressable>
      <TextInput
        accessibilityLabel="短信验证码"
        autoComplete={Platform.OS === 'android' ? 'sms-otp' : undefined}
        autoFocus
        caretHidden
        contextMenuHidden
        inputMode="numeric"
        keyboardType="number-pad"
        maxLength={6}
        onBlur={() => setFocused(false)}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        ref={inputRef}
        showSoftInputOnFocus
        style={styles.codeInput}
        textContentType={Platform.OS === 'ios' ? 'oneTimeCode' : undefined}
        value={value}
      />
    </View>
  );
}

export function Checkbox({ checked, label, accessibilityLabel, linkLabel, onLinkPress, onPress }: { checked: boolean; accessibilityLabel?: string; label: string; linkLabel?: string; onLinkPress?: () => void; onPress: () => void; }) {
  return (
    <View style={styles.checkControl}>
      <Pressable accessibilityLabel={accessibilityLabel ?? label} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={onPress} style={styles.checkInner}>
        <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
          {checked ? <Check color={colors.primaryForeground} size={12} /> : null}
        </View>
        {label ? <AppText variant="caption">{label}</AppText> : null}
      </Pressable>
      {linkLabel && onLinkPress ? (
        <TextLink label={linkLabel} onPress={onLinkPress} />
      ) : null}
    </View>
  );
}

export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress}>
      <AppText color={colors.primary} variant="caption">{label}</AppText>
    </Pressable>
  );
}

export function Divider({ label }: { label: string }) {
  return (
    <View style={styles.divider}>
      <View style={styles.line} />
      <AppText variant="micro">{label}</AppText>
      <View style={styles.line} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 48, width: '100%', maxWidth: 456, alignSelf: 'center', gap:18 },
  heading: { gap: 8, paddingTop: 10, paddingBottom: 4, alignItems: 'center' },
  headingTitle: { fontSize: 22, lineHeight: 28, fontWeight: '700', textAlign: 'center' },
  subtitle: { fontSize: 14, lineHeight: 20, color: '#6e6e73', textAlign: 'center' },
  authField: { gap: 4, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 12, backgroundColor: 'transparent' },
  authFieldStandalone: { borderRadius: radii.lg, backgroundColor: colors.card, borderWidth: 1, borderColor: 'rgba(60, 60, 67, 0.16)' },
  authFieldFocused: { borderColor: colors.primary },
  authInputWrapper: { alignItems: 'center', flexDirection: 'row', gap: 10, minHeight: 24 },
  label: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  prefixGroup: { alignItems: 'center', flexDirection: 'row', gap: 10 },
  prefix: { fontSize: 15.5, fontWeight: '600', lineHeight: 20, fontVariant: ['tabular-nums'] },
  prefixDivider: { backgroundColor: 'rgba(60, 60, 67, 0.18)', height: 16, width: StyleSheet.hairlineWidth * 2 },
  rawInput: { ...Platform.select({ web: { outlineWidth: 0, outlineStyle: 'solid' as const } }), color: colors.foreground, flex: 1, minWidth: 0, fontFamily: fonts.sansRegular, fontSize: 15.5, paddingTop: 2, paddingBottom: 0, paddingHorizontal: 0 },
  codeField: { position: 'relative' },
  codeBoxes: { flexDirection: 'row', gap: 8 },
  codeBox: { alignItems: 'center', height: 54, backgroundColor: colors.card, borderColor: 'rgba(60, 60, 67, 0.16)', borderRadius: 14, borderWidth: 1.5, flex: 1, justifyContent: 'center' },
  codeBoxActive: { borderColor: colors.primary, backgroundColor: colors.card },
  codeDigit: { fontSize: 23, fontVariant: ['tabular-nums'], fontWeight: '700', lineHeight: 28 },
  codeInput: { bottom: 0, height: 1, left: 0, opacity: 0.01, position: 'absolute', width: 1 },
  checkControl: { alignItems: 'center', flexDirection: 'row', gap: spacing[1.5], flexWrap: 'wrap' },
  checkInner: { alignItems: 'center', flexDirection: 'row', gap: spacing[2] },
  checkbox: { alignItems: 'center', borderColor: 'rgba(60, 60, 67, 0.34)', borderRadius: radii.full, borderWidth: 1.5, height: 18, justifyContent: 'center', width: 18 },
  checkboxChecked: { backgroundColor: colors.primary, borderColor: colors.primary },
  divider: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  line: { backgroundColor: colors.border, flex: 1, height: 1 },
});
