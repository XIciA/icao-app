import { Image } from 'expo-image';
import { type ImageStyle, type StyleProp } from 'react-native';
import { artworkSources } from '@/components/visual/artwork-sources';

export function ArticleCover({ slug, url, alt, style }: { slug: string; url?: string; alt: string; style: StyleProp<ImageStyle> }) {
  const cover = artworkSources['article-' + slug];
  if (!cover && !url) return null;
  return <Image accessibilityLabel={alt} contentFit="cover" source={cover ?? { uri: url }} style={style} />;
}
