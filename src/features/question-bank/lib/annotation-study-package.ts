import type { QuestionBankCardTarget } from '../annotations/types';
import { cardIdentityKey, type CardReference } from '../data/card-references.native';
import type { QuestionBankDataset, QuestionBankStudyItem, QuestionBankStudyPackage } from '../types';

/** Freeze the visible collection, not the live annotations, for this attempt. */
export function annotationStudyPackage(
  targets: readonly QuestionBankCardTarget[],
  references: ReadonlyMap<string, CardReference>,
  banks: readonly QuestionBankDataset[],
  initial: QuestionBankCardTarget,
  title: string,
): QuestionBankStudyPackage | undefined {
  const unique = [...new Map(targets.map(target => [cardIdentityKey(target), target])).values()];
  const items: QuestionBankStudyItem[] = [];
  for (const target of unique) {
    const reference = references.get(cardIdentityKey(target));
    const location = reference?.location;
    const bank = banks.find(bank => bank.id === target.bankId);
    if (reference?.status !== 'ready' || !location?.card || location.card.retired || !bank) return undefined;
    const topic = { id: location.topicId, name: location.topicTitle, declaredCardCount: 1, cards: [location.card] };
    const category = { id: location.categoryId, name: location.categoryTitle, declaredTopicCount: 1, declaredCardCount: 1, topics: [topic] };
    // Metadata and original card identity are shared with the standard study flow.
    items.push({ id: cardIdentityKey(target), dataset: bank, category, topic, card: location.card });
  }
  const initialItemId = cardIdentityKey(initial);
  if (!items.length || !items.some(item => item.id === initialItemId)) return undefined;
  return {
    id: `collection-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    startedAt: new Date().toISOString(), initialItemId, items, progressMode: 'persistent',
    record: { bankId: items[0].dataset.id, bankTitle: '我的标注', categoryTitle: title,
      topicTitle: title, recordType: 'session', source: 'question-bank' },
  };
}
