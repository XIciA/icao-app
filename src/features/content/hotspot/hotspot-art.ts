import { getEmbeddedQuestionBanks } from '@/features/question-bank/data/repository.native';
import { categoryArt } from '@/features/question-bank/lib/catalog-browser';
import type { OpiHotspotBrief } from './types';

let artworkByTopic: Map<string, string> | undefined;

export function hotspotArt(brief: OpiHotspotBrief) {
  if (!artworkByTopic) {
    const opi = getEmbeddedQuestionBanks().find(bank => bank.id === 'opi');
    artworkByTopic = new Map();
    for (const category of opi?.categories ?? []) {
      for (const topic of category.topics) artworkByTopic.set(topic.id, categoryArt(category));
    }
  }
  for (const topic of brief.topics) {
    const id = artworkByTopic.get(topic.topicId);
    if (id) return id;
  }
  return 'discover-hotspot';
}
