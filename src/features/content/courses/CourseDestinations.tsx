import { StyleSheet, View } from 'react-native';

import { useWebLayout } from '@/components/platform/web-layout';
import { AppText, PressableCard } from '@/components/ui';
import { Layers, Plane, TrendingUp } from '@/components/ui/icons';
import { colors, radii, spacing } from '@/theme';

import type { WebCoursePromoCatalog, WebCourseViewId } from './course-promo-catalog.web-data';

const icons = { icao4: TrendingUp, icao5: Layers, advantages: Plane };

type Props = {
  destinations: WebCoursePromoCatalog['hero']['destinations'];
  onCourse: (id: WebCourseViewId) => void;
  onAdvantages: () => void;
};

export function CourseDestinations({ destinations, onCourse, onAdvantages }: Props) {
  const { isMobile, mode } = useWebLayout();
  return (
    <View style={[styles.grid, !isMobile && styles.row]} testID={`course-promo-hero-grid-${mode}`}>
      {destinations.map(destination => {
        const Icon = icons[destination.id];
        return (
          <PressableCard
            accessibilityLabel={`${destination.title}：${destination.description}`}
            elevated={false}
            key={destination.id}
            onPress={() => destination.id === 'advantages' ? onAdvantages() : onCourse(destination.viewId)}
            style={[styles.card, !isMobile && styles.column]}
          >
            <View style={styles.icon}><Icon color={colors.primary} size={20} /></View>
            <AppText style={styles.title} variant="sectionTitle">{destination.title}</AppText>
            <AppText style={styles.description} variant="caption">{destination.description}</AppText>
          </PressableCard>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { gap: spacing[4], marginTop: spacing[8], maxWidth: 896, width: '100%' },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  column: { flex: 1 },
  card: {
    alignItems: 'center', backgroundColor: colors.card, borderWidth: 1, borderRadius: radii.xl,
    gap: spacing[2], padding: spacing[6],
  },
  icon: {
    alignItems: 'center', backgroundColor: colors.primary10, borderRadius: radii.full,
    height: 44, justifyContent: 'center', width: 44,
  },
  title: { fontSize: 24, lineHeight: 30, marginTop: spacing[2], textAlign: 'center' },
  description: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
