import { contentReleaseOf } from '../data/content-version.native';
import { questionBankRepository } from '../data/repository.native';
import type { QuestionBankDataset, QuestionBankStudyPackage } from '../types';
import { isTopicLocked } from './catalog-browser';
import { sentenceScenario, sentenceScenarioPackage } from './sentence-scenarios';
import { scopeTopic } from './study-scope';
import type { StudyScope } from '@icao/contracts';
import { ApiClientError } from '@/platform/api-client';

export type PracticeSelection = { kind: 'story' | 'scene'; id: string };

/** Assemble a session from the current scope. Never give combined content a new storage identity. */
export async function loadCatalogPractice(
  bank: QuestionBankDataset,
  selection: PracticeSelection,
  scope: StudyScope,
): Promise<QuestionBankStudyPackage | undefined> {
  const scene = selection.kind === 'scene';
  if (bank.id !== (scene ? 'sentences900' : 'storytelling')) throw new Error('invalid_practice_selection');
  const categories = bank.categories.filter(c => scene || c.id === selection.id);
  if (!categories.length) throw new Error('unknown_category');
  const loaded = await Promise.all(categories.map(async category => {
    const topics = category.topics.filter(topic => !isTopicLocked(bank, topic) && (!scene ||
      (topic.scopeCardIds?.all ?? topic.cards.map(card => card.id)).some(cardId => sentenceScenario(cardId)?.id === selection.id)));
    return { ...category, topics: await Promise.all(topics.map(async summary => {
      const ids = summary.scopeCardIds?.[scene ? 'all' : scope] ?? summary.cards.filter(card => !card.retired).map(card => card.id);
      const allowed = summary.access?.level === 'member' && bank.access?.membershipActive !== true
        ? new Set(summary.access.freeCardIds ?? summary.cards.map(card => card.id)) : undefined;
      const expected = new Set(ids.filter(id => (!allowed || allowed.has(id)) && (!scene || sentenceScenario(id)?.id === selection.id)));
      if (!expected.size) return { ...summary, cards: [] };
      // A failed level must not quietly shorten a scene. An offline topic can
      // still be used when it contains every card in this particular selection.
      const item = await questionBankRepository.getTopic(bank.id, category.id, summary.id, contentReleaseOf(bank));
      if (!item) throw new Error('question_bank_topic_not_found');
      const scoped = scopeTopic(bank.id, item, scope);
      const cards = scoped.cards.filter(card => !card.retired && expected.delete(card.id));
      if (expected.size) {
        if (item.offlineContent) throw new ApiClientError(item.offlineContent === 'outdated' ? 'offline_content_outdated' : 'offline_content_incomplete', 0);
        if (item.access?.level === 'member' && item.access.availableCardCount < item.access.declaredCardCount) {
          throw new ApiClientError('membership_required', 403);
        }
        throw new Error('question_bank_topic_incomplete');
      }
      return { ...scoped, cards };
    })) };
  }));
  const dataset = { ...bank, categories: loaded };
  const result: QuestionBankStudyPackage = scene ? sentenceScenarioPackage(dataset, selection.id) : {
    id: `${selection.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    startedAt: new Date().toISOString(),
    progressMode: 'persistent',
    resumePractice: true,
    items: loaded.flatMap(category => category.topics.flatMap(topic =>
      topic.cards.map(card => ({ id: card.id, dataset, category, topic, card })))),
    record: {
      bankId: dataset.id, bankTitle: dataset.title, categoryTitle: loaded[0].name, topicTitle: loaded[0].name,
      recordType: 'session', source: 'question-bank',
    },
  };
  return result.items.length ? result : undefined;
}
