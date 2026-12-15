import { Platform, type TextStyle, type ViewStyle } from 'react-native';

import { fonts } from './font-families';

export const colors = {
  grouped: '#F2F2F7',
  stage: '#0C0D12',
  tertiary: '#8E8E93',
  glass: 'rgba(255,255,255,0.76)',
  glassBorder: 'rgba(255,255,255,0.85)',
  background: '#FFFFFF',
  foreground: '#1D1D1F',
  card: '#FFFFFF',
  cardForeground: '#1D1D1F',
  primary: '#007AFF',
  primaryForeground: '#FFFFFF',
  secondary: '#F5F5F7',
  secondaryForeground: '#1D1D1F',
  muted: '#F5F5F7',
  mutedForeground: '#6E6E73',
  accent: '#C96000',
  accentForeground: '#FFFFFF',
  destructive: '#D70015',
  destructiveForeground: '#FFFFFF',
  answerCorrect: '#248A3D',
  successForeground: '#248A3D',
  answerCorrectBackground: 'rgba(36, 138, 61, 0.10)',
  answerCorrectBorder: 'rgba(36, 138, 61, 0.45)',
  border: 'rgba(60, 60, 67, 0.12)',
  input: 'rgba(60, 60, 67, 0.12)',
  ring: '#007AFF',
  primary06: 'rgba(0, 122, 255, 0.06)',
  primary08: 'rgba(0, 122, 255, 0.08)',
  primary10: 'rgba(0, 122, 255, 0.10)',
  primary20: 'rgba(0, 122, 255, 0.20)',
  card80: 'rgba(255, 255, 255, 0.80)',
  background72: 'rgba(255, 255, 255, 0.72)',
  overlay: 'rgba(60, 60, 67, 0.30)',
} as const;

export const spacing = {
  0: 0,
  1: 4,
  1.5: 6,
  2: 8,
  2.5: 10,
  3: 12,
  3.5: 14,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
  20: 80,
  24: 96,
} as const;

export const radii = {
  sm: 10,
  md: 13,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 28,
  full: 999,
} as const;

export { fonts };

export const type = {
  pageTitle: { fontSize: 34, lineHeight: 40, fontWeight: '700', letterSpacing: -0.85, color: colors.foreground },
  sectionTitle: { fontSize: 21, lineHeight: 28, fontWeight: '700', letterSpacing: -0.462, color: colors.foreground },
  widgetTitle: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.mutedForeground },
  groupTitle: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.mutedForeground },
  cardTitle: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.25, color: colors.foreground },
  body: { fontSize: 15, lineHeight: 21, color: colors.foreground },
  caption: { fontSize: 13, lineHeight: 18, color: colors.mutedForeground },
  micro: { fontSize: 11, lineHeight: 15, fontWeight: '500' },
} as const satisfies Record<string, TextStyle>;

export const shadows = {
  card: Platform.OS === 'android' ? {
    boxShadow: '0 2px 6px rgba(15, 23, 42, 0.06)',
  } satisfies ViewStyle : {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.05,
    shadowRadius: 18,
    elevation: 2,
  } satisfies ViewStyle,
  floating: Platform.OS === 'android' ? {
    boxShadow: '0 8px 18px rgba(0, 0, 0, 0.07)',
  } satisfies ViewStyle : {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.07,
    shadowRadius: 18,
    elevation: 6,
  } satisfies ViewStyle,
  modal: Platform.OS === 'android' ? {
    boxShadow: '0 -8px 24px rgba(15, 23, 42, 0.10)',
  } satisfies ViewStyle : {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.10,
    shadowRadius: 24,
    elevation: 12,
  } satisfies ViewStyle,
} as const;

export const motion = {
  pressScale: 0.972,
  quick: 140,
  standard: 220,
} as const;
