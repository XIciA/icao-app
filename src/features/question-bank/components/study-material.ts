import { Platform, StyleSheet, type ViewStyle } from 'react-native';
import { colors } from '@/theme';

function controlGradient(from: string, to: string): ViewStyle {
  const image = `linear-gradient(180deg, ${from} 0%, ${to} 100%)`;
  return Platform.OS === 'web'
    ? { backgroundImage: image } as ViewStyle
    : { experimental_backgroundImage: image };
}

/** Shared by the study header, toolbar, deck and embedded community card. */
export const studySurface = '#F5F5F7';
export const studyInk = '#3A3A3C';
export const studyMaterial = StyleSheet.create({
  bar: {
    backgroundColor: 'rgba(245,245,247,0.88)',
    ...Platform.select({ web: { backdropFilter: 'blur(24px) saturate(180%)' } as ViewStyle }),
  },
  card: {
    backgroundColor: colors.card, borderRadius: 24, borderWidth: 0.5, borderColor: 'rgba(60,60,67,0.06)',
    boxShadow: '0px 2px 6px rgba(15,23,42,0.03), 0px 10px 28px rgba(15,23,42,0.055)',
  },
  pill: {
    backgroundColor: Platform.OS === 'ios' ? 'transparent' : 'rgba(255,255,255,0.66)', borderColor: 'rgba(60,60,67,0.07)', borderRadius: 999, borderWidth: 0.5,
    alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 4, minHeight: 34, paddingHorizontal: 11,
    boxShadow: '0px 2px 8px rgba(15,23,42,0.05)',
  },
  pillText: { color: studyInk, fontSize: 12.5, lineHeight: 17, fontWeight: '500' },
  tool: {
    backgroundColor: colors.card, borderColor: 'rgba(60,60,67,0.06)', borderRadius: 999, borderWidth: 0.5,
    alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 4, minHeight: 34, paddingHorizontal: 12,
    boxShadow: '0px 1px 4px rgba(15,23,42,0.045)',
  },
  toolActive: { backgroundColor: 'rgba(0,122,255,0.13)', borderColor: 'transparent', boxShadow: 'none' },
  toolText: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  headingText: { fontSize: 14.5, fontWeight: '600', lineHeight: 20, flexShrink: 1 },
  primaryGradient: controlGradient('#1B8BFF', '#0070E8'),
  recordingGradient: controlGradient('#FF453A', '#E02820'),
  blueControl: { backgroundColor: colors.primary, borderRadius: 999, boxShadow: '0px 4px 14px rgba(0,122,255,0.24)' },
});

// Match the workbench's fixed counter and four equal-width mobile controls.
// Compact widths keep the labels on one line without a horizontal scroller.
export function studyToolLayout(width: number) {
  const wide = width >= 540;
  const compact = width <= 380;
  const tiny = width < 350;
  return {
    gap: wide ? 8 : tiny ? 3 : compact ? 4.5 : 6,
    tool: {
      ...(!wide && { flex: 1, minWidth: 0 }),
      gap: compact ? 3 : 3.5,
      paddingHorizontal: wide ? 14 : tiny ? 1 : compact ? 4 : 6,
    },
    text: { fontSize: compact ? 12.5 : 13, flexShrink: 1 },
    counter: { paddingHorizontal: wide ? 14 : tiny ? 5 : compact ? 9 : 10, maxWidth: '30%' as const },
  };
}
