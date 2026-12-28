import { contextAt, definitionFor, matchContext, termOffsetIn } from '../static-word-lookup/context';
import phrases from '../static-word-lookup/data/aviation-phrases.json';

it('chooses the longest complete phrase on each component, respecting punctuation and repeated words', () => {
  const sentence = 'Line up. Line  up and wait.';
  expect(matchContext({ word: 'Line', offset: 0, sentence }).phrase?.word).toBe('line up');
  for (const [word, offset] of [['Line', 9], ['up', 15], ['and', 18], ['wait', 22]] as const) {
    expect(matchContext({ word, offset, sentence }).phrase?.word).toBe('line up and wait');
  }
  expect(matchContext({ word: 'go', sentence: 'go, around' }).phrase).toBeUndefined();
  expect(matchContext({ word: 'go', sentence: 'go\naround' }).phrase).toBeUndefined();
  expect(matchContext({ word: 'go', sentence: 'go arounds' }).phrase).toBeUndefined();
  expect(termOffsetIn('We hold short of runway', 'hold short of')).toBe(3);
  expect(termOffsetIn('Holding short', 'hold')).toBeUndefined();
});

it('preserves the tapped index after selecting a sentence and keeps radio frequencies intact', () => {
  const text = 'Contact 123.4. Hold short of 2. Stand by.';
  const at = text.indexOf('short');
  const context = contextAt(text, at, '等待');
  expect(context.sentence.trim()).toBe('Hold short of 2.');
  expect(context.translation).toBe('等待');
  expect(matchContext({ word: 'short', ...context }).phrase?.word).toBe('hold short of');
  expect(contextAt(text, 0).sentence).toBe('Contact 123.4.');
});

it('resolves every reviewed phrase offline even before vocabulary release installation', () => {
  expect(new Set(phrases.map(row => row.word)).size).toBe(phrases.length);
  for (const row of phrases) {
    expect(definitionFor(row.word).entry?.aviationMeaning).toBeTruthy();
    expect(matchContext({ word: row.word.split(' ')[0]!, sentence: row.word }).phrase?.word).toBe(row.word);
  }
});
