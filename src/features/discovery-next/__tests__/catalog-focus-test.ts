import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { useDiscoveryCatalog } from '../catalog';

const mockRequest=jest.fn(async()=>({version:'live',sections:[]}));
jest.mock('@/platform/storage',()=>({__esModule:true,default:{getItem:async()=>null,setItem:async()=>undefined}}));
jest.mock('@/platform/api-client',()=>({apiRequest:()=>mockRequest(),getApiBaseUrl:()=> 'https://test.example'}));
jest.mock('@/features/native-commercial-testflight/commerce-environment.native',()=>({}));
jest.mock('@react-navigation/native',()=>({
  useFocusEffect:(callback:()=>()=>void)=>jest.requireActual('react').useEffect(callback,[callback]),
}));

it('coalesces rapid navigation but refreshes on foreground, pull or a later focus',async()=>{
  let notify: ((state:AppStateStatus)=>void)|undefined;
  const remove=jest.fn();
  const listen=jest.spyOn(AppState,'addEventListener').mockImplementation((_type,fn)=>{
    notify=fn as (state:AppStateStatus)=>void;
    return {remove} as ReturnType<typeof AppState.addEventListener>;
  });
  let now=10_000;
  const clock=jest.spyOn(Date,'now').mockImplementation(()=>now);
  try {
    const first=await renderHook(()=>useDiscoveryCatalog());
    await waitFor(()=>expect(first.result.current.loaded).toBe(true));
    expect(mockRequest).toHaveBeenCalledTimes(1);
    await first.unmount();
    expect(remove).toHaveBeenCalledTimes(1);
    const second=await renderHook(()=>useDiscoveryCatalog());
    expect(mockRequest).toHaveBeenCalledTimes(1);
    await act(async()=>{notify?.('background');notify?.('active');});
    expect(mockRequest).toHaveBeenCalledTimes(2);
    await act(async()=>second.result.current.refresh());
    expect(mockRequest).toHaveBeenCalledTimes(3);
    expect(second.result.current.refreshing).toBe(false);
    await second.unmount();
    now+=2_000;
    const third=await renderHook(()=>useDiscoveryCatalog());
    expect(mockRequest).toHaveBeenCalledTimes(4);
    await third.unmount();
    expect(remove).toHaveBeenCalledTimes(3);
  } finally {listen.mockRestore();clock.mockRestore();}
});
