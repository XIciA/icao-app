import { readTopicStatesBatch } from '../platform/learning-store';
import type { StudyScope } from '@icao/contracts';
import type { QuestionBankTopic } from '../types';

export type CatalogProgressMap = Record<string, {
  learned: number;
  total: number;
  lastVisit?: number;
  completedIds?: string[];
}>;

/** Read once for both sentence layouts, retaining the stable IDs of protected cards. */
export async function loadCatalogProgress(
  topics: readonly QuestionBankTopic[],
  scope: StudyScope = 'all',
  includeCompletedIds = false,
): Promise<CatalogProgressMap> {
  const statesByTopic = await readTopicStatesBatch(topics);
  return Object.fromEntries(topics.map(topic => {
    const states = statesByTopic[topic.id] ?? {};
    const ids = new Set(topic.scopeCardIds?.[scope] ?? topic.cards.map(card => card.id));
    for (const card of topic.cards) if (card.retired) ids.delete(card.id);
    const completedIds = includeCompletedIds ? [] as string[] : undefined;
    let learned = 0, lastVisit = 0;
    for (const id of ids) {
      const state = states[id];
      if (!state) continue;
      if (state.completed) {
        learned++;
        completedIds?.push(id);
      }
      const visited = Date.parse(state.lastVisitedAt ?? (state.visited ? state.updatedAt : ''));
      if (visited > lastVisit) lastVisit = visited;
    }
    return [topic.id, {
      learned: Math.min(learned, topic.declaredCardCount),
      total: topic.declaredCardCount,
      ...(lastVisit ? { lastVisit } : {}),
      ...(completedIds ? { completedIds } : {}),
    }];
  }));
}
