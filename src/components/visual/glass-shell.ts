import { Platform, type ViewStyle } from 'react-native';
import { colors, radii } from '@/theme';

export const glassShell: ViewStyle = {
  // Keep the filtered Web background behind the icon within this control.
  ...Platform.select({ web: { isolation: 'isolate' } as ViewStyle }),
  borderRadius: radii.full,
  borderColor: colors.glassBorder,
  borderWidth: 1,
  boxShadow: '0 6px 28px rgba(15,23,42,0.10), 0 0 0 0.5px rgba(15,23,42,0.08)',
};
