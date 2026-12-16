import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { colors, spacing } from '@/theme';
import { AppText } from '../ui';

export function GlobalLoadingScreen() {
  return (
    <View style={styles.root} testID="global-loading-screen">
      <ActivityIndicator accessibilityRole="progressbar" accessibilityLabel="正在准备学习空间" color={colors.mutedForeground} size="small" testID="global-loading-spinner" />
      <AppText style={styles.title} variant="sectionTitle">正在准备学习空间</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 19, lineHeight: 25, fontWeight: '700', textAlign: 'center' },
  root: {
    alignItems: 'center',
    backgroundColor: colors.background,
    flex: 1,
    gap: spacing[3],
    justifyContent: 'center',
    paddingHorizontal: spacing[6],
    paddingBottom: 40,
    width: '100%',
  },
});
