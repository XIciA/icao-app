import { useContext, useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { StyleSheet, View, type ModalProps } from 'react-native';

import { AppModalHostContext } from './modal-host-context';
import { GuideModalScope } from '@/features/usage-guide/GuideBindings';

type AppModalProps = Omit<ModalProps, 'onDismiss' | 'onRequestClose' | 'onShow'> & {
  children?: ReactNode;
  guideBackdropRef?: RefObject<View | null>;
  onDismiss?: () => void;
  onRequestClose?: () => void;
  onShow?: () => void;
};

// One Escape event belongs to the frontmost layer, even if its handler
// synchronously removes that layer and exposes the sheet underneath.
function createLayers(target: Document) {
  const stack: (() => void)[] = [];
  const handleKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || !stack.length) return;
    event.preventDefault();
    stack[stack.length - 1]();
  };
  return (close: () => void) => {
    if (!stack.length) target.addEventListener('keydown', handleKey);
    stack.push(close);
    return () => {
      const index = stack.indexOf(close);
      if (index >= 0) stack.splice(index, 1);
      if (!stack.length) target.removeEventListener('keydown', handleKey);
    };
  };
}
const layers = new WeakMap<Document, ReturnType<typeof createLayers>>();
function registerLayer(target: Document, close: () => void) {
  const register = layers.get(target) ?? createLayers(target);
  layers.set(target, register);
  return register(close);
}

export function AppModal({ children, onDismiss, onRequestClose, onShow, visible = true, guideBackdropRef }: AppModalProps) {
  const host = useContext(AppModalHostContext);

  const callbacks = useRef({ onDismiss, onRequestClose, onShow });
  callbacks.current = { onDismiss, onRequestClose, onShow };
  useEffect(() => {
    if (!visible) return;
    callbacks.current.onShow?.();
    const unregister = registerLayer(document, () => callbacks.current.onRequestClose?.());
    return () => {
      unregister();
      callbacks.current.onDismiss?.();
    };
  }, [visible]);

  if (!visible || !host) return null;
  return createPortal(
    <View style={styles.layer} pointerEvents="box-none">
      <GuideModalScope visible={visible} backdrop={guideBackdropRef}>{children}</GuideModalScope>
    </View>,
    host,
  );
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFillObject, zIndex: 0 },
});
