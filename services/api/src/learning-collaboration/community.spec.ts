import { describe, expect, it } from 'vitest';
import { aggregateCommunity } from './community';
const entry = { bankId: 'opi', cardId: 'same', tagIds: ['r'], highlights: [{ blockId: 'question', wordIndex: 0, colorId: 'r', quote: 'Climb', contentFingerprint: 'version1' }] };
const row = (userId: string, label: string) => ({ userId, payload: { tagDefinitions: [{ id: 'r', color: 'red', label }], highlightDefinitions: [{ id: 'r', color: 'red' }], entries: { a: entry, duplicate: entry, elsewhere: { ...entry, cardId: 'other' } } } });
describe('anonymous community counts', () => {
 it('preserves distinct custom meanings of one color and deduplicates each person', () => {
  const data = aggregateCommunity([row('a','需要复习'), row('b','重点'), row('c','重点')], 'opi', 'same');
  expect(data.tags).toEqual([{ color:'red', count:3, labels:[{label:'重点',count:2},{label:'需要复习',count:1}] }]);
  expect(data.highlights).toEqual([{ blockId:'question',wordIndex:0,color:'red',quote:'Climb',contentFingerprint:'version1',count:3 }]);
  expect(JSON.stringify(data)).not.toContain('userId');
 });
 it('does not invent labels for old color-only data or collapse long labels', () => {
  const long = 'This is an older custom label with a long explanation';
  expect(aggregateCommunity([row('a',long),row('b','')],'opi','same').tags).toEqual([{color:'red',count:2,labels:[{label:long,count:1}]}]);
  expect(aggregateCommunity([row('a','label')],'opi','another').tags).toEqual([]);
 });
});
