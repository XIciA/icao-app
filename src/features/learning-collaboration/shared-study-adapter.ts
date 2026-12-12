import type { CollaborationQuestion, CollaborationStudyCatalog } from '@icao/contracts/learning-collaboration';
import type { AnnotationTextBlockId, AnnotationToneKey, QuestionBankAnnotationStore } from '@/features/question-bank/annotations/types';
import { contentFingerprint } from '@/features/question-bank/annotations/text';
import { questionBankCardTargetKey } from '@/features/question-bank/annotations/card-index';
import type { QuestionBankCard, QuestionBankDataset, QuestionBankStudyPackage, QuestionBankCategory, QuestionBankTopic } from '@/features/question-bank/types';
import type { CatalogProgressMap } from '@/features/question-bank/lib/catalog-progress';

/** Metadata may use the bundled catalog for old shares; question text never does. */
export function sharedCatalogDatasets(catalog: CollaborationStudyCatalog<QuestionBankDataset>, embedded: QuestionBankDataset[]) {
  return catalog.banks.map(bank => {
    if (bank.metadataComplete) return bank.dataset;
    const fallback = embedded.find(dataset => dataset.id === bank.dataset.id);
    if (!fallback) return bank.dataset;
    return { ...fallback, ...bank.dataset, categories: bank.dataset.categories.map(category => {
      const oldCategory = fallback.categories.find(entry => entry.id === category.id);
      return { ...oldCategory, ...category, name: oldCategory?.name ?? category.name, topics: category.topics.map(topic => {
        const oldTopic = oldCategory?.topics.find(entry => entry.id === topic.id);
        return { ...oldTopic, ...topic, name: oldTopic?.name ?? topic.name, cards: [] };
      }) };
    }) };
  });
}

export function sharedCatalogProgress(dataset: QuestionBankDataset, progress: CollaborationStudyCatalog['banks'][number]['progress']): CatalogProgressMap {
  return Object.fromEntries(dataset.categories.flatMap(category => category.topics.map(topic => [topic.id, {
    learned: (topic.scopeCardIds?.all ?? topic.cards.map(card => card.id)).filter(id => progress[id]?.completed).length,
    total: topic.declaredCardCount,
  }])));
}

function snapshotCard(question: CollaborationQuestion): QuestionBankCard {
  if (question.sourceCard) return { ...question.sourceCard, id: question.cardId } as QuestionBankCard;
  if (question.image) return { id: question.cardId, taskTitle: question.title, kind: 'image', image: question.image, imageAlt: question.imageAlt ?? question.title };
  return { id: question.cardId, taskTitle: question.title, audioText: question.audioText, audioTextZh: question.audioTextZh,
    referenceText: question.referenceText, referenceTextZh: question.referenceTextZh, audio: question.audio,
    choices: question.choices, correctChoiceIndex: question.correctChoiceIndex };
}

export function sharedStudyPackage(dataset: QuestionBankDataset, category: QuestionBankCategory, topic: QuestionBankTopic, questions: CollaborationQuestion[], studentId: string, syncedAt: string): QuestionBankStudyPackage {
  const annotations: QuestionBankAnnotationStore = { version: 2, legacyImported: true, tagDefinitions: [], highlightDefinitions: [], entries: {} };
  const cards = questions.map(snapshotCard);
  const sharedTopic = { ...topic, cards };
  const states: NonNullable<QuestionBankStudyPackage['readOnlySnapshot']>['states'] = {};
  const answers: Record<string, string> = {};
  questions.forEach(question => {
    const target = { bankId: dataset.id, categoryId: category.id, topicId: topic.id, cardId: question.cardId };
    const tagIds = question.tags.map(tag => {
      const id = `shared-tag:${tag.color}:${tag.label}`;
      if (!annotations.tagDefinitions.some(entry => entry.id === id)) annotations.tagDefinitions.push({ id, label: tag.label, color: tag.color as AnnotationToneKey });
      return id;
    });
    const highlights = question.highlights.map(mark => {
      const id = `shared-highlight:${mark.color}:${mark.label ?? ''}`;
      if (!annotations.highlightDefinitions.some(entry => entry.id === id)) annotations.highlightDefinitions.push({ id, label: mark.label ?? mark.color, color: mark.color as AnnotationToneKey });
      const source = mark.blockId === 'reference' ? question.referenceText : mark.blockId.startsWith('choice-') ? question.choices?.[Number(mark.blockId.slice(7))] : question.audioText;
      return { blockId: mark.blockId as AnnotationTextBlockId, wordIndex: mark.wordIndex, colorId: id, quote: mark.quote, sentence: '', contentFingerprint: mark.contentFingerprint || contentFingerprint(source ?? '') };
    });
    annotations.entries[questionBankCardTargetKey(target)] = { ...target, tagIds, highlights, note: question.note, updatedAt: question.updatedAt };
    states[question.cardId] = { visited: question.learningState?.visited ?? false, completed: question.learningState?.completed ?? false,
      recorded: question.learningState?.recorded ?? question.recordingIds.length > 0, selectedChoiceIndex: question.selectedChoiceIndex, note: question.note, tagIds, highlights, updatedAt: question.updatedAt };
    answers[question.cardId] = question.answerText ?? '';
  });
  return { id: `shared:${studentId}:${dataset.id}:${category.id}:${topic.id}:${syncedAt}`, startedAt: syncedAt,
    progressMode: 'session-only', record: { bankId: dataset.id, bankTitle: dataset.title, categoryTitle: category.name, topicTitle: topic.name, recordType: 'session' },
    items: cards.map((card, index) => ({ id: card.id, dataset, category, topic: sharedTopic, card,
      materials: questions[index].materials?.map((material, materialIndex) => ({ id: `${card.id}:material:${materialIndex}`, taskTitle: material.imageAlt, kind: 'image', ...material })) })),
    readOnlySnapshot: { states, answers, annotations },
  };
}
