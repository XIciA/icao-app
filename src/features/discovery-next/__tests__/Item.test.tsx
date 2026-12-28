import { act, fireEvent, render } from '@testing-library/react-native';
import { Item } from '../Item';
import type { Detail } from '../catalog';

let mockParams:{id:string;radio?:string;fromRadio?:string};
let mockAccount:string|undefined;
const mockLocal=jest.fn();
const mockRemote=jest.fn();
const mockSetParams=jest.fn();
const mockData:Detail={id:'first',kind:'listen',title:'Local',media:'file:///first.mp3',lines:[{start:0,end:3,en:'Ground'}]};
const mockOther:Detail={...mockData,id:'second',title:'Second',media:'file:///next.mp3'};
let mockPlayer: {autoStart:boolean;resumeOnStart:boolean;onFinish?:()=>void;refresh:()=>void;item:Detail};
jest.mock('expo-router',()=>({useLocalSearchParams:()=>mockParams}));
jest.mock('@/components/navigation/TopBar',()=>({TopBar:()=>null}));
jest.mock('@/components/navigation/useAppRouter',()=>({useAppRouter:()=>({setParams:mockSetParams})}));
jest.mock('@/components/ui',()=>{
  const {Text,View}=jest.requireActual('react-native');
  return {Screen:View,AppText:Text,Button:Text};
});
jest.mock('@/features/auth/AuthProvider',()=>({useAuth:()=>({canAccessApp:!!mockAccount,account:{accountId:mockAccount}})}));
jest.mock('@/features/question-bank/downloads/discovery-offline',()=>({readDiscoveryDownload:(id:string)=>mockLocal(id)}));
jest.mock('../catalog',()=>({
  useDiscoveryCatalog:()=>({catalog:{sections:[{title:'ATC',items:[mockData,mockOther]},{kind:'video',title:'Video',items:[{id:'video'}]}]}}),
  loadResource:(id:string,opts:unknown)=>mockRemote(id,opts),
}));
jest.mock('../SceneVideo',()=>({SceneVideo:()=>null}));
jest.mock('../ui/DiscoveryCoverImage',()=>({DiscoveryCoverImage:()=>null}));
jest.mock('../Reader',()=>({Reader:(props:typeof mockPlayer)=>{
  mockPlayer=props;
  const {Text}=jest.requireActual('react-native');
  return <Text>{props.item.title}</Text>;
}}));
beforeEach(()=>{
  jest.clearAllMocks();
  mockParams={id:'first'};
  mockAccount='student';
  mockLocal.mockReset().mockResolvedValue(mockData);
  mockRemote.mockReset().mockResolvedValue({...mockData,title:'Online',media:'https://example.org/audio'});
});

it('uses local files for signed-in students, then refreshes through a new online request',async()=>{
  const screen=await render(<Item/>);
  expect(screen.getByText('Local')).toBeTruthy();
  expect(mockPlayer.item.media).toBe('file:///first.mp3');
  expect(mockRemote).not.toHaveBeenCalled();
  await act(async()=>mockPlayer.refresh());
  expect(screen.getByText('Online')).toBeTruthy();
  expect(mockRemote).toHaveBeenCalledWith('first',expect.objectContaining({forceRefresh:true}));
  expect(mockLocal).toHaveBeenCalledTimes(1);
});

it('falls back online when a local file is unreadable, then retries without another local attempt',async()=>{
  mockLocal.mockRejectedValueOnce(new Error('corrupt'));
  mockRemote.mockRejectedValueOnce(new Error('offline'));
  const screen=await render(<Item/>);
  await fireEvent.press(screen.getByText('重新加载'));
  expect(screen.getByText('Online')).toBeTruthy();
  expect(mockRemote.mock.calls[0][1].forceRefresh).toBe(false);
  expect(mockRemote.mock.calls[1][1].forceRefresh).toBe(true);
  expect(mockLocal).toHaveBeenCalledTimes(1);
});

it('never reads protected copies for guest articles',async()=>{
  mockAccount=undefined;
  mockRemote.mockResolvedValueOnce({id:'first',kind:'article',title:'Weather',body:'Clouds'});
  const screen=await render(<Item article/>);
  expect(screen.getByText('Clouds')).toBeTruthy();
  expect(mockLocal).not.toHaveBeenCalled();
});

it('preserves radio order, starts the next item at the beginning and scopes retries per item',async()=>{
  mockParams.radio='1';
  const screen=await render(<Item/>);
  expect(mockPlayer).toMatchObject({autoStart:true,resumeOnStart:true});
  await act(async()=>mockPlayer.refresh());
  mockPlayer.onFinish?.();
  expect(mockSetParams).toHaveBeenCalledWith({id:'second',radio:'next'});
  mockParams={id:'second',radio:'next'};
  mockLocal.mockResolvedValueOnce(mockOther);
  await screen.rerender(<Item/>);
  expect(screen.getByText('Second')).toBeTruthy();
  expect(mockPlayer).toMatchObject({autoStart:true,resumeOnStart:false});
  expect(mockPlayer.onFinish).toBeUndefined();
  expect(mockRemote).toHaveBeenCalledTimes(1);
});

it('drops a late local result after an account change and cancels a pending online read on exit',async()=>{
  let resolveLocal!:(value:Detail)=>void;
  mockLocal.mockImplementationOnce(()=>new Promise<Detail>(resolve=>{resolveLocal=resolve;}))
    .mockResolvedValueOnce({...mockData,id:'wrong'});
  mockRemote.mockReturnValueOnce(new Promise(()=>{}));
  const screen=await render(<Item/>);
  mockAccount='another';
  await screen.rerender(<Item/>);
  await act(async()=>resolveLocal(mockData));
  expect(screen.queryByText('Local')).toBeNull();
  expect(mockRemote).toHaveBeenCalledTimes(1);
  const signal=mockRemote.mock.calls[0][1].signal;
  expect(signal.aborted).toBe(false);
  await screen.unmount();
  expect(signal.aborted).toBe(true);
});

it('opens a known streaming video without checking local article files',async()=>{
  mockParams={id:'video'};
  mockRemote.mockResolvedValueOnce({id:'video',kind:'video',media:'https://example.org/video'});
  await render(<Item/>);
  expect(mockLocal).not.toHaveBeenCalled();
  expect(mockRemote).toHaveBeenCalledTimes(1);
});


it('hands a paused radio position to the reader without starting the old autoplay route', async () => {
  mockParams={id:'first',fromRadio:'2.25'};
  const view=await render(<Item/>);
  expect(mockPlayer).toMatchObject({ initialPosition: 2.25, autoStart: false });
  expect(mockPlayer.onFinish).toBeUndefined();
  await view.unmount();
});
