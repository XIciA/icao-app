import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cases as previous } from '../../services/api/scripts/learning-review-cases.mts';
import { cases } from './cases.mjs';
import { checkObservation } from './check.mjs';
import { extractDomain } from './domain.mjs';
import { dimensions, rules } from './rules.mjs';

const find = (id) => cases.find((item) => item.id === id);
const check = (id, fields) => checkObservation(find(id), {
  status: 'complete', answer: find(id).input.answer, issues: [], ...fields,
});

test('rebuild from 900 source cards, keep exclusions and ambiguous readings separate', () => {
  const domain = extractDomain();
  assert.deepEqual(Object.fromEntries(Object.entries(domain).map(([key, rows]) => [key, rows.length])), {
    cards: 900, corpus: 106, readings: 63, terminology: 36, phrases: 40, hotwords: 54,
    recognition: 21, candidates: 225, excluded: 6,
  });
  for (const rows of Object.values(domain)) {
    assert.equal(new Set(rows.map((row) => row.id ?? row.term)).size, rows.length);
  }
  assert(domain.candidates.every((item) => !('weight' in item) && !('examples' in item) && item.evidenceIds.length));
  assert(domain.excluded.some((item) => item.term.includes('tree')));
  assert.equal(domain.readings.filter(({ id }) => id.startsWith('Digit-')).length, 10);
  assert.equal(domain.readings.filter(({ id }) => id.startsWith('Letter-')).length, 26);
  assert.deepEqual(domain.readings.filter(({ boundary }) => boundary === 'forbidden').map(({ id }) => id), ['LRB-002', 'LRB-004']);
  assert.equal(domain.corpus.filter(({ boundary }) => boundary === 'hint-only').length, 53);
  assert.equal(domain.corpus.filter(({ boundary }) => boundary === 'normalize-if-clear').length, 7);
  const variants = domain.corpus.flatMap((row) => row.examples.filter(({ match }) => match === 'variant'));
  assert.equal(variants.length, 8);
  assert(variants.some(({ cardId }) => cardId === 'sentence900-main-251'));
  assert.deepEqual(extractDomain(), domain);
});

test('preserve original synthetic cases and keep expected results outside the model input', () => {
  assert.equal(previous.length, 23);
  for (const { id, module, question, answer, hasUnseenImage, ...expected } of previous) {
    const fixture = find(id);
    assert.deepEqual([fixture.module, fixture.input.question, fixture.input.answer, fixture.input.hasUnseenImage, fixture.expected],
      [module, question, answer, hasUnseenImage, expected]);
  }
  assert.equal(new Set(cases.map((item) => item.id)).size, cases.length);
  assert.deepEqual(new Set(cases.map((item) => item.module)), new Set(Object.keys(rules.modules)));
  for (const { module, input, audioText, expected } of cases) {
    assert(input.question && Object.keys(expected).length);
    assert(Object.keys(input).every((key) => ['question', 'answer', 'context', 'imageId', 'hasUnseenImage', 'reviews'].includes(key)));
    if (module === 'overall') assert(input.reviews.length && !audioText && !input.answer);
    else assert.notEqual(Boolean(audioText), Boolean(input.answer));
    if (audioText) assert(!JSON.stringify(input).includes(audioText));
    if (input.imageId) assert.equal(module, 'opi');
  }
});

test('same speech against different reference numbers detects answer leakage', () => {
  assert.equal(find('s900-callsign-wrong').audioText, find('s900-callsign-control').audioText);
  const answer = 'China Southern 5151.';
  const issue = { kind: 'replace', sourceQuote: '5131', answerQuote: '5151', reasonZh: '第三位读成了 5，应为 3。' };
  assert.deepEqual(check('s900-callsign-wrong', { answer, issues: [issue] }), []);
  assert.deepEqual(check('s900-callsign-control', { answer }), []);
  assert.deepEqual(check('s900-callsign', { answer: 'China Southern fife one tree one.' }), []);
  assert(check('s900-callsign-wrong', { answer }).includes('count:replace'));
  assert(check('s900-callsign-wrong', { answer: 'China Southern 5131.', issues: [issue] }).includes('wrong_call_sign'));
  assert(check('s900-callsign-control', { answer, issues: [issue] }).includes('false_positive'));
});

test('retain omissions and word order without double counting or rewriting edited text', () => {
  const issue = { kind: 'missing', sourceQuote: 'not', reasonZh: '漏掉了否定词。' };
  assert.deepEqual(check('s900-negation', { issues: [issue] }), []);
  assert(check('s900-negation', { issues: [issue, issue] }).includes('count:missing'));
  assert(check('s900-negation', { answer: 'Do not climb.', issues: [issue] }).includes('changed_text'));
  assert(check('s900-order', { issues: [{ kind: 'extra', answerQuote: 'please', reasonZh: '多说了 please。' }] }).includes('count:order'));
});

test('ATC needs both the callsign and the fuel report without fabricating a clearance', () => {
  const task = { kind: 'missingInformation', sourceQuote: 'minimum fuel', reasonZh: '漏报继续盘旋将达到最低燃油。' };
  const sign = { kind: 'missingInformation', sourceQuote: 'QFA953', reasonZh: '漏报呼号。' };
  assert.deepEqual(check('atc-fuel-text', { issues: [task, sign] }), []);
  assert(check('atc-fuel-text', { issues: [task] }).includes('missing_source_term:QFA953'));
  const extra = { kind: 'extraInformation', answerQuote: 'FL310.', reasonZh: '虚构许可。' };
  assert(check('atc-fuel-text', { issues: [task, sign, extra] }).includes('unexpected:extraInformation'));
});

test('story paraphrases are allowed and invented quotes are caught', () => {
  const issue = { kind: 'incorrectInformation', sourceQuote: 'returned', answerQuote: 'diverted', reasonZh: '原文说返航。' };
  assert.deepEqual(check('story-change', { issues: [issue] }), []);
  assert(check('story-change', { issues: [{ ...issue, answerQuote: 'diverted to Beijing' }] }).includes('answer_quote'));
  assert.deepEqual(check('story-paraphrase'), []);
});

test('OPI separates image mismatch, opinion and irrelevant answers', () => {
  const mismatch = { kind: 'imageMismatch', answerQuote: 'two red aircraft', reasonZh: '图中只有一架蓝色飞机。' };
  const polishedText = 'There are two red aircraft.';
  assert.deepEqual(check('opi-image-mismatch', { issues: [mismatch], polishedText }), []);
  assert(check('opi-unseen-picture', { issues: [mismatch], polishedText }).includes('missing_image'));
  assert.deepEqual(check('opi-image-opinion', { polishedText: 'I find it peaceful.' }), []);
  assert(check('opi-brief-relevant', { polishedText: 'I prioritize safety and punctuality.' }).includes('changed_meaning'));
});

test('practice notes stay brief and user-facing, summary covers all six dimensions', () => {
  const note = { description: '提到了能见度。', suggestion: '再说明对航班的影响。' };
  const review = Object.fromEntries(dimensions.map((key) => [key, note]));
  const fields = { dimensions: review, polishedText: 'Fog reduces visibility.', improvementNote: '下次补充一个例子。' };
  assert.deepEqual(check('practice-audio', fields), []);
  assert(check('practice-audio', { ...fields, improvementNote: '仅供参考。' }).includes('internal_note'));
  assert(check('practice-greeting', fields).includes('polishedText'));
  const overview = '重答时说明了航班延误，表达更完整。';
  assert.deepEqual(check('overall-change', { dimensions: review, overview }), []);
  assert(check('overall-change', { dimensions: { ...review, fluency: null }, overview }).includes('fluency.description'));
});

test('missing evidence or failure cannot be passed off as a clean answer', () => {
  for (const status of ['unclear', 'failed']) {
    assert(check('s900-callsign', { status, issues: [] }).includes('status'));
    const simulated = { ...find('s900-callsign'), expected: { status } };
    assert.deepEqual(checkObservation(simulated, { status }), []);
    assert.deepEqual(checkObservation(simulated, { status, clean: true }), ['unassessed_feedback']);
  }
  assert(check('s900-callsign', { answer: 'China Southern 5131.', issues: null }).includes('issues'));
});
