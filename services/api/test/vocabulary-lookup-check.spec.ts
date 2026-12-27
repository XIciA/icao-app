import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { WORD_LOOKUP_SCOPE } from '@icao/contracts';
import { describe, expect, it, vi } from 'vitest';
import { RequireAdminAuthGuard } from '../src/admin/admin-auth.guard';
import { AdminRoleGuard } from '../src/admin/admin-role.guard';
import { LookupCheckReport } from '../src/admin/lookup-check-report';
import { VocabularyAdminController } from '../src/admin/vocabulary-admin.controller';
import { VocabularyLookupCheckService } from '../src/admin/vocabulary-lookup-check.service';

const unknown = 'unknownfixtureterm';
const privateText = 'privatenoteonly';

function fixture(fail = false) {
  let calls = 0;
  const bankIds = Object.keys(WORD_LOOKUP_SCOPE);
  const query = {
    select: vi.fn(() => query), from: () => query, where: () => query, orderBy: () => query,
    limit: async () => {
      const bank = bankIds[calls++ % (bankIds.length + 1)];
      if (fail && bank === 'listening') throw new Error(privateText);
      if (!bank) return [{ version: 19, payload: { version: 19, schemaVersion: 1, articles: [{
        id: 'article-one', editorial: privateText, title: '中文', summary: '中文', blocks: [
          { type: 'list', items: [unknown] }, { type: 'callout', title: 'calloutfixture', text: '中文' },
        ],
      }] } }];
      return [{ version: 7, payload: { categories: [{ topics: [{ id: 'topic', cards: [
        {
          id: 'card', audioText: `${unknown} 36R, 36R. descent`, note: privateText, referenceText: 'referencefixture',
          choices: ['choicefixture', 'descent', 'descent', 'descent'],
          reportedPrompts: { brief: ['reportedfixture'], draft: [privateText] },
        },
        { id: 'deleted', audioText: privateText, retired: true },
        { id: 'pic', kind: 'image', audioText: privateText },
      ] }] }] } }];
    },
  };
  const content = {
    get: async () => ({ version: 6, payload: { hotspots: { briefs: [{
      id: 'brief', title: '热点', centers: ['广州'], topics: [
        { topicId: 'topic', topicTitle: '主题', cardIds: fail ? ['missing'] : ['card'] },
      ],
    }] } } }),
  };
  const vocabulary = {
    get: async () => ({
      version: 5, dataset: { books: ['preview', 'icao4', 'icao5'].map(id => ({ id, words: [{
        id: 'word', word: 'descent', meaning: '下降', example: 'vocabfixture',
        learningContent: { examples: [{ text: 'vocabfixture' }], derivatives: [{ word: 'derivedfixture' }], collocations: [] },
      }] })) },
    }),
  };
  const discovery = {
    published: vi.fn(async () => {
      if (fail) throw new Error(privateText);
      return {
        version: 'live', sections: [
          { kind: 'read', items: [{ id: 'lesson', title: '阅读', lines: [{ en: `${unknown}，A320`, zh: privateText }] }] },
          { kind: 'listen', items: [{ id: 'recording', lines: [{ en: 'atcfixture' }] }] },
          { kind: 'article', items: [{ id: 'article', body: '报文：正文\narticlefixture' }, { id: 'url', href: 'https://external.test/' }] },
        ],
      };
    }),
  };
  const service = new VocabularyLookupCheckService(
    { db: query } as never, content as never, vocabulary as never, discovery as never,
  );
  return { service, query, discovery };
}

describe('manual vocabulary check', () => {
  it('restricts the route to admins and reads only on request, with in-flight deduplication', async () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, VocabularyAdminController)).toEqual([RequireAdminAuthGuard, AdminRoleGuard]);
    expect(Reflect.getMetadata('ops_roles', VocabularyAdminController)).toEqual(['admin']);
    const { service, query, discovery } = fixture();
    expect(query.select).not.toHaveBeenCalled();
    const request = service.check();
    expect(service.check()).toBe(request);
    const data = await request;
    expect(discovery.published).toHaveBeenCalledTimes(1);
    expect(query.select).toHaveBeenCalledTimes(6);
    expect(data.draftsIncluded).toBe(false);
    expect(data.dictionaryVersion).toMatch(/^[0-9a-f]{64}$/);
    expect(data.sources).toHaveLength(13);
    expect(data.omittedOccurrences).toBe(0);
    expect(JSON.stringify(data)).not.toContain(privateText);
    expect(data.sources.find(source => source.id === 'discovery-article')?.status).toBe('partial');
    const byWord = (word: string) => data.items.find(entry => entry.word === word);
    expect(byWord(unknown)).toMatchObject({ count: 7, status: 'missing' });
    expect(byWord(unknown)?.occurrences).toContainEqual(expect.objectContaining({
      id: 'lesson', version: 'live', source: 'discovery-read', raw: unknown, location: 'lines[0].en',
    }));
    expect(byWord('36r')).toMatchObject({ count: 10, status: 'review' });
    expect(byWord('a320')?.status).toBe('review');
    expect(byWord('descent')).toBeUndefined();
    expect(byWord('choicefixture')?.count).toBe(1);
    expect(byWord('referencefixture')?.count).toBe(2);
    expect(byWord('reportedfixture')?.count).toBe(1);
    expect(byWord('vocabfixture')?.count).toBe(3);
    expect(byWord('derivedfixture')?.count).toBe(3);
    expect(byWord('atcfixture')?.count).toBe(1);
    expect(byWord('articlefixture')?.count).toBe(1);
    expect(byWord('calloutfixture')?.count).toBe(1);
    await service.check();
    expect(discovery.published).toHaveBeenCalledTimes(2);
  });

  it('reports missing, unreadable or partial data separately while continuing other sources', async () => {
    const { service } = fixture(true);
    const data = await service.check();
    const bySource = (id: string) => data.sources.find(entry => entry.id === id);
    expect(bySource('listening')?.status).toBe('error');
    expect(bySource('hotspots')?.status).toBe('partial');
    expect(bySource('discovery-listen')?.status).toBe('error');
    expect(bySource('discovery-read')?.status).toBe('error');
    expect(bySource('vocabulary-icao5')?.status).toBe('ok');
    expect(JSON.stringify(data)).not.toContain(privateText);
  });

  it('separates incomplete terms and unsupported spellings, retaining counts and short examples', async () => {
    const scan = new LookupCheckReport({
      checksum: 'test', entries: [{ word: 'test', ipa: '', aviationMeaning: '测试', generalMeaning: '测试' }],
    });
    await scan.scan('empty', '无英文', async source => {
      source.version = '1';
      await scan.text(source, 'first', 'title', '纯中文');
    });
    await scan.scan('read', '精读', async source => {
      source.version = '3';
      await scan.text(source, 'id', 'sentence', `${'test '.repeat(90)}ABC123`);
    });
    const report = scan.finish();
    expect(report.sources[0]?.status).toBe('empty');
    expect(report.items[0]).toMatchObject({ word: 'test', count: 90, status: 'incomplete' });
    expect(report.items[0]?.occurrences).toHaveLength(6);
    expect(report.items[0]?.occurrences[0]?.context.length).toBeLessThan(150);
    expect(report.items[1]).toMatchObject({ word: 'abc123', status: 'review' });
    expect(report.examplesTruncated).toBe(true);
  });
});
