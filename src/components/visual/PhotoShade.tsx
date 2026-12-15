import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

const shades = {
  hotspot: [[0.32, 0], [0.58, 0.26], [1, 0.82]],
  poster: [[0.22, 0], [0.55, 0.34], [1, 0.8]],
  book: [[0, 0.12], [0.36, 0], [0.58, 0.18], [1, 0.78]],
  voice: [[0, 0.64], [0.5, 0.34], [1, 0.1]],
  radio: [[0, 0.74], [0.48, 0.44], [1, 0.16]],
  mock: [[0, 1], [0.38, 0.82], [0.66, 0.12], [1, 0]],
} as const;

export function PhotoShade({ tone }: { tone: keyof typeof shades }) {
  const key = 'shade' + useId().replace(/[^a-z0-9]/gi, '');
  const horizontal = tone !== 'poster' && tone !== 'book' && tone !== 'hotspot';
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    <Svg width="100%" height="100%">
      <Defs><LinearGradient id={key} x1="0%" y1="0%" x2={horizontal ? '100%' : '0%'} y2={horizontal ? '18%' : '100%'}>
        {shades[tone].map(([offset, opacity]) => <Stop key={offset} offset={offset} stopColor={tone === 'mock' ? '#f5f5f7' : '#081020'} stopOpacity={opacity} />)}
      </LinearGradient></Defs>
      <Rect width="100%" height="100%" fill={'url(#' + key + ')'} />
    </Svg>
  </View>;
}
