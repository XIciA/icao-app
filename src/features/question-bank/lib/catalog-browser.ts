import { searchMatcher } from '@/features/search/match';
import type { QuestionBankCategory, QuestionBankDataset, QuestionBankId, QuestionBankTopic } from '../types';
import { SENTENCE_SCENARIOS, sentenceScenarioCounts } from './sentence-scenarios';

export const bankAbilities: Record<QuestionBankId, string> = {
  listening: '理解能力',
  sentences900: '发音 · 结构 · 流利度',
  radiotelephony: '结构 · 词汇 · 理解能力',
  storytelling: '发音 · 结构 · 词汇 · 流利度 · 理解能力',
  opi: '发音 · 结构 · 词汇 · 流利度 · 理解能力 · 应对能力',
};

// Stable content IDs, never the position of a category in a filtered release.
const covers: Record<string, string> = {
  'listening-category-01': 'listening-10-english',
  'listening-category-02': 'listening-20-radio',
  'listening-category-03': 'listening-20-english',
  'listening-category-04': 'listening-10-radio',
  'sentence900-3级': 'sentences-3',
  'sentence900-4级': 'sentences-4',
  'sentence900-5级': 'sentences-5',
  'atc-scoring-points': 'atc-special',
  'story-category-1': 'story-pilot',
  'story-category-2': 'story-atc',
  'opi-category-01': 'opi-weather',
  'opi-category-02': 'opi-emergency',
  'opi-category-03': 'opi-abbreviations',
  'opi-category-04': 'opi-human',
  'opi-category-05': 'opi-operations',
  'opi-category-06': 'opi-systems',
  'opi-category-07': 'opi-dialogue',
  'opi-category-08': 'opi-pictures',
};
const airlines: Record<string, [string, string]> = {
  QFA: ['澳洲航空', '澳航 qantas'], SIA: ['新加坡航空', '新航 singapore'],
  AFR: ['法国航空', '法航 air france'], BAW: ['英国航空', '英航 british'],
  UAL: ['美国联合航空', '美联航 united'], KLM: ['荷兰皇家航空', '荷航'],
  JAL: ['日本航空', '日航 japan'], ACA: ['加拿大航空', '加航 air canada'],
  CCA: ['中国国际航空', '国航 air china'], CSN: ['中国南方航空', '南航 china southern'],
  CES: ['中国东方航空', '东航 china eastern'], NWA: ['西北航空', '美西北 northwest'],
};

export function categoryArt(category: Pick<QuestionBankCategory, 'id' | 'name'>) {
  if (covers[category.id]) return covers[category.id];
  if (category.id.startsWith('atc-')) return category.id;
  return airlines[category.name] ? 'atc-' + category.name.toLowerCase() : '';
}
export function categoryName(category: Pick<QuestionBankCategory, 'id' | 'name'>) {
  return category.name.replace(/^(\d+)\s*(?:秒|s)/, '$1 秒').replace(/^(\d)级$/, '$1 级').replace(/^(飞行|管制)ICAO$/, '$1 ICAO');
}
export function airlineName(category: QuestionBankCategory) {
  return airlines[category.name]?.[0];
}
export function bankUnit(bank: QuestionBankDataset) {
  return bank.id === 'storytelling' ? '篇' : bank.cardUnit;
}
export function isTopicLocked(bank: QuestionBankDataset, topic: QuestionBankTopic) {
  return bank.access?.membershipActive !== true && topic.access?.level === 'member' && topic.access.availableCardCount === 0;
}

type CatalogDestination = {
  bankId: QuestionBankId;
  categoryId: string;
  topicId?: string;
  cardId?: string;
  sceneId?: never;
} | {
  bankId: 'sentences900';
  categoryId?: never;
  topicId?: never;
  cardId?: never;
  sceneId: string;
};

export type CatalogHit = CatalogDestination & {
  kind: 'category' | 'topic' | 'card';
  title: string;
  detail: string;
  artId: string;
};

export function catalogDestination({ bankId, categoryId, topicId, cardId, sceneId }: CatalogDestination) {
  if (sceneId !== undefined) return { pathname: '/question-bank/[bankId]' as const, params: { bankId, scene: sceneId } };
  return topicId ? {
    pathname: '/question-bank/[bankId]/study/[categoryId]/[topicId]' as const,
    params: { bankId, categoryId, topicId, ...(cardId ? { cardId } : {}) },
  } : { pathname: '/question-bank/[bankId]' as const, params: { bankId, categoryId } };
}

export function catalogGroups(dataset: QuestionBankDataset, scopeTitle: string) {
  const sections = new Map<string, QuestionBankCategory[]>();
  const coreTopics = ['opi-category-01', 'opi-category-02', 'opi-category-05', 'opi-category-06'];
  for (const category of dataset.categories) {
    const title = {
      listening: categoryName(category).match(/^\d+ 秒/)?.[0]?.concat('题') ?? dataset.title,
      sentences900: '等级分层',
      storytelling: scopeTitle,
      radiotelephony: category.id === 'atc-scoring-points' ? '专项训练' : '航司题库',
      opi: coreTopics.includes(category.id) ? '核心高频话题' : '综合与拓展话题',
    }[dataset.id];
    if (!sections.has(title)) sections.set(title, []);
    sections.get(title)!.push(category);
  }
  return [...sections.entries()];
}

/** Search a release already scoped by the caller. No full-bank downloads or persistent text index. */
export function searchCatalog(datasets: readonly QuestionBankDataset[], query: string): CatalogHit[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const { matches, find } = searchMatcher(needle);
  const requestedSentence = /^(?:第\s*|sentence\s*|语句\s*)?(\d{1,3})\s*句?$/i.exec(needle)?.[1];
  function sentenceNumber(id: string) {
    const hit = /^sentence900-main-(\d+)$/.exec(id);
    return hit ? Number(hit[1]) : undefined;
  }
  const directory: CatalogHit[] = [], questions: CatalogHit[] = [];
  for (const bank of datasets) for (const category of bank.categories) {
    const base = { bankId: bank.id, categoryId: category.id, artId: categoryArt(category) };
    const name = categoryName(category);
    const alias = airlines[category.name];
    const matchedCategory = [bank.title, bankAbilities[bank.id], name, category.name, category.nameEn, ...(alias ?? []),
      ...(bank.id === 'sentences900' ? ['900句', '900 句 · ' + name] : [])].some(matches);
    if (matchedCategory) {
      directory.push({ ...base, kind: 'category', title: alias ? name + ' · ' + alias[0] : name,
        detail: bank.title + ' · ' + category.declaredCardCount + ' ' + bankUnit(bank),
        topicId: category.topics.length === 1 ? category.topics[0].id : undefined });
    }
    for (const topic of category.topics) {
      const target = { ...base, topicId: topic.id };
      if (bank.id !== 'storytelling' && (category.topics.length > 1 || !matchedCategory) && [topic.name, topic.nameEn].some(matches)) {
        directory.push({ ...target, kind: 'topic', title: topic.name, detail: bank.title + ' · ' + name });
      }
      if (isTopicLocked(bank, topic)) continue;
      const limited = topic.access?.level === 'member' && !bank.access?.membershipActive;
      const allowed = limited ? new Set(topic.access?.freeCardIds ?? topic.cards.map(card => card.id)) : undefined;
      const loaded = new Set<string>();
      for (const card of topic.cards) {
        loaded.add(card.id);
        if (card.retired || (allowed && !allowed.has(card.id))) continue;
        const fields = card.kind === 'image' ? [card.taskTitle, card.imageAlt]
          : [card.taskTitle, card.audioText, card.audioTextZh, card.referenceText, card.referenceTextZh, ...Object.values(card.reportedPrompts ?? {}).flat()];
        const number = bank.id === 'sentences900' ? sentenceNumber(card.id) : undefined;
        const match = number && number === Number(requestedSentence) && card.kind !== 'image'
          ? card.audioText || card.taskTitle : fields.find(matches);
        if (!match) continue;
        const at = find(match);
        const detail = match === card.taskTitle ? fields[1] || name : match;
        questions.push({ ...target, kind: 'card', cardId: card.id, title: number ? '第 ' + number + ' 句' : card.taskTitle || topic.name,
          detail: !number && at > 24 && match === detail ? '…' + detail.slice(at - 8) : detail });
      }
      // A member's catalog can include title-only entries for cards not loaded on this device.
      // Skip retired and hydrated records above. Route by real identity and recheck access on open.
      if (bank.access?.membershipActive || allowed) for (const entry of topic.radioEntries ?? []) {
        const number = bank.id === 'sentences900' ? sentenceNumber(entry.id) : undefined;
        if (loaded.has(entry.id) || (allowed && !allowed.has(entry.id))
          || (!matches(entry.title) && number !== Number(requestedSentence))) continue;
        questions.push({ ...target, kind: 'card', cardId: entry.id, title: number ? '第 ' + number + ' 句' : entry.title,
          detail: bank.title + ' · ' + name + (bank.id === 'storytelling' ? '' : ' · ' + topic.name) });
      }
    }
  }
  for (const bank of datasets) {
    if (bank.id !== 'sentences900') continue;
    const counts = sentenceScenarioCounts(bank);
    for (const scene of SENTENCE_SCENARIOS) {
      const count = counts[scene.id];
      if (!count || !['900句', '900 句', '按场景', scene.name].some(matches)) continue;
      directory.push({
        bankId: bank.id, sceneId: scene.id, kind: 'category', title: scene.name,
        detail: '900 句 · 按场景 · ' + count + ' 句', artId: 'sentences-scene-' + scene.id,
      });
    }
  }
  return directory.concat(questions);
}
