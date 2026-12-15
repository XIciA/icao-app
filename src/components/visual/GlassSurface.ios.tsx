import { BlurView } from 'expo-blur';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { StyleSheet, View } from 'react-native';
import { radii } from '@/theme';
export { glassShell } from './glass-shell';

export function GlassSurface() {
  return <View pointerEvents="none" style={styles.clip}>
    {isGlassEffectAPIAvailable() && isLiquidGlassAvailable()
      ? <GlassView colorScheme="light" glassEffectStyle="regular" style={styles.fill} />
      : <BlurView tint="systemChromeMaterialLight" intensity={85} style={styles.fill} />}
  </View>;
}
const styles = StyleSheet.create({
  clip: { ...StyleSheet.absoluteFillObject, overflow: 'hidden', borderRadius: radii.full },
  fill: { flex: 1, borderRadius: radii.full },
});
