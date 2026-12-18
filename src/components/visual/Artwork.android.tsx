import { Image } from 'expo-image';
import type { ImageStyle, StyleProp } from 'react-native';
import { artworkSources } from './artwork-sources';

type ArtworkProps = {
  id: string;
  style?: StyleProp<ImageStyle>;
  resizeMode?: 'cover' | 'contain';
};

// Use the same local drawable loader as ArticleCover. After the first tab switch
// the Android RN Image could stay blank until the screen was attached again.
export function Artwork({ id, style, resizeMode = 'cover' }: ArtworkProps) {
  const source = artworkSources[id];
  if (!source) return null;
  return (
    <Image accessible={false} source={source} style={style} contentFit={resizeMode}
      recyclingKey={id} transition={0} />
  );
}
