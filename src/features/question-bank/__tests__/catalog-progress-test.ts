import { loadCatalogProgress } from '../lib/catalog-progress';
import { readTopicStatesBatch } from '../platform/learning-store';
import type { QuestionBankTopic } from '../types';
jest.mock('../platform/learning-store', () => ({ readTopicStatesBatch: jest.fn() }));

it('counts protected learned cards by scope IDs without needing their protected text', async () => {
  jest.mocked(readTopicStatesBatch).mockResolvedValue({ topic: { a: { completed: true }, b: { completed: true }, c: { completed: false } } } as never);
  const topic: QuestionBankTopic = { id: 'topic', name: 'topic', cards: [], declaredCardCount: 2, scopeCardIds: { all: ['a', 'b', 'c'], selected: ['b', 'c'], crash: ['c'] } };
  expect(await loadCatalogProgress([topic], 'selected')).toEqual({ topic: { learned: 1, total: 2 } });
  expect(await loadCatalogProgress([{ ...topic, declaredCardCount: 3 }], 'all')).toEqual({ topic: { learned: 2, total: 3 } });
});

it('uses only visible active IDs for the last-visited marker and counts duplicate completions once', async () => {
  const first = '2026-10-16T12:00:00.000Z', second = '2026-10-16T12:01:00.000Z';
  jest.mocked(readTopicStatesBatch).mockResolvedValue({ topic: {
    a:{visited:true,completed:true,lastVisitedAt:first,updatedAt:second},
    b:{visited:true,completed:true,lastVisitedAt:second},
    c:{visited:true,completed:true,lastVisitedAt:second},
  } } as never);
  const topic: QuestionBankTopic = {id:'topic',name:'topic',declaredCardCount:1,
    cards:[{id:'b',audioText:'',taskTitle:'',retired:true}],scopeCardIds:{all:['a','a','b','c'],selected:['a','a','b'],crash:[]}};
  expect(await loadCatalogProgress([topic], 'selected', true)).toEqual({
    topic: { learned: 1, total: 1, lastVisit: Date.parse(first), completedIds: ['a'] },
  });
});
