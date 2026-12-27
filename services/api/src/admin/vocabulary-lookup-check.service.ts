import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { WORD_LOOKUP_SCOPE, type EditorialReleaseSnapshot, type WordLookupRelease } from '@icao/contracts';
import { hotspotReportedPrompts } from '@icao/contracts/app-content';
import { and, desc, eq } from 'drizzle-orm';
import { AppContentService } from '../app-content/app-content.service';
import { wordLookupRelease } from '../app-content/word-lookup';
import { DatabaseService } from '../database/database.service';
import { editorialReleases, questionBankReleases } from '../database/schema';
import { VocabularyLiveService } from '../vocabulary/vocabulary-live.service';
import { DiscoveryAdminService } from './discovery-admin.service';
import { LookupCheckReport, partial } from './lookup-check-report';

type Card = {
  id: string; retired?: boolean; kind?: string; audioText?: string; referenceText?: string;
  choices?: string[]; reportedPrompts?: Record<string, string[]>;
};
type Bank = { categories: { topics: { id: string; cards: Card[] }[] }[] };
const bankTitles: Record<string, string> = {
  listening: '听力', sentences900: '900 句', radiotelephony: '陆空通话', opi: 'OPI 题库', storytelling: '故事复述',
};
const titles = { article: '发现 · 普通文章', listen: '陆空通话精听', read: '航空英语精读' } as const;
const books = { preview: 'ICAO 考前预习', icao4: 'ICAO 4 必会', icao5: 'ICAO 5 冲刺' } as const;

@Injectable()
export class VocabularyLookupCheckService {
  private pending?: Promise<ReturnType<LookupCheckReport['finish']>>;

  constructor(
    private readonly database: DatabaseService,
    private readonly content: AppContentService,
    private readonly vocabulary: VocabularyLiveService,
    private readonly discovery: DiscoveryAdminService,
  ) {}

  // Run on the ops process only. Repeated clicks share one in-flight read with
  // no periodic task, content-publication hook or persisted user data.
  check() {
    this.pending ??= this.inspect().finally(() => { this.pending = undefined; });
    return this.pending;
  }

  private async inspect() {
    let dictionary: WordLookupRelease;
    try {
      dictionary = wordLookupRelease();
    } catch {
      throw new ServiceUnavailableException('lookup_dictionary_unavailable');
    }
    const report = new LookupCheckReport(dictionary);
    const opi = new Map<string, { topicId: string; card: Card }>();
    let opiVersion: number | undefined;
    // One active bank at a time. Drop each large payload before reading the next.
    for (const [bankId, scope] of Object.entries(WORD_LOOKUP_SCOPE)) {
      await report.scan(bankId, bankTitles[bankId] ?? bankId, async source => {
        const [row] = await this.database.db.select({
          version: questionBankReleases.version, payload: questionBankReleases.payload,
        }).from(questionBankReleases)
          .where(and(eq(questionBankReleases.active, true), eq(questionBankReleases.bankId, bankId)))
          .orderBy(desc(questionBankReleases.version)).limit(1);
        if (!row) throw new Error('bank_unavailable');
        source.version = String(row.version);
        for (const category of (row.payload as Bank).categories) {
          for (const topic of category.topics) {
            for (const card of topic.cards) {
              if (card.retired || card.kind === 'image' || card.id.startsWith('opi-image-')) continue;
              if (bankId === 'opi') opi.set(card.id, { topicId: topic.id, card });
              for (const field of scope) {
                if (field === 'choices') {
                  if (card.choices?.length !== 4) partial(source, '部分题目缺少选项。');
                  for (const [i, choice] of (card.choices ?? []).entries()) {
                    await report.text(source, card.id, `choices[${i}]`, choice, true);
                  }
                } else if (field === 'audioText' || field === 'referenceText') {
                  if (field === 'audioText' && !card.audioText) partial(source, '部分题目缺少英文原文。');
                  await report.text(source, card.id, field, card[field], true);
                }
              }
            }
          }
        }
        if (bankId === 'opi') opiVersion = row.version;
      });
    }

    await report.scan('hotspots', 'OPI 热点', async source => {
      const release = await this.content.get();
      source.version = `${release.version}/opi-${opiVersion ?? '?'}`;
      if (opiVersion === undefined) partial(source, '无法核对关联的 OPI 题目。');
      for (const brief of release.payload.hotspots.briefs) {
        await report.text(source, brief.id, 'title', brief.title);
        for (const topic of brief.topics) {
          await report.text(source, brief.id, topic.topicId, topic.topicTitle);
          for (const id of topic.cardIds) {
            const target = opi.get(id);
            if (!target || target.topicId !== topic.topicId) {
              partial(source, '部分热点引用的题目未在对应话题中找到。');
              continue;
            }
            // The original audio/reference are checked in the bank once.
            // Only the extra reported variants are specific to each brief.
            const prompts = hotspotReportedPrompts(brief, target.card);
            for (const [i, value] of prompts.entries()) {
              await report.text(source, brief.id, `${id}/reportedPrompts[${i}]`, value, true);
            }
          }
        }
      }
      if (!source.note) source.note = '关联题目原文已在 OPI 题库检查，热点补查主题与反馈题干。';
    });
    opi.clear();

    await report.scan('editorial', '原有资源分享', async source => {
      const [row] = await this.database.db.select({ version: editorialReleases.version, payload: editorialReleases.payload })
        .from(editorialReleases).where(eq(editorialReleases.active, true)).orderBy(desc(editorialReleases.version)).limit(1);
      const snapshot = row?.payload as EditorialReleaseSnapshot | undefined;
      if (!snapshot || snapshot.schemaVersion !== 1 || snapshot.version !== row?.version) throw new Error('editorial_unavailable');
      source.version = String(snapshot.version);
      for (const article of snapshot.articles) {
        await report.text(source, article.id, 'title', article.title);
        await report.text(source, article.id, 'summary', article.summary);
        for (const [index, block] of article.blocks.entries()) {
          const location = `blocks[${index}]`;
          if (block.type === 'list') {
            for (const [i, entry] of block.items.entries()) {
              await report.text(source, article.id, `${location}.items[${i}]`, entry);
            }
          } else {
            if (block.type === 'callout') await report.text(source, article.id, `${location}.title`, block.title);
            await report.text(source, article.id, `${location}.text`, block.text);
          }
        }
      }
    });

    const discovery = await this.discovery.published().catch(() => undefined);
    for (const [kind, title] of Object.entries(titles)) {
      await report.scan(`discovery-${kind}`, title, async source => {
        if (!discovery) throw new Error('discovery_unavailable');
        source.version = discovery.version;
        const items = discovery.sections.filter(section => section.kind === kind).flatMap(section => section.items);
        if (!items.length) source.note = '该类型暂未发布独立正文，已有资源分享单独检查。';
        for (const item of items) {
          if (kind === 'article' && !item.body && item.href) partial(source, '外部网页正文未抓取，仅检查已发布的本地文本。');
          for (const field of ['title', 'subtitle', 'intro'] as const) {
            await report.text(source, item.id, field, item[field]);
          }
          for (const [i, paragraph] of (item.body?.split(/\r?\n/) ?? []).entries()) {
            await report.text(source, item.id, `body[${i}]`, paragraph);
          }
          for (const [i, line] of (item.lines ?? []).entries()) {
            for (const field of ['en', 'heading', 'caption'] as const) {
              await report.text(source, item.id, `lines[${i}].${field}`, line[field]);
            }
          }
        }
      });
    }

    const vocabulary = await this.vocabulary.get().catch(() => undefined);
    for (const [bookId, title] of Object.entries(books)) {
      await report.scan(`vocabulary-${bookId}`, title, async source => {
        const book = vocabulary?.dataset.books.find(value => value.id === bookId);
        if (!vocabulary || !book) throw new Error('vocabulary_unavailable');
        source.version = String(vocabulary.version);
        for (const entry of book.words) {
          await report.text(source, entry.id, 'word', entry.word);
          await report.text(source, entry.id, 'meaning', entry.meaning);
          await report.text(source, entry.id, 'example', entry.example);
          for (const [i, value] of (entry.relatedExpressions ?? []).entries()) {
            await report.text(source, entry.id, `relatedExpressions[${i}]`, value);
          }
          const learning = entry.learningContent;
          if (!learning) continue;
          for (const [i, value] of learning.examples.entries()) {
            if (value.text !== entry.example) await report.text(source, entry.id, `examples[${i}]`, value.text);
          }
          for (const field of ['derivatives', 'collocations'] as const) {
            for (const [i, value] of learning[field].entries()) {
              await report.text(source, entry.id, `${field}[${i}]`, value.word);
            }
          }
        }
      });
    }
    return report.finish();
  }
}
