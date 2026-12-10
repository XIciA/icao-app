import { act, render } from '@testing-library/react-native';
import type { QuestionBankStudyPackage } from '@/features/question-bank/types';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { OpiCallSession } from '../OpiCallSession';
import type { VoiceStudyBridge } from '../study-bridge';
let mockBridge: VoiceStudyBridge;
const mockQueue = jest.fn();
const mockStop = jest.fn();
const mockReport = jest.fn();
const mockRecord = jest.fn();
const mockCheckpoint = jest.fn();
const mockUpdate = jest.fn();
const mockItem = { id:'opi-one', dataset:{id:'opi'},category:{id:'weather'},topic:{id:'lightning',name:'雷击'},card:{id:'one',audioText:'Tell me about lightning'} };
const mockSession = { hydrated:true,item:mockItem,items:[mockItem],sessionId:'s1',currentIndex:0,recordAnswer:mockRecord,updateAnswer:mockUpdate,saveCheckpoint:mockCheckpoint,finish:jest.fn() };
jest.mock('@/features/learning-collaboration/recording-archive',()=>({queueStudentRecording:(...args:unknown[])=>mockQueue(...args)}));
jest.mock('@/features/question-bank/hooks/useStudySession.native',()=>({useStudySession:()=>mockSession}));
jest.mock('../study-bridge',()=>({bindVoiceStudyBridge:(bridge:VoiceStudyBridge)=>{mockBridge=bridge;return ()=>undefined;}}));
jest.mock('../voice-session',()=>({stopVoiceSession:()=>mockStop(),reportVoiceSessionError:(...args:unknown[])=>mockReport(...args)}));
let mockSurfaceProps: Record<string, unknown> | undefined;
jest.mock('../VoiceStudyPanel',()=>({VoiceCallSurface:(props: Record<string, unknown>)=>{mockSurfaceProps=props;return null;}}));
const scope={items:[mockItem],record:{topicTitle:'雷击'}} as QuestionBankStudyPackage;
const asset={id:'recording-one'} as RecordingAsset;
beforeEach(()=>{jest.clearAllMocks();mockSurfaceProps=undefined;mockStop.mockResolvedValue(false);mockSession.finish.mockResolvedValue(undefined);mockRecord.mockResolvedValue(true);mockCheckpoint.mockResolvedValue(undefined);});
it('commits durable student audio before replacing the OPI answer and saving its checkpoint',async()=>{
 let finish!:()=>void;mockQueue.mockImplementation(()=>new Promise<void>(resolve=>{finish=resolve;}));
 await render(<OpiCallSession scope={scope} onSelect={async()=>undefined}/>);
 const operation=mockBridge.saveAnswer(asset,'My spoken answer');
 expect(mockQueue).toHaveBeenCalledWith(asset,mockItem);expect(mockRecord).not.toHaveBeenCalled();
 await act(async()=>{finish();await operation;});
 expect(mockRecord).toHaveBeenCalledWith(asset);expect(mockUpdate).toHaveBeenCalledWith('My spoken answer');expect(mockCheckpoint).toHaveBeenCalledTimes(1);
});
it('failed local archive keeps the previous OPI answer and makes voice saving retryable',async()=>{
 mockQueue.mockRejectedValue(new Error('disk_full'));
 await render(<OpiCallSession scope={scope} onSelect={async()=>undefined}/>);
 await expect(mockBridge.saveAnswer(asset,'New answer')).rejects.toThrow('disk_full');
 expect(mockRecord).not.toHaveBeenCalled();expect(mockUpdate).not.toHaveBeenCalled();expect(mockCheckpoint).not.toHaveBeenCalled();
});

it('reports an exit checkpoint failure after the call component has unmounted',async()=>{
 mockStop.mockResolvedValue(true);mockSession.finish.mockRejectedValue(new Error('disk_full'));
 const screen=await render(<OpiCallSession scope={scope} onSelect={async()=>undefined}/>);
 await act(async()=>{screen.unmount();await Promise.resolve();await Promise.resolve();});
 expect(mockSession.finish).toHaveBeenCalledWith('abort');
 expect(mockReport).toHaveBeenCalledWith(new Error('voice_learning_record_save_failed'));
});

it('passes the active OPI study recovery destination to VoiceCallSurface',async()=>{
 await render(<OpiCallSession scope={scope} onSelect={async()=>undefined}/>);
 expect(mockSurfaceProps?.fallbackDestination).toBe('/question-bank/opi/study/weather/lightning?cardId=one&voice=opi');
});
