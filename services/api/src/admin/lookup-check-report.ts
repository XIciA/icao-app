import { normalizeLookupWord, type WordLookupEntry, type WordLookupRelease } from '@icao/contracts';
import { setImmediate } from 'node:timers/promises';

export type LookupSource = {
  id: string; title: string; status: 'ok' | 'empty' | 'error' | 'partial';
  texts: number; tokens: number; version?: string; note?: string;
};
type Occurrence = {
  source: string; id: string; version: string; location: string; raw: string; context: string;
};
type Finding = {
  word: string; status: 'missing' | 'incomplete' | 'review'; reason: string;
  count: number; occurrences: Occurrence[];
};
type Classification = Pick<Finding, 'word' | 'status' | 'reason'>;
const priority = { incomplete: 0, missing: 1, review: 2 };
// Same token boundaries as discovery-next/ui/helpers. Bank cards retain
// whitespace tokenization, including their non-lookup codes and punctuation.
const readingTokens = /[A-Za-z][A-Za-z0-9]*(?:['\u2019-][A-Za-z0-9]+)*|\d+[A-Za-z][A-Za-z0-9]*/g;
const maxFindings = 10_000;
const maxExtraExamples = 2000;
const maxSourceExamples = 4000;

export function partial(source: LookupSource, note: string) {
  source.status = 'partial';
  if (!source.note?.includes(note)) source.note = [source.note, note].filter(Boolean).join(' ');
}

export class LookupCheckReport {
  private readonly sources: LookupSource[] = [];
  private readonly dictionary: Map<string, WordLookupEntry>;
  private readonly findings = new Map<string, Finding>();
  private readonly cache = new Map<string, Classification | null>();
  private budget = 0;
  private extraExamples = 0;
  private sourceExamples = 0;
  private omitted = 0;

  constructor(private readonly release: WordLookupRelease) {
    this.dictionary = new Map(release.entries.map(entry => [entry.word, entry]));
  }

  async scan(id: string, title: string, collect: (source: LookupSource) => Promise<void>) {
    const source: LookupSource = { id, title, status: 'ok', texts: 0, tokens: 0 };
    this.sources.push(source);
    try {
      await collect(source);
      if (!source.tokens && source.status === 'ok') {
        source.status = 'empty';
        source.note ??= '没有可检查的英文正文。';
      }
    } catch {
      source.status = source.tokens ? 'partial' : 'error';
      source.note = '来源未能完整读取，请核对已发布版本后重试。';
    }
    await setImmediate();
  }

  private classify(raw: string): Classification | null {
    const existing = this.cache.get(raw);
    if (existing !== undefined) return existing;
    const word = raw.length <= 128 ? normalizeLookupWord(raw) : undefined;
    let result: Classification | null = null;
    if (!word) {
      result = { word: raw.slice(0, 128).replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '').toLowerCase(), status: 'review', reason: '不符合当前查词格式，需核对呼号、机型、数字或分词。' };
    } else {
      const entry = this.dictionary.get(word);
      if (!entry) {
        const alternate = word.includes('’') ? word.replaceAll('’', "'") : word.replaceAll("'", '’');
        if (this.dictionary.has(alternate)) {
          result = { word, status: 'review', reason: '词典有不同撇号的拼写，请核查点击查词。' };
        } else if (/[A-Z]{2}/.test(raw) && !/[a-z]/.test(raw)) {
          result = { word, status: 'review', reason: '未命中全大写词，需核实缩写或专名。' };
        } else {
          result = { word, status: 'missing', reason: '当前查词词典未命中。' };
        }
      } else if (![entry.ipa, entry.aviationMeaning, entry.generalMeaning].every(value => value?.trim())) {
        result = { word, status: 'incomplete', reason: '缺少音标、航空义或常用义。' };
      }
    }
    if (this.cache.size < 30_000 && raw.length <= 128) this.cache.set(raw, result);
    return result;
  }

  async text(source: LookupSource, id: string, location: string, value?: string, bank = false) {
    if (!value || !/[A-Za-z]/.test(value)) return;
    source.texts++;
    for (const match of value.matchAll(bank ? /\S+/gu : readingTokens)) {
      const raw = match[0];
      if (!/[A-Za-z]/.test(raw)) continue;
      if (++this.budget === 1500) {
        this.budget = 0;
        await setImmediate();
      }
      source.tokens++;
      const issue = this.classify(bank ? raw : raw.replaceAll('’', "'"));
      if (!issue) continue;
      let finding = this.findings.get(issue.word);
      if (!finding) {
        if (this.findings.size >= maxFindings) {
          this.omitted++;
          partial(source, '已达到明细数量上限，部分结果未列出。');
          continue;
        }
        finding = { ...issue, count: 0, occurrences: [] };
        this.findings.set(issue.word, finding);
      }
      if (priority[issue.status] < priority[finding.status]) Object.assign(finding, issue);
      finding.count++;
      const examples = finding.occurrences;
      // Keep exact counts and favor coverage across sources. Never ship a whole
      // lesson, private notes, the user's history or large unbounded responses.
      const firstFromSource = !examples.some(spot => spot.source === source.id);
      if (examples.length && firstFromSource) {
        if (this.sourceExamples >= maxSourceExamples) continue;
        this.sourceExamples++;
      } else if (examples.length) {
        if (examples.length >= 6 || this.extraExamples >= maxExtraExamples) continue;
        this.extraExamples++;
      }
      const at = match.index;
      examples.push({
        source: source.id, version: source.version!, id: id.slice(0, 192), location: location.slice(0, 128),
        raw: raw.slice(0, 128),
        context: value.slice(Math.max(0, at - 52), at + Math.min(80, raw.length) + 52).replace(/\s+/gu, ' ').trim(),
      });
    }
  }

  finish() {
    const items = [...this.findings.values()].sort((a, b) =>
      priority[a.status] - priority[b.status] || b.count - a.count || a.word.localeCompare(b.word, 'en'));
    return {
      checkedAt: new Date().toISOString(), dictionaryVersion: this.release.checksum, draftsIncluded: false,
      sources: this.sources, items, omittedOccurrences: this.omitted,
      examplesTruncated: items.some(row => row.occurrences.length < row.count),
    };
  }
}
