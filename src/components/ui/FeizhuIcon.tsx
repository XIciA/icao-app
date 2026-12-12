import { Platform } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors } from '@/theme';

/** Lightweight Feizhu pig-head mark aligned with the brand logo tilt, curled ears, and oval snout. */
export function FeizhuIcon({ size = 20, color = colors.primary }: { size?: number; color?: string }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...(Platform.OS === 'web' ? { 'aria-hidden': true } : { accessibilityElementsHidden: true })}>
    <Path
      d="M7.70 8.19A8 8 0 0 1 13.73 5.75C14.07 3.93 15.67 2.20 17.50 2.25C18.80 2.29 19.70 3.25 19.47 3.97C19.27 4.60 18.20 4.50 17.80 5.23C17.50 5.77 17.63 6.37 17.21 6.69A8 8 0 1 1 6.03 10.75C5.40 10.77 4.75 10.57 4.13 11.17C3.51 11.77 3.10 12.47 2.73 12.03C2.27 11.47 2.30 9.93 3.07 8.93C4.20 7.47 6.43 7.27 7.70 8.19Z"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M10.87 10.31C11.02 10.79 10.89 11.25 10.58 11.36C10.26 11.46 9.88 11.16 9.73 10.69C9.58 10.21 9.71 9.75 10.02 9.64C10.34 9.54 10.72 9.84 10.87 10.31ZM14.67 9.01C14.82 9.49 14.69 9.95 14.38 10.06C14.06 10.16 13.68 9.86 13.53 9.39C13.38 8.91 13.51 8.45 13.82 8.34C14.14 8.24 14.52 8.54 14.67 9.01Z"
      fill={color}
    />
    <Path
      d="M18.27 13.02C19.26 14.61 18.36 16.97 16.25 18.28C14.14 19.60 11.63 19.38 10.63 17.78C9.64 16.19 10.54 13.83 12.65 12.52C14.76 11.20 17.27 11.42 18.27 13.02Z"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M13.25 15.20L13.35 16.40M15.55 14.30L15.65 15.50"
      stroke={color}
      strokeWidth={1.5}
      strokeLinecap="round"
    />
  </Svg>;
}
