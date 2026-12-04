import { practiceScope, examQuestions } from '../practice/catalog';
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
it('samples all authorized topics, excludes denied content and orders by actual tiers',async()=>{
 mockLoad.mockResolvedValue({dataset:{...dataset,categories:[{...dataset.categories[0],topics:[{id:'denied'},{id:'wind'},{id:'thunder'}]}]}});
 mockTopic.mockImplementation(async(_b:string,_c:string,id:string)=>{if(id==='denied')throw Object.assign(new Error('denied'),{status:403});return {id,name:id,cards:Array.from({length:8},(_,i)=>({id:id+i,kind:'text',audioText:`Original ${id} ${i}`,studyTier:i%3+1}))};});
 const questions=await examQuestions(()=>0.4);expect(questions).toHaveLength(10);expect(new Set(questions.map(q=>q.id)).size).toBe(10);expect(questions.every(q=>q.text.startsWith('Original'))).toBe(true);expect(questions.map(q=>q.tier)).toEqual(questions.map(q=>q.tier).sort());expect(mockTopic).toHaveBeenCalledTimes(3);
});
