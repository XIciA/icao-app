import publicData from '../data/question-bank-public.json';
import fullData from '../data/question-bank.json';
import { scopeDataset } from '../lib/study-scope';
import { catalogDestination, searchCatalog } from '../lib/catalog-browser';
import { loadCatalogPractice } from '../lib/catalog-practice.native';
import { questionBankRepository } from '../data/repository.native';
import type { QuestionBankDataset, QuestionBankTopic } from '../types';

jest.mock('../data/repository.native', () => ({ questionBankRepository: { getTopic: jest.fn() } }));

function topic(id:string): QuestionBankTopic {
  return {
    id, name:'通话场景', declaredCardCount:3,
    cards:[
      {id:id+'-a',taskTitle:'起飞许可',audioText:'Cleared for Takeoff',audioTextZh:'可以起飞'},
      {id:id+'-b',taskTitle:'训练 B',audioText:'vacate',referenceTextZh:'脱离跑道'},
      {id:id+'-c',taskTitle:'已撤销内容',audioText:'retired',retired:true},
    ],
    scopeCardIds:{all:[id+'-a',id+'-b'],selected:[id+'-a'],crash:[id+'-a']},
    radioEntries:[{id:id+'-a',title:'起飞许可',durationSeconds:10},{id:id+'-x',title:'未加载题名',durationSeconds:15}],
    access:{level:'member',declaredCardCount:3,availableCardCount:1,freeCardIds:[id+'-a']},
  };
}

function dataset(member:boolean): QuestionBankDataset {
  return {
    id:'radiotelephony', title:'陆空通话', cardUnit:'卡',
    access:{membershipActive:member},
    categories:[{id:'atc-cca',name:'CCA',declaredCardCount:3,topics:[topic('callsign')]}],
  } as QuestionBankDataset;
}

it('returns physical identities for scoped bilingual text and airline aliases',()=>{
  const bank=dataset(false);
  const hit=searchCatalog([bank],'  TAKEoff  ')[0]!;
  expect(hit).toMatchObject({kind:'card',artId:'atc-cca',cardId:'callsign-a'});
  expect(catalogDestination(hit)).toEqual({pathname:'/question-bank/[bankId]/study/[categoryId]/[topicId]',
    params:{bankId:'radiotelephony',categoryId:'atc-cca',topicId:'callsign',cardId:'callsign-a'}});
  expect(searchCatalog([bank],'可以起飞')).toEqual([{...hit,detail:'可以起飞'}]);
  expect(searchCatalog([bank],'国航')[0]).toMatchObject({categoryId:'atc-cca',kind:'category'});
  expect(searchCatalog([bank],'通话场景')[0]).toMatchObject({topicId:'callsign',kind:'topic'});
  expect(searchCatalog([bank],'  ')).toEqual([]);
});

it('excludes retired and locked text, allows authorized title-only records, and never duplicates hydrated cards',()=>{
  expect(searchCatalog([dataset(false)],'脱离')).toEqual([]);
  expect(searchCatalog([dataset(false)],'未加载题名')).toEqual([]);
  const bank=dataset(true);
  expect(searchCatalog([bank],'脱离')[0]?.cardId).toBe('callsign-b');
  expect(searchCatalog([bank],'未加载题名')[0]?.cardId).toBe('callsign-x');
  expect(searchCatalog([bank],'retired')).toEqual([]);
  expect(searchCatalog([bank],'起飞许可')).toHaveLength(1);
});

it('combines stories in source order with the active scope and original topic identities', async()=>{
  const bank=dataset(true);
  bank.id='storytelling';
  const category=bank.categories[0]!;
  category.id='story-category-1';
  category.topics=[topic('required'),topic('base')];
  const load=jest.mocked(questionBankRepository.getTopic);
  load.mockImplementation(async (_bankId,_categoryId,topicId) => topic(topicId));
  const session=await loadCatalogPractice(bank,{kind:'story',id:category.id},'selected');
  expect(session).toMatchObject({resumePractice:true,progressMode:'persistent',record:{source:'question-bank',bankId:'storytelling'}});
  expect(session?.items.map(item=>[item.category.id,item.topic.id,item.card.id])).toEqual([
    ['story-category-1','required','required-a'], ['story-category-1','base','base-a'],
  ]);
  const full=await loadCatalogPractice(bank,{kind:'story',id:category.id},'all');
  expect(full?.items.map(item=>item.card.id)).toEqual(['required-a','required-b','base-a','base-b']);
});

it('does not request a member-only story for a free user',async()=>{
  const bank=dataset(false);
  bank.id='storytelling';
  const category=bank.categories[0]!;
  category.topics[0]!.access!.availableCardCount=0;
  const load=jest.mocked(questionBankRepository.getTopic);
  load.mockClear();
  await expect(loadCatalogPractice(bank,{kind:'story',id:category.id},'all')).resolves.toBeUndefined();
  expect(load).not.toHaveBeenCalled();
});

it.each(['all','selected'] as const)('keeps shipped %s story identities across member, expired and guest access', async scope=>{
  const release = (fullData as QuestionBankDataset[]).find(bank=>bank.id==='storytelling')!;
  const directory = (publicData as QuestionBankDataset[]).find(bank=>bank.id==='storytelling')!;
  const source = scopeDataset(release,scope,'icao5-first');
  const summary = scopeDataset(directory,scope,'icao5-first');
  const load = jest.mocked(questionBankRepository.getTopic);
  // Even a late hydrated topic from the previous session may not widen a public directory.
  load.mockImplementation(async (_bankId,cat,id)=>release.categories.find(c=>c.id===cat)?.topics.find(topic=>topic.id===id));
  for (const category of source.categories) {
    const available = summary.categories.find(c=>c.id===category.id)!;
    const choice = {kind:'story' as const,id:category.id};
    const member = await loadCatalogPractice({...summary,access:{...summary.access!,membershipActive:true}},choice,scope);
    const expectIds = category.topics.flatMap(topic => topic.cards.map(card => [topic.id,card.id]));
    expect(member?.items.map(item=>[item.topic.id,item.card.id])).toEqual(expectIds);
    for (const expiresAt of [null,'2025-01-01T00:00:00.000Z']) {
      const guest = await loadCatalogPractice({...summary,access:{...summary.access!,membershipActive:false,membershipExpiresAt:expiresAt}},choice,scope);
      expect(guest?.items.map(item=>item.card.id) ?? []).toEqual(available.topics.flatMap(topic=>topic.cards.map(card=>card.id)));
    }
  }
});

it('passes only a scoped 900-sentence scene to the learning screen, preserving original levels and question IDs',async()=>{
  const bank=(publicData as QuestionBankDataset[]).find(value=>value.id==='sentences900')!;
  const summary=scopeDataset(bank,'all','icao4-first');
  jest.mocked(questionBankRepository.getTopic).mockImplementation(async (_bankId,category,id) =>
    bank.categories.find(item=>item.id===category)?.topics.find(topic=>topic.id===id));
  const practice=await loadCatalogPractice(summary,{kind:'scene',id:'emergency'},'selected');
  const expected=summary.categories.flatMap(category=>category.topics.flatMap(topic=>topic.cards
    .filter(card=>Number(card.id.split('-').pop()) >= 441 && Number(card.id.split('-').pop()) <= 700)
    .map(card=>[category.id,topic.id,card.id])));
  expect(practice?.items.map(item=>[item.category.id,item.topic.id,item.card.id])).toEqual(expected);
});

it.each(['network_error', 'offline_content_missing', 'offline_authorization_required', 'membership_required'])(
  'reports %s instead of silently dropping the six level-four sentences from the basic scene', async code => {
    const bank = (publicData as QuestionBankDataset[]).find(value => value.id === 'sentences900')!;
    const error = Object.assign(new Error(code), { code });
    const load = jest.mocked(questionBankRepository.getTopic);
    load.mockImplementation(async (_bankId, category, id) => {
      if (category === 'sentence900-4级') throw error;
      return bank.categories.find(item => item.id === category)?.topics.find(topic => topic.id === id);
    });
    const choice = { kind: 'scene', id: 'basic' } as const;
    await expect(loadCatalogPractice(bank, choice, 'all')).rejects.toBe(error);
    load.mockImplementation(async (_bankId, category, id) =>
      bank.categories.find(item => item.id === category)?.topics.find(topic => topic.id === id));
    expect((await loadCatalogPractice(bank, choice, 'all'))?.items).toHaveLength(85);
  },
);

it('accepts a complete offline scene from partial levels and rejects a hole inside the selected scene', async () => {
  const bank = (publicData as QuestionBankDataset[]).find(value => value.id === 'sentences900')!;
  let omitOne = false;
  jest.mocked(questionBankRepository.getTopic).mockImplementation(async (_bankId, category, id) => {
    const topic = bank.categories.find(item => item.id === category)!.topics.find(topic => topic.id === id)!;
    const selected = topic.cards.filter(card => Number(card.id.split('-').pop()) <= 85);
    return { ...topic, offlineContent: 'partial', cards: omitOne && category === 'sentence900-4级' ? selected.slice(1) : selected };
  });
  const choice = { kind: 'scene', id: 'basic' } as const;
  expect((await loadCatalogPractice(bank, choice, 'all'))?.items).toHaveLength(85);
  omitOne = true;
  await expect(loadCatalogPractice(bank, choice, 'all')).rejects.toMatchObject({ code: 'offline_content_incomplete' });
});

it('indexes bank names, assessment abilities and only available 900 sentence scenarios', () => {
  const bank=(publicData as QuestionBankDataset[]).find(value=>value.id==='sentences900')!;
  const scoped=scopeDataset(bank,'all','icao4-first');
  for (const query of ['900句','900 句','流利度']) {
    expect(searchCatalog([scoped], query).filter(hit=>hit.kind==='category' && !hit.sceneId)
      .map(hit=>hit.categoryId)).toEqual(scoped.categories.map(category=>category.id));
  }
  const scene=searchCatalog([scoped],'基本通话术语').find(hit=>hit.sceneId==='basic')!;
  expect(catalogDestination(scene)).toEqual({pathname:'/question-bank/[bankId]',params:{bankId:'sentences900',scene:'basic'}});
  expect(searchCatalog([{...scoped,categories:[]}],'场景')).toEqual([]);
});

it('matches aviation words at their start, keeps mixed-language hits and skips the infix of suitcase', () => {
  const bank = dataset(true);
  bank.id = 'sentences900';
  const source = bank.categories[0]!.topics[0]!;
  source.cards = [
    { id: 'sentence900-main-830', taskTitle: 'Sentence830', audioText: 'A suspicious suitcase was found during the cabin inspection.' },
    { id: 'sentence900-main-602', taskTitle: 'Sentence602', audioText: 'Unable, TCAS RA.' },
    { id: 'sentence900-main-854', taskTitle: 'Sentence854', audioText: 'Unable to comply, TCAS RA.' },
  ];
  const hits = searchCatalog([bank], 'tcas');
  expect(hits.map(hit => [hit.title, hit.detail])).toEqual([
    ['第 602 句', 'Unable, TCAS RA.'], ['第 854 句', 'Unable to comply, TCAS RA.'],
  ]);
  expect(searchCatalog([bank], '第 602 句')).toEqual([hits[0]]);
  expect(searchCatalog([bank], '602')).toEqual([hits[0]]);
  expect(catalogDestination(hits[0]!)).toMatchObject({ params: { cardId: 'sentence900-main-602' } });
  const calls = dataset(true);
  calls.categories[0]!.topics[0]!.name = 'QFA701 [起落架问题，TCAS机动]';
  expect(searchCatalog([calls], 'ＴＣＡＳ')[0]).toMatchObject({ topicId: 'callsign' });
});
