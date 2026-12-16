import { StyleSheet, View, type TextStyle } from 'react-native';

import { useWebLayout } from '@/components/platform/web-layout';
import { AppText, PressableCard } from '@/components/ui';
import { Layers, Plane, TrendingUp } from '@/components/ui/icons';
import { colors, radii, spacing } from '@/theme';

import type { WebCoursePromoCatalog, WebCourseViewId } from './course-promo-catalog.web-data';

// Scoped to the course promotion, matching the original site palette.
export const promo = {
  paper: '#FAF9F6',
  ink: '#121620',
  muted: '#5E6574',
  blue: '#205CDD',
  tint: 'rgba(32,92,221,0.15)',
  card: { borderColor: 'rgba(18,22,32,0.09)', backgroundColor: colors.card, borderWidth: 1, borderRadius: 34 },
} as const;

const icons = { icao4: TrendingUp, icao5: Layers, advantages: Plane };

type Props = {
  titleStyle?: TextStyle;
  destinations: WebCoursePromoCatalog['hero']['destinations'];
  onCourse: (id: WebCourseViewId) => void;
  onAdvantages: () => void;
};

export function CourseDestinations({ titleStyle, destinations, onCourse, onAdvantages }: Props) {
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
            <View style={styles.icon}><Icon color={promo.blue} size={20} /></View>
            <AppText style={[styles.title, titleStyle]} variant="sectionTitle">{destination.title}</AppText>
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
    ...promo.card, alignItems: 'center',
    gap: spacing[2], padding: spacing[6],
  },
  icon: {
    alignItems: 'center', backgroundColor: promo.tint, borderRadius: radii.full,
    height: 44, justifyContent: 'center', width: 44,
  },
  title: { color: promo.ink, fontSize: 24, lineHeight: 30, marginTop: spacing[2], textAlign: 'center' },
  description: { color: promo.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
