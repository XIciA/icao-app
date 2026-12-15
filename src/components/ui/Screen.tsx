import type { PropsWithChildren, ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  type ScrollViewProps,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import { ScreenSafeArea as SafeAreaView } from '@/components/platform/ScreenSafeArea';

import { GuideScrollView } from '@/features/usage-guide/GuideScrollView';
import { AppContentFrame } from '@/components/platform/AppContentFrame';
import { colors } from '@/theme';

type Props = PropsWithChildren<{
  scroll?: boolean;
  keyboard?: boolean;
  bottomInset?: boolean;
  contentStyle?: ViewStyle;
  scrollProps?: ScrollViewProps;
  background?: ReactNode;
  canvas?: string;
  header?: ReactNode;
}>;

export function Screen({
  children,
  scroll = false,
  keyboard = false,
  bottomInset = false,
  contentStyle,
  scrollProps,
  background,
  canvas,
  header,
}: Props) {
  const content = scroll ? (
    <GuideScrollView
      contentContainerStyle={[styles.content, styles.scrollContent, bottomInset ? styles.withTabBar : null, contentStyle]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      style={styles.flex}
      {...scrollProps}
    >
      {children}
    </GuideScrollView>
  ) : (
    <View style={[styles.content, styles.flex, bottomInset ? styles.withTabBar : null, contentStyle]}>
      {children}
    </View>
  );

  return (
    <SafeAreaView edges={['top']} style={[styles.safeArea, canvas ? { backgroundColor: canvas } : null]}>
      {background ? <View pointerEvents="none" style={StyleSheet.absoluteFill}>{background}</View> : null}
      {keyboard ? (
        <KeyboardAvoidingView
          behavior={Platform.select({ ios: 'padding', android: undefined })}
          style={styles.flex}
        >
          <AppContentFrame style={styles.flex}>{header}{content}</AppContentFrame>
        </KeyboardAvoidingView>
      ) : (
        <AppContentFrame style={styles.flex}>{header}{content}</AppContentFrame>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { backgroundColor: colors.background, flex: 1 },
  flex: { flex: 1 },
  content: { paddingHorizontal: 18 },
  scrollContent: { flexGrow: 1 },
  withTabBar: { paddingBottom: 112 },
});
