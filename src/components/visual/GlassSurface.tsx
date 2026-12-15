import { Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import { colors, radii } from '@/theme';

export { glassShell } from './glass-shell';

export function GlassSurface() {
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.surface]} />;
}
const styles = StyleSheet.create({
  surface: {
    backgroundColor: Platform.OS === 'web' ? colors.glass : 'rgba(255,255,255,0.96)',
    borderRadius: radii.full,
    ...Platform.select({ web: { zIndex: -1, backdropFilter: 'blur(26px) saturate(185%)' } as ViewStyle }),
  },
});
