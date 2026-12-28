import { categoryArt, categoryName } from '@/features/question-bank/lib/catalog-browser';
import { artworkSources } from '@/components/visual/artwork-sources';
import type { RadioTrack } from './types';

export const playbackModes = { order: '顺序播放', repeatOne: '单曲循环', shuffle: '随机播放' } as const;

/** One category identity for the full player, mini-player and its queue. */
export function radioPresentation(track?: RadioTrack) {
  const category = { id: track?.categoryId ?? '', name: track?.categoryTitle ?? '' };
  const cover = categoryArt(category);
  return {
    art: cover && artworkSources[cover] ? cover : 'discover-radio',
    title: track?.series ? track.title : categoryName(category) || track?.topicTitle || track?.bankTitle || '随身听',
  };
}
