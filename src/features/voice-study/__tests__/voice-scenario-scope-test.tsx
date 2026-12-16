import { practiceScope, practiceSelection, examQuestions } from '../practice/catalog';
const mockLoad=jest.fn(),mockTopic=jest.fn();
jest.mock('@/features/question-bank/data/repository.native',()=>({loadQuestionBank:(...args:unknown[])=>mockLoad(...args),questionBankRepository:{getTopic:(...args:unknown[])=>mockTopic(...args)}}));
jest.mock('@/features/learning-collaboration/client',()=>({captureCollaborationOwner:()=>()=>undefined}));
jest.mock('@/features/content/hotspot/repository.native',()=>({refreshHotspotBriefs:jest.fn()}));
const release={bankId:'opi',version:7,checksum:'a'.repeat(64)};
const dataset={id:'opi',title:'OPI',contentRelease:release,categories:[{id:'weather',name:'气象',topics:[{id:'thunder',name:'雷击',cards:[]},{id:'wind',name:'风切变',cards:[]}]}]};
beforeEach(()=>{jest.clearAllMocks();mockLoad.mockResolvedValue({dataset});mockTopic.mockImplementation(async(_bank:string,_category:string,id:string)=>({id,name:id,cards:[{id:id+'-first',kind:'text',audioText:'Question one'},{id:id+'-image',kind:'image',image:'/material.png'},{id:id+'-retired',retired:true,kind:'text'},{id:id+'-second',kind:'text',audioText:'Question two'}]}));});
it('keeps published order and one release when adding a whole category, without rewriting originals',async()=>{
 const questions=await practiceScope('weather');expect(questions.map(q=>q.source?.cardId)).toEqual(['thunder-first','thunder-second','wind-first','wind-second']);
 expect(mockLoad).toHaveBeenCalledTimes(1);expect(mockTopic).toHaveBeenNthCalledWith(1,'opi','weather','thunder',release);expect(mockTopic).toHaveBeenNthCalledWith(2,'opi','weather','wind',release);expect(questions[0].image).toBe('/material.png');
});
it('a topic entry includes only that topic and excludes retired cards and image cards',async()=>{const questions=await practiceScope('weather','wind');expect(mockTopic).toHaveBeenCalledTimes(1);expect(questions.map(q=>q.text)).toEqual(['Question one','Question two']);});
// Mirrors the real OPI catalog: 223 member topics carry counts, not cards.
function memberCatalog(topicCount:number,cardsPerTopic=8){return {...dataset,access:{membershipActive:true},categories:[{...dataset.categories[0],topics:Array.from({length:topicCount},(_,i)=>({id:`t${i}`,name:`t${i}`,cards:[],declaredCardCount:cardsPerTopic,access:{level:'member'}}))}]};}
function topicCards(id:string,length=8){return {id,name:id,cards:Array.from({length},(_,i)=>({id:`${id}-${i}`,kind:'text',audioText:`Original ${id} ${i}`,studyTier:i%3+1}))};}
it('draws ten exam questions by hydrating only drawn topics, never the whole bank',async()=>{
 mockLoad.mockResolvedValue({dataset:memberCatalog(223)});
 mockTopic.mockImplementation(async(_b:string,_c:string,id:string)=>topicCards(id));
 let seed=7;const random=()=>{seed=(seed*16807)%2147483647;return (seed-1)/2147483646;};
 const questions=await examQuestions(random);
 expect(questions).toHaveLength(10);expect(new Set(questions.map(q=>q.id)).size).toBe(10);
 expect(questions.every(q=>q.text.startsWith('Original'))).toBe(true);
 expect(questions.map(q=>q.tier)).toEqual(questions.map(q=>q.tier).sort());
 expect(mockTopic.mock.calls.length).toBeLessThanOrEqual(10);
 for(const call of mockTopic.mock.calls)expect(call[3]).toEqual(release);
});
it('skips membership-denied topics, keeps sampling the rest and fails clearly when fewer than ten remain',async()=>{
 mockLoad.mockResolvedValue({dataset:memberCatalog(3)});
 mockTopic.mockImplementation(async(_b:string,_c:string,id:string)=>{if(id==='t0')throw Object.assign(new Error('denied'),{code:'membership_required',status:403});return topicCards(id);});
 const questions=await examQuestions(()=>0.01);expect(questions).toHaveLength(10);expect(questions.some(q=>q.source?.topicId==='t0')).toBe(false);
 mockTopic.mockClear();mockTopic.mockImplementation(async(_b:string,_c:string,id:string)=>{if(id!=='t2')throw Object.assign(new Error('denied'),{code:'membership_required',status:403});return topicCards(id);});
 await expect(examQuestions(()=>0.5)).rejects.toThrow('当前可用 OPI 题目不足十道');expect(mockTopic).toHaveBeenCalledTimes(3);
});
it('propagates non-membership 403 permission failures (both coded and bare 403) instead of silently treating them as missing topics',async()=>{
 mockLoad.mockResolvedValue({dataset:memberCatalog(5)});
 mockTopic.mockRejectedValue(Object.assign(new Error('sandbox_environment_not_authorized'),{code:'sandbox_environment_not_authorized',status:403}));
 await expect(examQuestions(()=>0.3)).rejects.toThrow('sandbox_environment_not_authorized');expect(mockTopic.mock.calls.length).toBeLessThanOrEqual(10);
 mockTopic.mockClear();
 mockTopic.mockRejectedValue(Object.assign(new Error('forbidden'),{status:403}));
 await expect(examQuestions(()=>0.3)).rejects.toThrow('forbidden');expect(mockTopic.mock.calls.length).toBeLessThanOrEqual(10);
});
it('propagates non-permission failures instead of silently shrinking the exam',async()=>{
 mockLoad.mockResolvedValue({dataset:memberCatalog(5)});
 mockTopic.mockRejectedValue(Object.assign(new Error('offline'),{status:503}));
 await expect(examQuestions(()=>0.3)).rejects.toThrow('offline');expect(mockTopic.mock.calls.length).toBeLessThanOrEqual(10);
});
it('draws uniformly per question, not per topic',async()=>{
 // One large topic (40) and four small ones (5 each): ~2/3 of draws must come from the large one.
 const big={id:'big',name:'big',cards:[],declaredCardCount:40,access:{level:'member'}};
 const small=Array.from({length:4},(_,i)=>({id:`s${i}`,name:`s${i}`,cards:[],declaredCardCount:5,access:{level:'member'}}));
 mockLoad.mockResolvedValue({dataset:{...dataset,access:{membershipActive:true},categories:[{...dataset.categories[0],topics:[big,...small]}]}});
 mockTopic.mockImplementation(async(_b:string,_c:string,id:string)=>topicCards(id,id==='big'?40:5));
 let seed=11,fromBig=0;const random=()=>{seed=(seed*16807)%2147483647;return (seed-1)/2147483646;};
 for(let run=0;run<200;run++)fromBig+=(await examQuestions(random)).filter(q=>q.source?.topicId==='big').length;
 expect(fromBig/2000).toBeGreaterThan(0.6);expect(fromBig/2000).toBeLessThan(0.73);
});
it('cancellation settles immediately, ignores the slow request and allows a clean retry',async()=>{
 mockLoad.mockResolvedValue({dataset:memberCatalog(30)});
 let release!:()=>void;const slow=new Promise<void>(resolve=>{release=resolve;});
 mockTopic.mockImplementation(async(_b:string,_c:string,id:string)=>{await slow;return topicCards(id);});
 const controller=new AbortController();
 const draw=examQuestions(Math.random,controller.signal);
 for(let i=0;i<10;i++)await Promise.resolve();
 const calls=mockTopic.mock.calls.length;expect(calls).toBeGreaterThan(0);expect(calls).toBeLessThanOrEqual(10);
 controller.abort();
 await expect(draw).rejects.toThrow('exam_draw_cancelled');
 release();for(let i=0;i<10;i++)await Promise.resolve();
 expect(mockTopic.mock.calls.length).toBe(calls);
 mockTopic.mockImplementation(async(_b:string,_c:string,id:string)=>topicCards(id));
 await expect(examQuestions(Math.random)).resolves.toHaveLength(10);
});


it('keeps category coverage when the same two questions are published twice, using one release', async () => {
  const category = (id: string) => ({ id, name: id, topics: [{ id: id + '-topic', name: id, cards: [{ id: id + '-preview' }] }] });
  mockLoad.mockResolvedValue({ dataset: { ...dataset, categories: [category('weather'), category('systems')] } });
  const result = await practiceSelection(['systems', 'weather', 'systems'], () => 0);
  expect(result.map(q => q.source?.categoryId)).toEqual(['systems', 'weather']);
  expect(result.map(q => q.text)).toEqual(['Question one', 'Question two']);
  expect(result.every(q => q.kind === 'practice' && q.image === '/material.png')).toBe(true);
  expect(mockLoad).toHaveBeenCalledTimes(1);
  expect(mockTopic).toHaveBeenCalledTimes(2);
  expect(mockTopic).toHaveBeenCalledWith('opi', 'systems', 'systems-topic', release);
});

it('does not relax access when a selected category is unavailable', async () => {
  await expect(practiceSelection(['weather'])).rejects.toThrow('暂无可用题目');
  expect(mockTopic).not.toHaveBeenCalled();
});

it('draws again in the same category only after a confirmed membership denial', async () => {
  mockLoad.mockResolvedValue({ dataset: memberCatalog(2) });
  mockTopic.mockRejectedValueOnce(Object.assign(new Error('denied'), { code: 'membership_required', status: 403 }));
  const selected = await practiceSelection(['weather'], () => 0);
  expect(selected.map(question => question.source?.topicId)).toEqual(['t1', 't1']);
  expect(mockTopic).toHaveBeenCalledTimes(2);
  mockTopic.mockClear();
  mockTopic.mockRejectedValueOnce(Object.assign(new Error('forbidden'), { status: 403 }));
  await expect(practiceSelection(['weather'], () => 0)).rejects.toThrow('forbidden');
  expect(mockTopic).toHaveBeenCalledTimes(1);
});

function selectedCatalog(ids: string[], topics = 25) {
  const bank = memberCatalog(topics);
  const categories = ids.map(id => ({
    ...bank.categories[0], id, name: id,
    topics: bank.categories[0].topics.map(t => ({ ...t, id: id + '-' + t.id })),
  }));
  mockLoad.mockResolvedValue({ dataset: { ...bank, categories } });
  mockTopic.mockImplementation(async (_bank: string, _category: string, id: string) => topicCards(id));
}

it('draws five in a single category and balances three categories across batches without repeats', async () => {
  const ids = ['weather', 'systems', 'abnormal'];
  selectedCatalog([...ids, 'other']);
  const first = await practiceSelection(['weather']);
  expect(first).toHaveLength(5);
  expect(first.every(q => q.source?.categoryId === 'weather')).toBe(true);
  expect(mockTopic.mock.calls.length).toBeLessThanOrEqual(5);
  const picked = await practiceSelection(ids, () => 0);
  expect(picked.map(q => q.source?.categoryId)).toEqual([...ids, 'weather', 'systems']);
  picked[1].removed = true;
  const second = await practiceSelection(ids, () => 0, picked);
  expect(second.map(q => q.source?.categoryId)).toEqual(['abnormal', ...ids, 'weather']);
  expect(new Set([...picked, ...second].map(q => q.id)).size).toBe(10);
  expect(new Set([...picked, ...second].map(q => q.text)).size).toBe(10);
  expect(mockLoad).toHaveBeenCalledTimes(3);
});

it('covers all eight chosen categories and never relaxes selection on exhaustion or network failure', async () => {
  const ids = Array.from({ length: 8 }, (_, i) => 'tag' + i);
  selectedCatalog(ids, 1);
  const first = await practiceSelection(ids);
  expect(first).toHaveLength(ids.length);
  expect(new Set(first.map(q => q.source?.categoryId))).toEqual(new Set(ids));
  const batch = await practiceSelection(['tag0'], () => 0);
  const tail = await practiceSelection(['tag0'], () => 0, batch);
  expect(tail).toHaveLength(3);
  expect(await practiceSelection(['tag0'], () => 0, [...batch, ...tail])).toEqual([]);
  mockTopic.mockRejectedValueOnce(new Error('offline'));
  await expect(practiceSelection(['tag0'], () => 0, batch)).rejects.toThrow('offline');
});

it('distinguishes image questions with the same spoken prompt but different pictures', async () => {
  selectedCatalog(['pictures'], 2);
  mockTopic.mockImplementation(async (_b: string, _c: string, id: string) => ({
    id, name: id, cards: [
      { id: id + '-image', kind: 'image', image: '/' + id + '.jpg' },
      { id: id + '-1', kind: 'text', audioText: 'Describe this image.' },
      { id: id + '-2', kind: 'text', audioText: 'describe this   image?' },
    ],
  }));
  const pictures = await practiceSelection(['pictures'], () => 0);
  expect(new Set(pictures.map(q => q.image)).size).toBe(2);
  expect(pictures).toHaveLength(2);
});
