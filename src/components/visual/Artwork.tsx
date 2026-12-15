import { Image, type ImageProps } from 'react-native';
import { artworkSources } from './artwork-sources';

export function Artwork({ id, resizeMode = 'cover', ...props }: Omit<ImageProps, 'source'> & { id: string }) {
  const source = artworkSources[id];
  if (!source) return null;
  return <Image accessible={false} fadeDuration={0} {...props} resizeMode={resizeMode} source={source} />;
}
