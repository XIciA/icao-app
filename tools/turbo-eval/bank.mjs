import { spokenSentence } from '../../services/api/src/ai/turbo-rules.ts';
// Fixed, hash-checked reference audio from the 900-sentence bank only. Never scan learner files.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { basename } from 'node:path';

const root = new URL('../../content/question-banks/banks/sentences900/topics/', import.meta.url);
const audioRoot = new URL('../../output/asr900-baseline-20260920/audio/', import.meta.url);
const cards = readdirSync(root).filter(file => file.endsWith('.json'))
  .flatMap(file => JSON.parse(readFileSync(new URL(file, root), 'utf8')).cards);

// Each pair changes one part of the reference, holding the recording constant.
const pairs = [
  [1, 'FL310', 'FL350'], [2, 'FL290', 'FL230'], [5, '1012', '1013'],
  [18, '36R', '36L'], [19, ' P ', ' B '], [52, '118.9', '118.5'],
  [53, 'OBLIK', 'OBLIT'], [54, 'WXA', 'WXB'], [62, 'HUR', 'HUL'],
  [67, '128.35', '128.53'], [71, '06', '16'], [72, 'JFK', 'JFT'],
  [80, '2515', '2513'], [94, '29.91', '29.19'], [96, '997', '937'],
  [133, 'C3', 'C5'], [156, 'C2', 'D2'], [330, 'JEMMY', 'JENNY'],
  [340, 'KODAP', 'KODAB'], [342, '01', '02'], [419, 'DAPRO', 'DAPLO'],
  [722, '050', '150'], [839, 'FUPAD', 'FUPAT'],
];

// Held out until the balanced prompt was frozen. Do not mix these cases into earlier rounds.
const holdout = [
  [76, '03', '08'], [84, 'WHA', 'WXA'], [91, 'FL150', 'FL190'], [97, '1030', '1050'],
  [99, '118.3', '118.9'], [130, '05R', '05L'], [146, '24R', '24L'], [160, 'E3', 'E5'],
  [186, '118.35', '118.53'], [219, 'BK-1B', 'BK-1D'], [222, '118.050', '118.150'], [258, 'CK', 'CM'],
];
const annotated = [
  [158, 'C2', 'C5'], [159, 'D1', 'D9'], [283, 'transmitter', 'receiver'], [284, 'receiver', 'transmitter'],
  [434, 'FL390', 'FL350'], [435, '3494', '3495'], [436, '2000', '3000'],
];
export const bankTests = [...pairs, ...holdout, ...annotated].flatMap(([number, correct, changed]) => {
  const n = String(number).padStart(3, '0');
  const card = cards.find(c => c.id === 'sentence900-main-' + n);
  if (!card || card.audioText.split(correct).length !== 2) throw new Error('invalid_pair_' + n);
  const base = { annotated: annotated.some(row => row[0] === number), holdout: holdout.some(row => row[0] === number), module: 'sentences900', bankAudio: basename(card.audio) };
  return [
    { ...base, id: 'bank-' + n, input: { question: card.audioText }, expected: { clean: true } },
    { ...base, id: 'swap-' + n, input: { question: card.audioText.replace(correct, changed) },
      expected: { required: ['replace'], source: changed.trim() } },
  ];
});
export function bankClip(name) {
  const match = /^sentence900-main-\d{3}-([0-9a-f]{12})\.mp3$/.exec(name);
  if (!match || !bankTests.some(test => test.bankAudio === name)) throw new Error('unknown_clip');
  const data = readFileSync(new URL(name, audioRoot));
  if (!createHash('sha256').update(data).digest('hex').startsWith(match[1])) throw new Error('clip_checksum');
  return data;
}

// The blind control receives no reference, expected value, hints about this item or filename.
export const blindTests = bankTests.filter(test => !test.holdout && !test.annotated && test.id.startsWith('bank-')).map(test => ({
  id: test.id.replace('bank-', 'blind-'), module: test.module, bankAudio: test.bankAudio, blind: true, input: {},
}));

// In these eight checked sentences parentheses repeat an expansion or show how to read it.
// This changes only the fixed task material, never a learner answer or a scoring decision.
export const spokenTargets = bankTests.filter(test => test.input.question.includes('(')).map(test => ({
  ...test, contrast: 'balanced', id: 'spoken-' + test.id,
  input: { question: spokenSentence(test.input.question) },
}));
