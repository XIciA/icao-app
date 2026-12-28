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
    .filter(({ text, translation, source }) => {
      if (!text.trim() || !translation.trim()) return false;
      if (source.kind === 'question-bank') {
        return Boolean(source.topicId && source.cardId && sourcePriority[source.bankId + ':' + source.field] !== undefined);
      }
      // Only reviewed, individually addressable original lines from the discovery import.
      // No title/label matching and no fallback to the old supplemental example.
      if (source.kind !== 'reviewed-vocabulary' || word.example !== text || word.exampleTranslation !== translation
        || !/^disc-[a-f0-9]{16}$/.test(word.id)
        || word.source.sourceNo !== word.id || source.field !== 'audioText'
        || !/^line-[1-9][0-9]*$/.test(source.cardId ?? '')) return false;
      return (source.bankId === 'discovery-read' && /^airbus-[a-z0-9-]+$/.test(source.topicId ?? ''))
        || (source.bankId === 'discovery-listen' && /^atc-[a-z0-9-]+$/.test(source.topicId ?? ''));
    })
    .sort((a, b) => (sourcePriority[a.source.bankId + ':' + a.source.field] ?? 5)
      - (sourcePriority[b.source.bankId + ':' + b.source.field] ?? 5));

}

export function primaryOriginalExampleFor(word: VocabularyWord) {
  return originalExamplesFor(word)[0];
}
