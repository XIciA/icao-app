import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Modal, StyleSheet, View, type ModalProps } from 'react-native';
import { useLastVisibleValue } from './useLastVisibleValue';

export function AppModal({ children, visible = true, ...props }: ModalProps) {
  const content = useLastVisibleValue(visible, children);
  return (
    <Modal {...props} visible={visible}>
      <SafeAreaProvider>
        <View
          pointerEvents={visible ? 'auto' : 'none'}
          accessibilityElementsHidden={!visible}
          importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
          style={styles.content}
        >
          {content}
        </View>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({ content: { flex: 1 } });
