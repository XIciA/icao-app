import { Platform } from 'react-native';
import Svg, { Circle, Ellipse, Path } from 'react-native-svg';
import { colors } from '@/theme';

/** Round, letter-free Feizhu mark shared by account and teaching entry points. */
export function FeizhuIcon({ size = 20, color = colors.primary }: { size?: number; color?: string }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...(Platform.OS === 'web' ? { 'aria-hidden': true } : { accessibilityElementsHidden: true })}>
    <Path d="M5.2 6.7 3.8 2.8Q8 2.4 9 5M14.8 5Q17 2.4 20.2 2.8l-1.4 3.9" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
    <Circle cx={12} cy={13} r={8.5} stroke={color} strokeWidth={1.7} />
    <Circle cx={8.7} cy={11} r={0.8} fill={color} /><Circle cx={15.3} cy={11} r={0.8} fill={color} />
    <Ellipse cx={12} cy={15.4} rx={4.3} ry={3} stroke={color} strokeWidth={1.7} />
    <Path d="M10.5 15v.8M13.5 15v.8" stroke={color} strokeWidth={1.7} strokeLinecap="round" />
  </Svg>;
}
