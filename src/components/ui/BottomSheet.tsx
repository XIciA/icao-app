import { useCallback, useEffect, useRef, useState, type PropsWithChildren, type ReactNode } from 'react';
import { Animated, Easing, KeyboardAvoidingView, PanResponder, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GuideSheetBackdrop, useGuide } from '@/features/usage-guide/GuideBindings';
import { AppModal } from '@/components/platform/AppModal';
import { useLastVisibleValue } from '@/components/platform/useLastVisibleValue';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { colors, radii, shadows, spacing } from '@/theme';

type Props = PropsWithChildren<{
  visible: boolean;
  onClose: () => void;
  onClosed?: () => void;
  /** Use when onClosed may present a second UIKit modal. */
  waitForIOSDismiss?: boolean;
  accessibilityLabel?: string;
  footer?: ReactNode;
  scrollable?: boolean;
  keyboard?: boolean;
  initialScrollY?: number;
  dismissOnHandleDrag?: boolean;
}>;

export function BottomSheet({
  visible,
  onClose,
  onClosed,
  waitForIOSDismiss = false,
  children,
  footer,
  scrollable = true,
  keyboard = false,
  initialScrollY,
  dismissOnHandleDrag = false,
  accessibilityLabel = '底部弹层',
}: Props) {
  const insets = useSafeAreaInsets();
  const guide = useGuide();
  const teaching = !!guide?.current && guide.ready !== false;
  const content = useLastVisibleValue(visible, { children, footer, scrollable, keyboard, accessibilityLabel });
  const closed = useRef(onClosed); closed.current = onClosed;
  const { height } = useAppViewportDimensions();

  const [mounted, setMounted] = useState(visible);
  const [presented, setPresented] = useState(false);
  const sheet = useRef<View>(null);
  const scroll = useRef<ScrollView>(null);
  const positionApplied = useRef(false);
  const scrollReady = useRef({ layout: false, content: false });
  const applyInitialPosition = useCallback(() => {
    if (!visible || initialScrollY === undefined || !scroll.current || !scrollReady.current.layout || !scrollReady.current.content || positionApplied.current) return;
    scroll.current?.scrollTo({ y: Math.max(0, initialScrollY), animated: false });
    positionApplied.current = true;
  }, [visible, initialScrollY]);
  useEffect(() => { positionApplied.current = false; if (visible) applyInitialPosition(); }, [visible, initialScrollY, applyInitialPosition]);
  useEffect(() => { if (!mounted) scrollReady.current = { layout: false, content: false }; }, [mounted]);
  const closeHandle = useRef(onClose); closeHandle.current = onClose;
  const handlePan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, gesture) => gesture.dy > 8 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
    onPanResponderRelease: (_, gesture) => { if (gesture.dy > 48 || (gesture.dy > 12 && gesture.vy > 0.8)) closeHandle.current(); },
  })).current;
  const progress = useRef(new Animated.Value(0)).current;
  const requested = useRef(visible); requested.current = visible;
  const awaitingDismiss = useRef(false);
  const onShow = useCallback(() => { if (requested.current) setPresented(true); }, []);
  const onDismiss = useCallback(() => {
    if (!awaitingDismiss.current) return;
    awaitingDismiss.current = false;
    if (requested.current) setMounted(true);
    else closed.current?.();
  }, []);
  useEffect(() => {
    if (awaitingDismiss.current) return;
    if (visible) setMounted(true);
    else if (!presented && mounted) { setMounted(false); closed.current?.(); }
  }, [mounted, presented, visible]);
  useEffect(() => {
    if (!mounted || !presented) return;
    const animation = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start(({ finished }) => {
      if (finished && !requested.current) {
        awaitingDismiss.current = waitForIOSDismiss && Platform.OS === 'ios';
        setMounted(false);
        setPresented(false);
        if (!awaitingDismiss.current) closed.current?.();
      }
    });
    return () => animation.stop();
  }, [mounted, presented, progress, visible, waitForIOSDismiss]);

  const sheetNode = (
    <Animated.View
      ref={sheet}
      style={[
        styles.sheet,
        {
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }],
          maxHeight: Math.max(240, height - Math.max(insets.top, 24) - 16),
          paddingBottom: Math.max(insets.bottom, spacing[4]),
        },
      ]}
    >
      {dismissOnHandleDrag ? (
        <View accessibilityLabel="下滑关闭弹层" {...handlePan.panHandlers} style={styles.handleTouch}>
          <View style={styles.handle} />
        </View>
      ) : (
        <View style={[styles.handle, styles.handleStandalone]} />
      )}
      {content.scrollable ? (
        <ScrollView
          testID="bottom-sheet-scroll"
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          onLayout={() => { scrollReady.current.layout = true; applyInitialPosition(); }}
          onContentSizeChange={() => { scrollReady.current.content = true; applyInitialPosition(); }}
          style={styles.scrollContent}
          contentContainerStyle={styles.scrollInner}
        >
          {content.children}
        </ScrollView>
      ) : (
        <View style={[styles.scrollContent, styles.scrollInner, styles.fixedContent]}>{content.children}</View>
      )}
      {content.footer ? <View style={styles.footer}>{content.footer}</View> : null}
      <GuideSheetBackdrop />
    </Animated.View>
  );

  return (
    <AppModal guideBackdropRef={sheet} animationType="none" onShow={onShow} onDismiss={waitForIOSDismiss ? onDismiss : undefined} onRequestClose={onClose} transparent visible={mounted}>
      <View
        accessibilityLabel={content.accessibilityLabel}
        pointerEvents={visible ? 'auto' : 'none'}
        accessibilityElementsHidden={!visible}
        importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
        style={styles.root}
      >
        <Animated.View style={[StyleSheet.absoluteFill, styles.overlay, { opacity: teaching ? 0 : progress }]} />
        <Pressable accessibilityLabel="关闭弹层" onPress={onClose} style={StyleSheet.absoluteFill} />
        {content.keyboard && Platform.OS === 'ios' ? (
          <KeyboardAvoidingView
            behavior="padding"
            pointerEvents="box-none"
            style={[styles.keyboardHost, { paddingTop: Math.max(insets.top, 24) + 12 }]}
          >
            {sheetNode}
          </KeyboardAvoidingView>
        ) : (
          sheetNode
        )}
      </View>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  keyboardHost: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'flex-end' },
  overlay: { backgroundColor: colors.overlay },
  sheet: {
    alignSelf: 'center',
    backgroundColor: colors.card,
    borderTopLeftRadius: radii.xxxl,
    borderTopRightRadius: radii.xxxl,
    flexShrink: 1,
    maxWidth: 540,
    paddingTop: spacing[3],
    width: '100%',
    ...shadows.modal,
  },
  handleTouch: { height: 36, justifyContent: 'center', marginBottom: spacing[1] },
  handle: {
    alignSelf: 'center',
    backgroundColor: 'rgba(60, 60, 67, 0.20)',
    borderRadius: radii.full,
    height: 5,
    width: 36,
  },
  handleStandalone: {
    marginBottom: spacing[3],
  },
  scrollContent: { paddingHorizontal: spacing[5] },
  scrollInner: { paddingBottom: spacing[3] },
  fixedContent: { flexShrink: 1 },
  footer: {
    paddingHorizontal: spacing[5],
    paddingTop: spacing[3],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});
