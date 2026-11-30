import type { VocabularyWord } from './types';

const sourcePriority: Record<string, number> = {
  'radiotelephony:audioText': 0,
  'sentences900:audioText': 1,
  'listening:audioText': 2,
  'opi:audioText': 3,
  'radiotelephony:referenceText': 4,
};

/** Legacy example fields remain in stored catalogs for compatibility, not as a display fallback. */
export function originalExamplesFor(word: VocabularyWord) {
  return (word.learningContent?.examples ?? [])
    .filter(example => example.source.kind === 'question-bank'
      && example.source.topicId && example.source.cardId
      && sourcePriority[`${example.source.bankId}:${example.source.field}`] !== undefined
      && example.text.trim() && example.translation.trim())
    .sort((a, b) => sourcePriority[`${a.source.bankId}:${a.source.field}`] - sourcePriority[`${b.source.bankId}:${b.source.field}`]);
}

export function primaryOriginalExampleFor(word: VocabularyWord) {
  return originalExamplesFor(word)[0];
}
