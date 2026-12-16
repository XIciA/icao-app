import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const assets = 'services/api/src/ai/assets/';
const hotwords = 'docs/resources/ai/assets/tencent-asr/';
const topics = 'content/question-banks/banks/sentences900/topics/';
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const json = (path) => JSON.parse(read(path));

// The source documents have named blocks. Keep source IDs and constraints, including
// exclusions. None of these hints is an instruction to rewrite an answer.
function blocks(path) {
  const body = read(assets + path);
  return Array.from(body.matchAll(/^- (ID|Letter|Digit): (.+)((?:\n  .*)*)/gm), ([, key, value, lines]) => {
    const id = key === 'ID' ? value : key + '-' + value;
    const fields = {};
    for (const field of lines.trim().split(/\n  /)) {
      const colon = field.indexOf(':');
      assert(colon > 0 && !(field.slice(0, colon) in fields), id + ': malformed or repeated field');
      fields[field.slice(0, colon)] = field.slice(colon + 1).trim();
    }
    const boundary = fields['v1 Action'] ?? fields.Status ?? fields.Level ?? fields['状态'];
    assert(['ready', 'hint-only', 'forbidden', 'normalize-if-clear', 'safe', 'clear-context'].includes(boundary)
      || (key !== 'ID' && !boundary), id + ': review source status');
    return { id, boundary: boundary ?? 'hint-only', fields };
  });
}

function sentences() {
  const list = readdirSync(new URL(topics, root)).filter((name) => name.endsWith('.json'))
    .flatMap((file) => {
      const topic = json(topics + file);
      return topic.cards.map(({ id, audioText }) => ({ id, topicId: topic.id, question: audioText.trim() }));
    })
    .sort((left, right) => left.id.localeCompare(right.id));
  assert.equal(list.length, 900);
  list.forEach(({ id, question }, i) => {
    assert.equal(id, 'sentence900-main-' + String(i + 1).padStart(3, '0'));
    assert(question.length, id + ': missing question');
  });
  assert.deepEqual(list.map(({ question }) => question).sort(),
    read(hotwords + 'aviation-training-900.txt').trimEnd().split(/\r?\n/).sort(),
    'Legacy training sentences no longer match the original questions');
  return list;
}

function corpusRows(cards) {
  return read(assets + 'domain/sentence900-ai-corpus.md').split('\n')
    .filter((line) => line.startsWith('| S900-')).map((line) => {
      const row = line.split('|').slice(1, -1).map((field) => field.trim().replace(/^`|`$/g, ''));
      assert.equal(row.length, 7, line);
      // NR rows use Type / Target / ... / Action / Status. Other tables use
      // Candidate / Type / ... / Status / Use For.
      const [id, first, second, count, ids, boundary, last] = row;
      const numeric = id.startsWith('S900-NR-');
      assert(numeric ? boundary === 'normalize-if-clear' && last === 'ready' : ['ready', 'hint-only'].includes(boundary), id);
      const term = numeric ? second : first;
      const examples = ids.split(',').map(Number).map((number) => {
        const card = cards[number - 1];
        assert(card, id + ': invalid sentence number ' + number);
        const literal = card.question.toLowerCase().includes(term.toLowerCase());
        return { cardId: card.id, match: numeric ? 'context' : literal ? 'literal' : 'variant' };
      });
      assert(Number.isInteger(Number(count)) && Number(count) >= examples.length, id);
      return { id, term, type: numeric ? first : second, count: Number(count), boundary, examples };
    });
}

export function extractDomain() {
  const cards = sentences();
  const { items, excluded } = json(hotwords + 'hotwords.json');
  return {
    cards,
    corpus: corpusRows(cards),
    readings: blocks('domain/aviation-number-readings.md'),
    terminology: blocks('domain/aviation-terminology.md'),
    phrases: blocks('domain/aviation-phrasebook.md'),
    hotwords: blocks('domain/aviation-hotwords.md'),
    recognition: blocks('capabilities/transcribe-hints-v1.md'),
    // Do not carry over provider weights, settings or excerpts of unrelated questions.
    candidates: items.map(({ term, category, banks, evidenceIds }) => ({ term, category, banks, evidenceIds })),
    excluded: excluded.map(({ term, reason }) => ({ term, reason })),
  };
}
