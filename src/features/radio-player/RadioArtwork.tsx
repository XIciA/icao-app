import type { StyleProp, ViewStyle, ImageStyle } from 'react-native';
import { Artwork } from '@/components/visual/Artwork';
import { DiscoveryCoverImage } from '../discovery-next/ui/DiscoveryCoverImage';
import { radioPresentation } from './presentation';
import type { RadioTrack } from './types';

/** Retain the bank artwork, and use the matching article or call cover for a series. */
export function RadioArtwork({ track, style, radius }: { track?: RadioTrack; style: StyleProp<ViewStyle & ImageStyle>; radius: number }) {
  if (!track?.series) return <Artwork id={radioPresentation(track).art} style={style}/>;
  return <DiscoveryCoverImage source={track.series.cover} borderRadius={radius} style={style}
    fallbackIcon={track.series.kind === 'read' ? 'book-open' : 'headphones'} compactFallback showHairlineBorder={false}/>;
}
