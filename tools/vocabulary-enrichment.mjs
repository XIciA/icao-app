import { compileRule, matchOccurrences, normalizeText } from './question-bank-vocabulary.mjs';

const priorities = { 'radiotelephony:audioText': 0, 'sentences900:audioText': 1, 'listening:audioText': 2, 'opi:audioText': 3, 'radiotelephony:referenceText': 4 };
const labels = { radiotelephony: '陆空通话', sentences900: '九百句', listening: '听力', opi: 'OPI' };
const aviationContext = /\b(?:aircraft|airplane|aeroplane|airline|airport|aviation|pilot|crew|cockpit|cabin|flight|flying|runway|taxiway|approach|landing|takeoff|take-off|controller|atc|airspace|altitude|helicopter|passenger|turbulence)\b/iu;
const clean = text => text.trim().replace(/\s+/gu, ' ');
const has = (text, rule) => matchOccurrences(text, rule, true).hits.length > 0;
/** A conservative first-token index only removes impossible candidates; the original rule decides every match. */
export function indexVocabularyDocuments(docs) {
  const byToken = new Map();
  docs.forEach((doc, index) => {
    for (const token of new Set(doc.text.toLowerCase().match(/[a-z0-9]+/gu) ?? [])) {
      const existing = byToken.get(token);
      if (existing) existing.push(index); else byToken.set(token, [index]);
    }
  });
  return { docs, byToken };
}
export function vocabularyDocumentCandidates(index, frequencyRules) {
  const tokens = frequencyRules.forms.map(form => normalizeText(form).toLowerCase().match(/[a-z0-9]+/u)?.[0]);
  if (tokens.some(token => !token)) return index.docs;
  const candidates = new Set(tokens.flatMap(token => index.byToken.get(token) ?? []));
  return [...candidates].sort((a,b) => a-b).map(position => index.docs[position]);
}

export function exampleSource(doc) {
  return { kind: 'question-bank', label: `${labels[doc.bankId]} · ${doc.taskTitle || doc.cardId}${doc.field === 'referenceText' ? ' · 参考回答' : ''}`, bankId: doc.bankId, topicId: doc.topicId, cardId: doc.cardId, field: doc.field };
}

/** Keep complete bilingual fields: never pair a clipped English sentence with an unrelated translation. */
export function usableExampleDocuments(docs) {
  return docs.filter(doc => priorities[`${doc.bankId}:${doc.field}`] !== undefined && doc.text?.trim() && doc.translation?.trim()
    && doc.text.length <= 1600 && doc.translation.length <= 1800
    && !/[\u4e00-\u9fff<>]/u.test(doc.text) && /[\u4e00-\u9fff]/u.test(doc.translation)
    && (doc.bankId === 'radiotelephony' || doc.bankId === 'sentences900' || aviationContext.test(doc.text)))
    .sort((a,b) => priorities[`${a.bankId}:${a.field}`] - priorities[`${b.bankId}:${b.field}`] || a.text.length - b.text.length || a.cardId.localeCompare(b.cardId));
}

export function enrichVocabulary(entries, docs, derivations, roots, additionalEntries = [], exclusions = { entries: [] }) {
  const examples = usableExampleDocuments(docs).map(doc => ({ ...doc, originalText: doc.text, text: normalizeText(doc.text) }));
  const exampleIndex = indexVocabularyDocuments(examples);
  const allEntries = [...entries, ...additionalEntries];
  const byId = new Map(allEntries.map(entry => [entry.id, entry]));
  const phrases = allEntries.filter(entry => entry.word.split(' / ').some(term => /[ -]/u.test(term))).map(entry => ({ ...entry, normalizedTerms: entry.word.split(' / ').map(normalizeText) }));
  const exampleById = new Map();
  const rootByTerm = new Map();
  for (const entry of roots.entries) for (const term of entry.terms) {
    if (!entries.some(word => word.word === term)) throw new Error(`vocabulary_root_term_missing:${term}`);
    rootByTerm.set(term, [...(rootByTerm.get(term) ?? []), { part: entry.part, meaning: entry.meaning, source: entry.source }]);
  }
  const excludedPairs = new Set(exclusions.entries.flatMap(row => [row.terms.join('::'), [...row.terms].reverse().join('::')]));
  const relations = new Map();
  for (const relation of derivations.relations) {
    if (excludedPairs.has(`${relation.fromTerm}::${relation.toTerm}`)) continue;
    if (!byId.has(relation.fromId) || !byId.has(relation.toId) || !relation.evidence?.length) throw new Error('vocabulary_derivation_missing_evidence');
    relations.set(relation.fromId, [...(relations.get(relation.fromId) ?? []), relation]);
  }
  for (const entry of allEntries) {
    const rule = compileRule(entry.frequencyRules);
    exampleById.set(entry.id, vocabularyDocumentCandidates(exampleIndex, entry.frequencyRules).find(doc => has(doc.text, rule)));
  }
  const result = new Map(), audit = [];
  for (const entry of entries) {
    const rule = compileRule(entry.frequencyRules), doc = exampleById.get(entry.id);
    const selectedExamples = doc ? [{ text: clean(doc.originalText), translation: clean(doc.translation), source: exampleSource(doc) }]
      : [{ text: entry.example, translation: entry.exampleTranslation, source: { kind: 'reviewed-vocabulary', label: '词库既有航空例句' } }];
    // Keep the previously recorded example as an explicitly supplemental sentence.
    // Bank recordings retain their own membership boundary and are not exposed via word audio.
    if (doc && selectedExamples[0].text !== entry.example) selectedExamples.push({ text: entry.example, translation: entry.exampleTranslation, source: { kind: 'reviewed-vocabulary', label: '词库既有航空补充例句' } });
    const collocations = phrases.filter(phrase => phrase.id !== entry.id && (!phrase.id.startsWith('lookup-') || exampleById.has(phrase.id) && exampleById.get(phrase.id)) && phrase.normalizedTerms.some(term => has(term, rule)))
      .sort((a,b) => {
        const ad=exampleById.get(a.id),bd=exampleById.get(b.id);
        return (ad ? priorities[`${ad.bankId}:${ad.field}`] : 5) - (bd ? priorities[`${bd.bankId}:${bd.field}`] : 5) || a.word.localeCompare(b.word);
      }).slice(0, 5).map(phrase => {
        const source = exampleById.get(phrase.id);
        return { wordId: phrase.id, word: phrase.word, meaning: phrase.meaning, source: source ? exampleSource(source) : { kind: 'reviewed-vocabulary', label: '航空词库 · 已有词组' } };
      });
    // WordNet supplies the relation only. Meanings remain our existing aviation-specific meanings.
    const derivatives = (relations.get(entry.id) ?? []).map(relation => byId.get(relation.toId)).filter(word => !word.id.startsWith('lookup-') || exampleById.get(word.id))
      .sort((a,b) => a.word.localeCompare(b.word)).slice(0, 5)
      .map(word => ({ wordId: word.id, word: word.word, meaning: word.meaning, source: { kind: 'dictionary', label: 'Princeton WordNet 3.0 · 派生关系；释义来自航空词库', url: 'https://wordnet.princeton.edu/' } }));
    const parts = rootByTerm.get(entry.word) ?? [];
    const coverage = { example: doc ? 'question-bank' : 'reviewed-vocabulary', collocations: collocations.length ? 'available' : 'unverified', derivatives: derivatives.length ? 'available' : 'unverified', roots: parts.length ? 'available' : 'unverified' };
    result.set(entry.id, { schemaVersion: 1, examples: selectedExamples, collocations, derivatives, roots: parts, coverage });
    audit.push({ id: entry.id, word: entry.word, ...coverage, ...(doc ? { exampleSource: exampleSource(doc) } : {}), missing: ['collocations','derivatives','roots'].filter(key => coverage[key] === 'unverified') });
  }
  return { result, audit, summary: { words: entries.length, questionBankExamples: audit.filter(row => row.example === 'question-bank').length, reviewedExamples: audit.filter(row => row.example === 'reviewed-vocabulary').length, collocations: audit.filter(row => row.collocations === 'available').length, derivatives: audit.filter(row => row.derivatives === 'available').length, roots: audit.filter(row => row.roots === 'available').length } };
}
