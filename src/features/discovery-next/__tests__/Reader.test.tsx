import { act, fireEvent, render } from '@testing-library/react-native';
import { Platform } from 'react-native';
import type { AudioStatus } from 'expo-audio';
import type { DiscoveryReaderViewProps } from '../ui/types';
import { Reader } from '../Reader';

let mockView: DiscoveryReaderViewProps;
let mockStatus: (status: Partial<AudioStatus>) => void;
let mockDeactivate: () => void;
const mockAudio = {
  isLoaded: false, currentTime: 0, paused: false,
  play: jest.fn(), pause: jest.fn(), seekTo: jest.fn(async (_position: number) => {}),
  setPlaybackRate: jest.fn(),
  addListener: jest.fn((_key: string, callback: typeof mockStatus) => {
    mockStatus=callback;
    return {remove:jest.fn()};
  }),
};
const mockRelease=jest.fn(async (_lease: unknown)=>{});
const mockSet=jest.fn(async (_key:string,_value:string)=>{});
const mockGet=jest.fn(async (_key:string):Promise<string|null>=>null);
jest.mock('@/platform/storage',()=>({ getItem: (key:string)=>mockGet(key), setItem:(key:string,value:string)=>mockSet(key,value) }));
jest.mock('@/platform/audio',()=>({
  useSessionManagedAudioPlayer:()=>mockAudio,
  audioSessionOrchestrator:{
    register:(_owner:string,client:{deactivate:()=>void})=>{mockDeactivate=client.deactivate;return jest.fn();},
    acquire:async()=>({owner:'discovery',token:1}),release:(value:unknown)=>mockRelease(value),
  },
}));
jest.mock('@react-navigation/native',()=>({ useFocusEffect:(callback:()=>()=>void)=>jest.requireActual('react').useEffect(callback,[callback]) }));
jest.mock('@/features/auth/AuthProvider',()=>({useAuth:()=>({account:{accountId:'a'}})}));
jest.mock('@/components/navigation/TopBar',()=>({TopBar:({right}:{right:React.ReactNode})=>right??null}));
jest.mock('@/components/ui',()=>({Screen:({children,header}:{children:React.ReactNode;header:React.ReactNode})=><>{header}{children}</>,AppText:jest.requireActual('react-native').Text}));
jest.mock('../ui',()=>({DiscoveryReaderView:(props:DiscoveryReaderViewProps)=>{mockView=props;return null;}}));
jest.mock('../WordLookup',()=>({WordLookup:()=>null}));

const lines=[{start:0,end:2,en:'first'},{start:2,end:5,en:'second'},{start:5,end:9,en:'third'}];
const done=jest.fn();
const mount=(autoStart=false,resumeOnStart=true,kind:'read'|'listen'='listen')=>render(<Reader item={{id:'a1',kind,media:'https://example.com/audio',title:'ATC',duration:9}} lines={lines} refresh={jest.fn()} autoStart={autoStart} resumeOnStart={resumeOnStart} onFinish={done}/>);
const emit=(time:number,extra: Partial<AudioStatus>={})=>act(async()=>{
  mockAudio.currentTime=time;
  mockStatus({isLoaded:true,currentTime:time,playing:true,...extra});
});
const originalOS=Platform.OS;
beforeEach(()=>{
  jest.clearAllMocks();
  Platform.OS='ios';
  mockAudio.isLoaded=false;
  mockAudio.currentTime=0;
  mockAudio.paused=false;
});
afterEach(()=>{Platform.OS=originalOS;jest.useRealTimers();});

it('waits for iOS media, applies only the last seek and resumes after a single utterance',async()=>{
  await mount();
  await act(async()=>{mockView.onPlayLine!(0);});
  await act(async()=>{mockView.onPlayLine!(1);});
  expect(mockAudio.seekTo).not.toHaveBeenCalled();
  mockAudio.isLoaded=true;
  await emit(0,{playing:false});
  expect(mockAudio.seekTo).toHaveBeenCalledTimes(1);
  expect(mockAudio.seekTo).toHaveBeenCalledWith(2,0,0);
  await emit(0,{timeControlStatus:'paused',playing:false});
  await emit(2.4);
  await emit(5.03);
  expect(mockView.isPlaying).toBe(false);
  expect(mockView.player?.progress?.read()).toBe(5);
  expect(done).not.toHaveBeenCalled();
  await act(async()=>{mockView.onPlayAll!();});
  expect(mockAudio.seekTo).toHaveBeenLastCalledWith(5,0,0);
  expect(mockAudio.addListener).toHaveBeenCalledTimes(1);
  await emit(5.2);
  await emit(9,{didJustFinish:true,playing:false});
  await emit(9,{didJustFinish:true,playing:false});
  expect(done).toHaveBeenCalledTimes(1);
  expect(mockSet).toHaveBeenLastCalledWith('icao.reader.1.a.a1','0');
});

it('allows a web radio entry before loadeddata and cancels pending work when ownership changes',async()=>{
  Platform.OS='web';
  let finish!:()=>void;
  mockAudio.seekTo.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve;}));
  await mount(true);
  expect(mockAudio.seekTo).toHaveBeenCalledWith(0,0,0);
  await act(async()=>{mockDeactivate();finish();});
  expect(mockAudio.play).not.toHaveBeenCalled();
  expect(mockRelease).not.toHaveBeenCalled();
  expect(mockView.isPlaying).toBe(false);
});

it('discards a superseded seek and stale end before playing the new sentence',async()=>{
  mockAudio.isLoaded=true;
  let finish!:()=>void;
  mockAudio.seekTo.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve;}));
  await mount(true);
  await act(async()=>{mockView.player!.onSeek(5);});
  await act(async()=>{finish();mockAudio.currentTime=5;mockStatus({isLoaded:true,currentTime:9,didJustFinish:true});});
  expect(mockAudio.play).toHaveBeenCalledTimes(1);
  expect(done).not.toHaveBeenCalled();
  expect(mockView.activeLineIndex).toBe(2);
  expect(mockView.isPlaying).toBe(true);
});

it('times out a stalled load, ignores late readiness and allows manual continuation',async()=>{
  jest.useFakeTimers();
  const screen=await mount();
  await act(async()=>{mockView.onPlayLine!(1);});
  await act(async()=>{jest.advanceTimersByTime(15001);});
  expect(screen.getByText('音频未能播放，轻点重新加载')).toBeTruthy();
  mockAudio.isLoaded=true;
  await emit(0,{playing:false});
  expect(mockAudio.play).not.toHaveBeenCalled();
  await act(async()=>{mockView.onPlayAll!();});
  expect(mockAudio.seekTo).toHaveBeenCalledWith(2,0,0);
  await screen.unmount();
  expect(mockRelease).toHaveBeenCalledTimes(2);
});

it('stops a web utterance between coarse time updates using media time, not wall time',async()=>{
  jest.useFakeTimers();
  Platform.OS='web';
  await mount();
  await act(async()=>{mockView.onPlayLine!(0);});
  await emit(1.8);
  await act(async()=>{jest.advanceTimersByTime(220);});
  expect(mockView.isPlaying).toBe(true);
  await emit(1.9);
  mockAudio.currentTime=2;
  await act(async()=>{jest.advanceTimersByTime(120);});
  expect(mockView.isPlaying).toBe(false);
  expect(mockView.player?.progress?.read()).toBe(2);
  expect(done).not.toHaveBeenCalled();
});

it('pauses before opening the dictionary and never continues after loss of focus',async()=>{
  mockAudio.isLoaded=true;
  const screen=await mount(true);
  await emit(1.4);
  await act(async()=>{mockView.onWordPress!('first',{rawWord:'first',normalizedWord:'first',lineIndex:0,wordIndex:0,sentenceText:'first',mode:'listen'});});
  expect(mockView.isPlaying).toBe(false);
  expect(mockRelease).toHaveBeenCalledTimes(1);
  await screen.unmount();
  await emit(9,{didJustFinish:true});
  expect(done).not.toHaveBeenCalled();
  expect(mockRelease).toHaveBeenCalledTimes(1);
});

it.each(['listen','read'] as const)('resumes a manually selected %s and offers an explicit restart',async kind=>{
  mockAudio.isLoaded=true;
  mockGet.mockResolvedValueOnce('4.2');
  const screen=await mount(true,true,kind);
  expect(mockGet).toHaveBeenCalledWith('icao.reader.1.a.a1');
  expect(mockAudio.seekTo).toHaveBeenCalledTimes(1);
  expect(mockAudio.seekTo).toHaveBeenCalledWith(4.2,0,0);
  await emit(0.1);
  expect(mockSet).not.toHaveBeenCalled();
  await emit(4.5);
  expect(mockSet).toHaveBeenLastCalledWith('icao.reader.1.a.a1','4.5');
  await fireEvent.press(screen.getByText('从头播放'));
  expect(mockAudio.seekTo).toHaveBeenLastCalledWith(0,0,0);
  expect(screen.queryByText('从头播放')).toBeNull();
});

it('keeps discovery opt-in and begins automatic queue advances at the beginning',async()=>{
  mockAudio.isLoaded=true;
  mockGet.mockResolvedValueOnce('4.2');
  const screen=await mount();
  expect(mockAudio.play).not.toHaveBeenCalled();
  expect(mockView.savedReview?.timeSec).toBe(4.2);
  await act(async()=>{mockView.onReviewSavedPress!();});
  expect(mockAudio.seekTo).toHaveBeenLastCalledWith(4.2,0,0);
  await screen.unmount();
  await mount(true,false);
  expect(mockGet).toHaveBeenCalledTimes(1);
  expect(mockAudio.seekTo).toHaveBeenLastCalledWith(0,0,0);
});

it.each(['bad','-1','8.99','13'])('rejects invalid or finished progress %s',async value=>{
  mockAudio.isLoaded=true;
  mockGet.mockResolvedValueOnce(value);
  const screen=await mount(true);
  expect(mockAudio.seekTo).toHaveBeenCalledWith(0,0,0);
  expect(screen.queryByText('从头播放')).toBeNull();
});

it.each(['line','seek','leave'])('ignores a delayed resume read after %s',async action=>{
  mockAudio.isLoaded=true;
  let resolve!:(v:string)=>void;
  mockGet.mockImplementationOnce(()=>new Promise<string>(done=>{resolve=done;}));
  const screen=await mount(true);
  expect(mockAudio.play).not.toHaveBeenCalled();
  if(action==='line')await act(async()=>{mockView.onPlayLine!(1);});
  if(action==='seek')await act(async()=>{mockView.player!.onSeek!(3);});
  if(action==='leave')await screen.unmount();
  await act(async()=>{resolve('6');});
  expect(mockAudio.seekTo).toHaveBeenCalledTimes(action==='line'?1:0);
  if(action==='line')expect(mockAudio.seekTo).toHaveBeenCalledWith(2,0,0);
});

it('moves by five seconds in articles without starting a paused track, and by sentence in ATC',async()=>{
  mockAudio.isLoaded=true;
  const screen=await mount(false,true,'read');
  await act(async()=>{mockView.player!.onSeek!(1.25);});
  await act(async()=>{mockView.player!.onNextPress!();});
  expect(mockView.player!.progress!.read()).toBe(6.25);
  expect(mockAudio.play).not.toHaveBeenCalled();
  await act(async()=>{mockView.onPlayAll!();});
  await act(async()=>{mockView.player!.onPrevPress!();});
  expect(mockAudio.seekTo).toHaveBeenLastCalledWith(1.25,0,0);
  await act(async()=>{mockView.player!.onPrevPress!();});
  expect(mockAudio.seekTo).toHaveBeenLastCalledWith(0,0,0);
  await screen.unmount();
  await mount(true);
  await act(async()=>{mockView.player!.onNextPress!();});
  expect(mockAudio.seekTo).toHaveBeenLastCalledWith(2,0,0);
});

it('offers a user gesture at the saved position when web autoplay is blocked',async()=>{
  Platform.OS='web';
  mockAudio.paused=true;
  mockGet.mockResolvedValueOnce('3');
  const screen=await mount(true);
  expect(mockView.isPlaying).toBe(false);
  expect(mockSet).not.toHaveBeenCalled();
  mockAudio.paused=false;
  await fireEvent.press(screen.getByText('点击播放，继续收听'));
  expect(mockAudio.seekTo).toHaveBeenLastCalledWith(3,0,0);
  expect(mockView.isPlaying).toBe(true);
  expect(screen.queryByText('点击播放，继续收听')).toBeNull();
});

it('opens a radio book link paused at the active utterance and never restarts it on return', async () => {
  const view = await render(<Reader item={{id:'a1',kind:'listen',media:'https://example.com/audio',title:'ATC',duration:9}}
    lines={lines} refresh={jest.fn()} initialPosition={4.3}/>);
  expect(mockView.activeLineIndex).toBe(1);
  expect(mockView.initialMasked).toBe(false);
  expect(mockView.player?.currentTimeSec).toBe(4.3);
  expect(mockAudio.play).not.toHaveBeenCalled();
  await view.unmount();
  expect(mockAudio.play).not.toHaveBeenCalled();
  expect(mockSet).not.toHaveBeenCalled();
});
