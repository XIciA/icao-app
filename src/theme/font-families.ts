import { Platform } from 'react-native';

// Preserve the public type roles while rendering all interface text in the device font.
const system = Platform.OS === 'ios' ? 'System' : 'sans-serif';
export const fonts = {
  sansRegular: system,
  sansMedium: Platform.OS === 'android' ? 'sans-serif-medium' : system,
  sansSemibold: Platform.OS === 'android' ? 'sans-serif-medium' : system,
  serifSemibold: system,
  monoRegular: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
} as const;
