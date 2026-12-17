import { playbackSpeeds } from '@/platform/audio/playback-speeds';
import { StyleSheet } from 'react-native';
import { colors, radii, shadows, spacing } from '@/theme';
import { studyMaterial, studySurface } from './study-material';

export const SPEED_MENU_WIDTH = 104;
export const SPEED_MENU_HEIGHT = 9 + 36 * playbackSpeeds.length + 2 * (playbackSpeeds.length - 1);

export const studyAudioStyles = StyleSheet.create({
  root: { alignSelf: 'stretch' },
  integratedRoot: { backgroundColor: 'transparent', borderRadius: 0, borderWidth: 0, gap: 13, padding: 0 },
  integratedHeader: { alignItems: 'center', flexDirection: 'row', gap: spacing[3] },
  integratedLabelRow: { flex: 1, marginBottom: 0, minWidth: 0 },
  integratedLabel: { flex: 1, fontWeight: '600', fontSize: 14.5 },
  integratedTimeline: { minHeight: 44, marginVertical: -7 },
  integratedControls: { alignItems: 'flex-start', flexDirection: 'row', gap: spacing[3] },
  sideControl: { alignItems: 'center', justifyContent: 'center', height: 46, width: 44 },
  integratedPlay: { ...studyMaterial.blueControl, ...studyMaterial.primaryGradient, alignItems: 'center', height: 44, justifyContent: 'center', width: 44 },
  practiceControls: { flex: 1, minWidth: 0 },
  integratedStatus: { alignItems: 'flex-start', flexDirection: 'row', gap: spacing[2.5], minHeight: 52, paddingVertical: spacing[1] },
  labelRow: { alignItems: 'center', flexDirection: 'row', gap: spacing[1.5], marginBottom: 15 },
  label: { flex: 1, fontSize: 13, fontWeight: '500', color: colors.mutedForeground },
  tagDots: { alignItems: 'center', flexDirection: 'row', paddingRight: 2 },
  tagDot: { borderColor: colors.card, borderRadius: radii.full, borderWidth: 2, height: 13, width: 13 },
  tagDotOverlap: { marginLeft: -5 },
  playerRow: { alignItems: 'center', flexDirection: 'row', gap: 12, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: studySurface, borderRadius: 18 },
  play: { ...studyMaterial.blueControl, ...studyMaterial.primaryGradient, alignItems: 'center', height: 42, justifyContent: 'center', width: 42 },
  playIcon: { marginLeft: 2 },
  timeline: { flex: 1, minWidth: 0, marginVertical: -1 },
  speed: { backgroundColor: colors.card, borderRadius: radii.full, minWidth: 44, minHeight: 28, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 4, boxShadow: '0px 1px 3px rgba(15,23,42,0.08)' },
  integratedSpeed: { minWidth: 44 },
  speedText: { color: colors.foreground, fontWeight: '600', fontVariant: ['tabular-nums'], fontSize: 12.5 },
  modalLayer: { flex: 1 },
  speedMenu: { backgroundColor: 'rgba(255,255,255,0.96)', borderColor: colors.border, borderRadius: 16, borderWidth: 0.5, gap: 2, padding: 4, position: 'absolute', width: SPEED_MENU_WIDTH, ...shadows.modal },
  speedOption: { alignItems: 'center', borderRadius: 11, flexDirection: 'row', justifyContent: 'space-between', minHeight: 36, paddingHorizontal: 11 },
  speedOptionSelected: { backgroundColor: colors.primary06 },
  speedOptionText: { fontWeight: '600', fontVariant: ['tabular-nums'], fontSize: 12.5 },
  error: { alignItems: 'flex-start', backgroundColor: 'rgba(219,43,51,0.08)', borderColor: 'rgba(219,43,51,0.25)', borderRadius: radii.xl, borderWidth: 1, flexDirection: 'row', gap: spacing[2.5], padding: spacing[3] },
  generated: { alignItems: 'flex-start', backgroundColor: colors.primary06, borderColor: colors.primary20, borderRadius: radii.xl, borderWidth: 1, flexDirection: 'row', gap: spacing[2.5], padding: spacing[3] },
  errorCopy: { flex: 1 },
  retry: { alignItems: 'center', flexDirection: 'row', gap: spacing[1], padding: spacing[1] },
  controlDisabled: { opacity: 0.42 },
  pressed: { opacity: 0.75, transform: [{ scale: 0.95 }] },
});
