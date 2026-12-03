import { StyleSheet, View } from 'react-native';
import { AppText, Button, Card } from '@/components/ui';
import { FileText, type LucideIcon } from '@/components/ui/icons';
import { colors, radii, spacing } from '@/theme';

type Props = {
  title: string;
  icon?: LucideIcon;
  actionLabel?: string;
  onAction?: () => void;
  embedded?: boolean;
};

/** A complete empty state for teaching lists and sections. */
export function TeachingEmptyState({ title, icon: Icon = FileText, actionLabel, onAction, embedded = false }: Props) {
  const content = <View style={styles.content}>
    <View style={styles.icon}><Icon size={28} color={colors.primary} /></View>
    <AppText variant="cardTitle" style={styles.title}>{title}</AppText>
    {actionLabel && onAction ? <Button variant="outline" onPress={onAction}>{actionLabel}</Button> : null}
  </View>;
  return embedded ? content : <Card>{content}</Card>;
}

const styles = StyleSheet.create({
  content: { alignItems: 'center', justifyContent: 'center', gap: spacing[4], paddingVertical: spacing[6], paddingHorizontal: spacing[4] },
  icon: { width: 56, height: 56, borderRadius: radii.xl, backgroundColor: colors.primary10, alignItems: 'center', justifyContent: 'center' },
  title: { textAlign: 'center', color: colors.mutedForeground },
});
