import { StyleSheet, View } from 'react-native';

import { radii } from '@/theme';

export function VocabularyProgress({ value, thin }: { value: number; thin?: boolean }) {
  const percent = `${Math.max(0, Math.min(1, value)) * 100}%` as `${number}%`;
  return (
    <View accessibilityLabel={`进度 ${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`} style={[styles.track, thin && styles.thin]}>
      <View style={[styles.fill, { width: percent }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { backgroundColor:'rgba(60,60,67,.08)', borderRadius:radii.full, height:5, overflow: 'hidden' },
  thin: {height:3},
  fill: { backgroundColor: '#007aff', borderRadius: radii.full, height: '100%' },
});
