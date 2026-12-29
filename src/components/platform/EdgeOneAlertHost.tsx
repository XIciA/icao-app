import { useSyncExternalStore } from 'react';
import { Alert, Platform, StyleSheet, View, type AlertButton, type AlertOptions } from 'react-native';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';
import { isEdgeOneProductionWeb } from '@/config/web-runtime';
import { AppModal } from './AppModal';
import { AppText, Button } from '@/components/ui';
import { colors, spacing } from '@/theme';

type PendingAlert = { title: string; message?: string; buttons: AlertButton[]; options?: AlertOptions };
const pending: PendingAlert[] = [];
const listeners = new Set<() => void>();
const publish = () => { for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => pending[0];

// React Native Web's Alert is a no-op. Keep the shared product confirmations
// functional without copying every native screen into a parallel web screen.
if (Platform.OS === 'web' && isEdgeOneProductionWeb()) {
  Alert.alert = (title, message, buttons, options) => {
    pending.push({ title, message, buttons: buttons?.length ? buttons : [{ text: '确定' }], options });
    publish();
  };
}

function alertButtonVariant(style: AlertButton['style']) {
  if (style === 'destructive') return 'destructive';
  if (style === 'cancel') return 'secondary';
  return 'primary';
}

export function EdgeOneAlertHost() {
  const current = useSyncExternalStore(subscribe, snapshot, () => undefined);
  const { width } = useLayoutDimensions();
  if (!current || Platform.OS !== 'web' || !isEdgeOneProductionWeb()) return null;
  const choose = (button: AlertButton) => {
    if (pending[0] !== current) return;
    pending.shift(); publish(); button.onPress?.();
  };
  const dismiss = () => {
    const cancel = current.buttons.find(button => button.style === 'cancel');
    if (cancel) choose(cancel);
    else if (current.options?.cancelable) { pending.shift(); publish(); current.options.onDismiss?.(); }
  };
  const horizontal = current.buttons.length === 2
    && width >= 340
    && current.buttons.every(button => (button.text ?? '确定').length <= 4);
  const ordered = horizontal
    ? current.buttons
    : [...current.buttons.filter(b => b.style !== 'cancel'), ...current.buttons.filter(b => b.style === 'cancel')];

  return <AppModal transparent visible onRequestClose={dismiss}>
    <View style={styles.backdrop} accessibilityViewIsModal>
      <View style={styles.card} accessibilityRole="alert">
        <View style={styles.copy}>
          <AppText style={styles.title} variant="cardTitle">{current.title}</AppText>
          {current.message ? <AppText color={colors.mutedForeground} style={styles.message}>{current.message}</AppText> : null}
        </View>
        <View style={[styles.actions, horizontal ? styles.actionsRow : null]}>
          {ordered.map((button, index) => (
            <Button
              key={index}
              onPress={() => choose(button)}
              style={horizontal ? styles.rowButton : styles.stackButton}
              variant={alertButtonVariant(button.style)}
            >
              {button.text ?? '确定'}
            </Button>
          ))}
        </View>
      </View>
    </View>
  </AppModal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(15, 23, 42, 0.34)', padding: spacing[5] },
  card: {
    width: '100%',
    maxWidth: 320,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderRadius: 22,
    paddingHorizontal: spacing[5],
    paddingTop: spacing[6],
    paddingBottom: spacing[5],
    gap: spacing[5],
    ...Platform.select({
      web: {
        backdropFilter: 'blur(28px) saturate(190%)',
        boxShadow: '0 22px 58px rgba(15, 23, 42, 0.22), 0 0 0 0.5px rgba(15, 23, 42, 0.08)',
      } as object,
    }),
  },
  copy: { gap: spacing[2] },
  title: { fontSize: 17, lineHeight: 23, fontWeight: '700', letterSpacing: -0.25, textAlign: 'center' },
  message: { fontSize: 13.5, lineHeight: 20, textAlign: 'center', fontVariant: ['tabular-nums'] },
  actions: { gap: spacing[2] },
  actionsRow: { flexDirection: 'row' },
  rowButton: { flex: 1 },
  stackButton: { width: '100%' },
});
