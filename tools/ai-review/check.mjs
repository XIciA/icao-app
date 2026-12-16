import { dimensions } from './rules.mjs';

const kinds = {
  sentences900: ['missing', 'extra', 'replace', 'order'],
  atc: ['grammarErrors', 'missingInformation', 'incorrectInformation', 'extraInformation'],
  opi: ['grammarErrors', 'offTopic', 'imageMismatch'],
};
kinds.story = kinds.atc;
const needsSource = new Set(['missing', 'replace', 'order', 'missingInformation', 'incorrectInformation', 'offTopic']);
const needsAnswer = new Set(['extra', 'replace', 'order', 'grammarErrors', 'incorrectInformation', 'extraInformation', 'offTopic', 'imageMismatch']);
const hasText = (value) => typeof value === 'string' && value.trim().length > 0;
const contains = (text, fragment) => hasText(text) && hasText(fragment) && text.includes(fragment);

// Tests only fixture expectations, never compares speech to a reference to score a user.
// Passing structural assertions does not establish correctness of subjective feedback.
export function checkObservation(testCase, observed) {
  const { input, expected, module } = testCase;
  const failures = [];
  if (observed?.status !== (expected.status ?? 'complete')) return ['status'];
  if (observed.status !== 'complete') {
    return observed.issues?.length || observed.clean === true ? ['unassessed_feedback'] : [];
  }
  const note = (value, field) => {
    if (!hasText(value) || !/\p{Script=Han}/u.test(value)) failures.push(field);
    else if (/仅供参考|不代表官方|证据不足|技术架构|模型版本|DeepSeek|Turbo|腾讯|豆包/i.test(value)) failures.push('internal_note');
  };
  if (module === 'practice' || module === 'overall') {
    for (const key of dimensions) {
      note(observed.dimensions?.[key]?.description, key + '.description');
      note(observed.dimensions?.[key]?.suggestion, key + '.suggestion');
    }
    if (module === 'overall') note(observed.overview, 'overview');
    else {
      if (expected.substantive ? !hasText(observed.polishedText) : observed.polishedText !== '') failures.push('polishedText');
      note(observed.improvementNote, 'improvementNote');
    }
    return failures;
  }

  const { issues, answer, polishedText } = observed;
  if (!hasText(answer)) failures.push('answer');
  if (input.answer !== undefined && input.answer !== answer) failures.push('changed_text');
  if (expected.answerVariants) {
    const spoken = String(answer).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const numbers = spoken.replace(/(\d) +(?=\d)/g, '$1');
    if (!expected.answerVariants.some((value) => (' ' + numbers + ' ').includes(' ' + value + ' '))) failures.push('wrong_call_sign');
  }
  if (!Array.isArray(issues)) return [...failures, 'issues'];
  if (module === 'opi') {
    if (!hasText(polishedText)) failures.push('polishedText');
    if (expected.unchanged && polishedText !== input.answer) failures.push('changed_meaning');
  }
  const counts = new Map();
  for (const issue of issues) {
    if (!kinds[module]?.includes(issue?.kind)) {
      failures.push('unexpected_kind');
      continue;
    }
    const { kind, sourceQuote, answerQuote } = issue;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
    if ((needsSource.has(kind) || sourceQuote) && !contains(input.question, sourceQuote)) failures.push('source_quote');
    if ((needsAnswer.has(kind) || answerQuote) && !contains(answer, answerQuote)) failures.push('answer_quote');
    if (kind === 'imageMismatch' && !input.imageId) failures.push('missing_image');
    note(issue.reasonZh, 'reasonZh');
  }
  if (expected.clean && issues.length) failures.push('false_positive');
  if (expected.offTopic && !counts.has('offTopic')) failures.push('offTopic');
  for (const key of expected.required ?? []) if (!counts.has(key)) failures.push('absent:' + key);
  for (const key of expected.forbidden ?? []) if (counts.has(key)) failures.push('unexpected:' + key);
  if (expected.counts) {
    for (const key of kinds[module]) {
      if ((counts.get(key) ?? 0) !== (expected.counts[key] ?? 0)) failures.push('count:' + key);
    }
  }
  for (const term of expected.sourceTerms ?? (expected.source ? [expected.source] : [])) {
    if (!issues.some((issue) => contains(issue?.sourceQuote, term))) failures.push('missing_source_term:' + term);
  }
  if (expected.answer && !issues.some((issue) => contains(issue?.answerQuote, expected.answer))) failures.push('missing_answer_term');
  return failures;
}
