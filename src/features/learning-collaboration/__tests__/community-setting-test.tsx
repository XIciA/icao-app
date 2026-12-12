import { act, renderHook } from '@testing-library/react-native';
import { refreshCommunitySetting, setCommunityEnabled, useCommunitySetting } from '../community-setting';
const mockRequest=jest.fn();
let mockOwner={accountId:'a',generation:1,status:'active'};
jest.mock('@/features/native-commercial-testflight/commerce-environment.native',()=>({getNativeCommerceEnvironmentState:()=>mockOwner,subscribeNativeCommerceEnvironment:()=>()=>{}}));
jest.mock('../client',()=>({collaborationRequest:(...args:unknown[])=>mockRequest(...args),captureCollaborationOwner:()=>{const owner=mockOwner;return()=>{if(owner!==mockOwner)throw new Error('owner_changed');};}}));
it('deduplicates concurrent reads and publishes an explicit off choice to every consumer',async()=>{
 let finish!:(value:unknown)=>void;mockRequest.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 const a=refreshCommunitySetting();const b=refreshCommunitySetting();expect(mockRequest).toHaveBeenCalledTimes(1);finish({enabled:true});await Promise.all([a,b]);
 const one=await renderHook(()=>useCommunitySetting());const two=await renderHook(()=>useCommunitySetting());
 expect(one.result.current.enabled).toBe(true);mockRequest.mockResolvedValue({enabled:false});
 await act(()=>setCommunityEnabled(false));expect(one.result.current.enabled).toBe(false);expect(two.result.current.enabled).toBe(false);
});
it('a failed change preserves the confirmed value and exposes an error',async()=>{
 mockRequest.mockRejectedValue(new Error('offline'));const view=await renderHook(()=>useCommunitySetting());
 await act(async()=>{await expect(setCommunityEnabled(true)).rejects.toThrow('offline');});expect(view.result.current.enabled).toBe(false);expect(view.result.current.error).toContain('未保存');
});
it('does not publish a delayed response into a different login',async()=>{
 let finish!:(value:unknown)=>void;mockOwner={accountId:'old',generation:2,status:'active'};
 mockRequest.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));const previous=refreshCommunitySetting();
 mockOwner={accountId:'new',generation:3,status:'active'};mockRequest.mockResolvedValue({enabled:false});await refreshCommunitySetting();finish({enabled:true});await previous;
 const view=await renderHook(()=>useCommunitySetting());expect(view.result.current.enabled).toBe(false);
});
