import { originalExamplesFor, primaryOriginalExampleFor } from '../original-examples';
import { filterVocabularyWords } from '../word-filters';
import { createEmptyVocabularyState } from '../persistence';
import type { VocabularyWord } from '../types';

const example = (bankId: string, field: 'audioText' | 'referenceText', text = 'Request climb.') => ({
  text, translation: '申请爬升。', source: { kind: 'question-bank' as const, bankId, field, topicId: 'topic', cardId: 'card', label: '题库来源' },
});
const word: VocabularyWord = {
  id: 'word', word: 'climb', meaning: '爬升', example: 'Supplemental obsolete sentence.', exampleTranslation: '旧补充句。',
  bookId: 'preview', level: 1, source: { name: 'test', rowIndex: 1, sourceNo: 1 },
  learningContent: { schemaVersion: 1, examples: [], collocations: [], derivatives: [], roots: [],
    coverage: { example: 'question-bank', collocations: 'unverified', derivatives: 'unverified', roots: 'unverified' } },
};

it('chooses the approved source priority without mutating cached content or using unsourced fields', () => {
  const examples = [example('radiotelephony', 'referenceText'), example('opi', 'audioText'), example('listening', 'audioText'), example('sentences900', 'audioText'), example('radiotelephony', 'audioText')];
  const data = { ...word, learningContent: { ...word.learningContent!, examples } };
  expect(originalExamplesFor(data).map(row => `${row.source.bankId}:${row.source.field}`)).toEqual([
    'radiotelephony:audioText', 'sentences900:audioText', 'listening:audioText', 'opi:audioText', 'radiotelephony:referenceText',
  ]);
  expect(data.learningContent.examples[0].source.field).toBe('referenceText');
  expect(primaryOriginalExampleFor({ ...word, learningContent: undefined })).toBeUndefined();
});

it('excludes untraceable sources, unrelated fields and hidden supplemental text from search', () => {
  const examples = [example('storytelling', 'audioText'), { ...example('radiotelephony', 'audioText'), source: { ...example('radiotelephony', 'audioText').source, cardId: undefined } }];
  expect(originalExamplesFor({ ...word, learningContent: { ...word.learningContent!, examples } })).toEqual([]);
  const data = { ...word, learningContent: { ...word.learningContent!, examples: [example('sentences900', 'audioText', 'Request FL330.')] } };
  expect(filterVocabularyWords([data], createEmptyVocabularyState(), { statuses: [], favoritesOnly: false, query: 'obsolete' })).toEqual([]);
  expect(filterVocabularyWords([data], createEmptyVocabularyState(), { statuses: [], favoritesOnly: false, query: 'FL330' })).toEqual([data]);
});

it('admits only indexed, reviewed discovery originals, never an unrelated supplemental example', () => {
  const id = 'disc-0123456789abcdef';
  const row = { text: 'Request climb.', translation: '申请爬升。', source: {
    kind: 'reviewed-vocabulary' as const, label: '陆空通话精听', bankId: 'discovery-listen',
    topicId: 'atc-abc', cardId: 'line-1', field: 'audioText' as const,
  } };
  const card = { ...word, id, example: row.text, exampleTranslation: row.translation, source: { ...word.source, sourceNo: id },
    learningContent: { ...word.learningContent!, examples: [row] } };
  expect(originalExamplesFor(card)).toEqual([row]);
  expect(originalExamplesFor({ ...card, id: 'existing' })).toEqual([]);
  expect(originalExamplesFor({ ...card, example: 'No matching audio.' })).toEqual([]);
  expect(originalExamplesFor({ ...card, source: word.source })).toEqual([]);
  for (const patch of [{ cardId: '' }, { topicId: 'airbus-abc' }, { bankId: 'other' }]) {
    const wrong = { ...row, source: { ...row.source, ...patch } };
    expect(originalExamplesFor({ ...card, learningContent: { ...card.learningContent, examples: [wrong] } })).toEqual([]);
  }
  const reading = { ...row, source: { ...row.source, bankId: 'discovery-read', topicId: 'airbus-abc' } };
  expect(originalExamplesFor({ ...card, learningContent: { ...card.learningContent, examples: [reading] } })).toEqual([reading]);
});
