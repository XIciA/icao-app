import { useState, useSyncExternalStore, type PropsWithChildren, type ReactNode } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  ScrollView,
  type ScrollViewProps,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import { ScreenSafeArea as SafeAreaView } from '@/components/platform/ScreenSafeArea';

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

function subscribeKeyboard(notify: () => void) {
  const show = Keyboard.addListener('keyboardDidShow', notify);
  const hide = Keyboard.addListener('keyboardDidHide', notify);
  return () => { show.remove(); hide.remove(); };
}

const noKeyboard = () => false;
const noSubscription = () => () => {};
const keyboardVisible = () => Keyboard.isVisible();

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
  // Android can report a reduced frame even on keyboardDidHide in edge-to-edge mode.
  // Only apply the measured padding while the keyboard is actually on screen.
  const androidKeyboard = keyboard && Platform.OS === 'android';
  const visible = useSyncExternalStore(
    androidKeyboard ? subscribeKeyboard : noSubscription,
    androidKeyboard ? keyboardVisible : noKeyboard,
    noKeyboard,
  );
  const [scrolled, setScrolled] = useState(false);
  const darkCanvas = canvas?.toLowerCase() === colors.stage.toLowerCase();
  const { onScroll: userOnScroll, scrollEventThrottle: userThrottle, ...restScrollProps } = scrollProps ?? {};
  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = event.nativeEvent.contentOffset.y > 4;
    setScrolled((current) => (current === next ? current : next));
    userOnScroll?.(event);
  };
  const headerNode = header ? (
    <View style={[styles.headerSlot, scrolled ? (darkCanvas ? styles.headerScrolledDark : styles.headerScrolled) : null]}>
      {header}
    </View>
  ) : null;

  const content = scroll ? (
    <ScrollView
      contentContainerStyle={[styles.content, styles.scrollContent, bottomInset ? styles.withTabBar : null, contentStyle]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      style={styles.flex}
      {...restScrollProps}
      onScroll={header ? handleScroll : userOnScroll}
      scrollEventThrottle={header ? Math.min(userThrottle ?? 32, 32) : userThrottle ?? (userOnScroll ? 16 : undefined)}
    >
      {children}
    </ScrollView>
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
          behavior={Platform.OS === 'ios' || visible ? 'padding' : undefined}
          style={styles.flex}
        >
          <AppContentFrame style={styles.flex}>{headerNode}{content}</AppContentFrame>
        </KeyboardAvoidingView>
      ) : (
        <AppContentFrame style={styles.flex}>{headerNode}{content}</AppContentFrame>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { backgroundColor: colors.background, flex: 1 },
  flex: { flex: 1 },
  headerSlot: { borderBottomColor: 'transparent', borderBottomWidth: StyleSheet.hairlineWidth, zIndex: 4 },
  headerScrolled: { borderBottomColor: colors.border },
  headerScrolledDark: { borderBottomColor: 'rgba(255,255,255,0.12)' },
  content: { paddingHorizontal: 18 },
  scrollContent: { flexGrow: 1 },
  withTabBar: { paddingBottom: 112 },
});
