import { render,waitFor } from '@testing-library/react-native';
import type { QuestionBankStudyPackage } from '@/features/question-bank/types';
import { VoiceStudyHomeScreen } from '../VoiceStudyHomeScreen';
const mockLoad=jest.fn(),mockTopic=jest.fn();let mockScope:QuestionBankStudyPackage|undefined;
jest.mock('@/features/question-bank/data/repository.native',()=>({loadQuestionBank:(...args:unknown[])=>mockLoad(...args),questionBankRepository:{getTopic:(...args:unknown[])=>mockTopic(...args)}}));
jest.mock('../voice-session',()=>({setVoiceScenarioContext:jest.fn()}));
jest.mock('../VoiceStudyPanel',()=>({VoiceCallSurface:()=>null}));
jest.mock('../OpiCallSession',()=>({OpiCallSession:({scope}:{scope:QuestionBankStudyPackage})=>{mockScope=scope;const {View}=jest.requireActual('react-native');return <View testID="scoped-opi-call"/>;}}));
jest.mock('react-native-safe-area-context',()=>({...jest.requireActual('react-native-safe-area-context/jest/mock').default,useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}));
const release={bankId:'opi',version:7,checksum:'a'.repeat(64)};
const dataset={id:'opi',title:'OPI',contentRelease:release,categories:[{id:'weather',name:'气象',topics:[{id:'thunder',name:'雷击',cards:[]},{id:'wind',name:'风切变',cards:[]}]}]};
beforeEach(()=>{jest.clearAllMocks();mockScope=undefined;mockLoad.mockResolvedValue({dataset});mockTopic.mockImplementation(async(_bank:string,_category:string,id:string)=>({id,name:id,cards:[{id:id+'-first',kind:'text',audioText:'Question one'},{id:id+'-image',kind:'image',image:'/material.png'},{id:id+'-retired',retired:true,kind:'text'},{id:id+'-second',kind:'text',audioText:'Question two'}]}));});
it('keeps published directory order across the selected category and pins all topic reads to one release',async()=>{
 const screen=await render(<VoiceStudyHomeScreen initialCategoryId="weather"/>);await waitFor(()=>expect(screen.getByTestId('scoped-opi-call')).toBeTruthy());
 expect(mockScope!.items.map(item=>item.card.id)).toEqual(['thunder-first','thunder-second','wind-first','wind-second']);
 expect(mockTopic).toHaveBeenNthCalledWith(1,'opi','weather','thunder',release);expect(mockTopic).toHaveBeenNthCalledWith(2,'opi','weather','wind',release);
 expect(mockScope!.record.topicTitle).toBe('气象');expect(mockScope!.progressMode).toBe('persistent');
});
it('a topic entry includes only that topic, preserving its question order and regular learning persistence',async()=>{
 const screen=await render(<VoiceStudyHomeScreen initialCategoryId="weather" initialTopicId="wind"/>);await waitFor(()=>expect(screen.getByTestId('scoped-opi-call')).toBeTruthy());
 expect(mockTopic).toHaveBeenCalledTimes(1);expect(mockScope!.items.map(item=>item.card.id)).toEqual(['wind-first','wind-second']);expect(mockScope!.record.bankId).toBe('opi');
});
