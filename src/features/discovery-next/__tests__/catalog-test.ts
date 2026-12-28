import type { Catalog, Detail } from '../catalog';

const mockRead = jest.fn();
const mockWrite = jest.fn();
const mockRequest = jest.fn();
const mockToken = jest.fn();
const mockChanges = new Set<() => void>();
let mockOwner: { accountId?: string; generation:number; status:string; environment:string };
const base = 'https://test-api.example';
jest.mock('@/platform/storage',()=>({ __esModule:true,default:{
  getItem:(key:string)=>mockRead(key),
  setItem:(key:string,value:string)=>mockWrite(key,value),
}}));
jest.mock('@/platform/api-client',()=>({
  apiRequest:(path:string,init:RequestInit)=>mockRequest(path,init),
  apiAccessToken:()=>mockToken(),
  getApiBaseUrl:()=> 'https://test-api.example',
}));
jest.mock('@/features/native-commercial-testflight/commerce-environment.native',()=>({
  getNativeCommerceEnvironmentState:()=>mockOwner,
  subscribeNativeCommerceEnvironment:(fn:()=>void)=>{mockChanges.add(fn);return ()=>mockChanges.delete(fn);},
}));
jest.mock('@react-navigation/native',()=>({useFocusEffect:jest.fn()}));

function deferred<T>(){
  let resolve!:(value:T)=>void;
  let reject!:(error:Error)=>void;
  const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});
  return {promise,resolve,reject};
}
const cover='/v1/discovery/assets/'+ 'a'.repeat(64)+'.jpg';
const signed='/v1/discovery/assets/'+ 'f'.repeat(64)+'.m4a?expires=100&signature=secret';
const summary={id:'flight',title:'Flight',kind:'listen' as const,cover};
function catalog(version:string):Catalog{
  return {version,sections:[{id:'atc',title:'陆空通话精听',kind:'listen',items:[summary]}]};
}
const body:Detail={...summary,media:signed,lines:[{start:0,end:1,en:'Test',image:cover}]};
const directoryKey='icao.discovery.directory.1.'+base;
let discovery:typeof import('../catalog');
beforeEach(()=>{
  jest.resetModules();
  mockChanges.clear();
  mockRequest.mockReset();
  mockWrite.mockReset().mockResolvedValue(undefined);
  mockRead.mockReset().mockResolvedValue(null);
  mockToken.mockReset().mockResolvedValue(undefined);
  mockOwner={accountId:'a',generation:1,status:'active',environment:'production'};
  discovery=jest.requireActual('../catalog');
});
afterEach(()=>{jest.useRealTimers();});

it('starts with the real local framework and reads cache and network in parallel',async()=>{
  const local=deferred<string>();
  const remote=deferred<Catalog>();
  mockRead.mockReturnValue(local.promise);
  mockRequest.mockReturnValue(remote.promise);
  const initial=discovery.getDiscoverySnapshot();
  expect(initial.catalog.sections.map(section=>section.kind)).toEqual(['promo','opi','video','listen','read','article']);
  expect(initial.catalog.sections[0]!.items.map(item=>item.id)).toEqual(['christmas','courses','guide']);
  const first=discovery.refreshDiscovery();
  expect(discovery.refreshDiscovery()).toBe(first);
  expect(mockRead).toHaveBeenCalledWith(directoryKey);
  expect(mockRequest).toHaveBeenCalledTimes(1);
  local.resolve(JSON.stringify(catalog('cached')));
  await local.promise;
  expect(discovery.getDiscoverySnapshot()).toMatchObject({catalog:{version:'cached'},failed:false,loaded:false});
  remote.resolve(catalog('new'));
  await first;
  const fresh=discovery.getDiscoverySnapshot();
  expect(fresh.catalog.version).toBe('new');
  expect(fresh.catalog.sections[0]!.items[0]!.cover).toBe(base+cover);
  await discovery.refreshDiscovery();
  expect(discovery.getDiscoverySnapshot()).toBe(fresh);
  expect(mockRead).toHaveBeenCalledTimes(1);
  expect(mockWrite).toHaveBeenCalledTimes(1);
});

it('does not wait for, or get replaced by, a late stale storage read',async()=>{
  const local=deferred<string>();
  mockRead.mockReturnValue(local.promise);
  mockRequest.mockResolvedValue(catalog('published'));
  await discovery.refreshDiscovery();
  local.resolve(JSON.stringify(catalog('cached')));
  await local.promise;
  expect(discovery.getDiscoverySnapshot().catalog.version).toBe('published');
});

it('keeps cached summaries when the remote read times out and allows retry',async()=>{
  jest.useFakeTimers();
  mockRead.mockResolvedValue(JSON.stringify(catalog('cached')));
  const delayed=deferred<Catalog>();
  mockRequest.mockReturnValueOnce(delayed.promise);
  const first=discovery.refreshDiscovery();
  jest.advanceTimersByTime(8001);
  await first;
  expect(mockRequest.mock.calls[0][1].signal.aborted).toBe(true);
  expect(discovery.getDiscoverySnapshot()).toMatchObject({failed:true,catalog:{version:'cached'}});
  mockRequest.mockResolvedValue(catalog('retry'));
  await discovery.refreshDiscovery();
  delayed.resolve(catalog('old'));
  await delayed.promise;
  expect(discovery.getDiscoverySnapshot()).toMatchObject({failed:false,catalog:{version:'retry'}});
});

it('never persists bodies, nested fields, signed URLs or untrusted credentials in public metadata',async()=>{
  const items=[
    {...summary, ...body, duration:{secret:true},intro:{secret:true}, href:'https://example.org/private',package:signed},
    {...summary,id:'bad',cover:signed,source:'https://example.org/?token=secret',lines:[{secret:true}]},
    {...summary,id:'bad2',cover:'https://user:secret@example.org/maybehacked'},
  ];
  mockRequest.mockResolvedValue({version:'clean',sections:[{...catalog('valid').sections[0],items,source:{secret:true}}]});
  await discovery.refreshDiscovery();
  const stored=mockWrite.mock.calls[0][1] as string;
  expect(stored).not.toMatch(/secret|private|media|lines|expires|signature|token/i);
  expect(JSON.parse(stored).sections[0].items[0].cover).toBe(base+cover);
});

it('uses a fresh, abortable download check and ignores an overtaken focus response',async()=>{
  const first=deferred<Catalog>();
  mockRequest.mockReturnValueOnce(first.promise).mockResolvedValueOnce(catalog('download'));
  const pending=discovery.refreshDiscovery();
  expect((await discovery.getFreshDiscoveryCatalog()).version).toBe('download');
  first.resolve(catalog('old'));
  await pending;
  expect(discovery.getDiscoverySnapshot().catalog.version).toBe('download');
  const stop=new AbortController();
  mockRequest.mockReturnValueOnce(new Promise(()=>{}));
  const aborted=discovery.getFreshDiscoveryCatalog(stop.signal);
  stop.abort();
  await expect(aborted).rejects.toThrow('request_aborted');
  expect(mockRequest.mock.calls[2][1].signal.aborted).toBe(true);
  mockRequest.mockRejectedValueOnce(new Error('offline'));
  await expect(discovery.getFreshDiscoveryCatalog()).rejects.toThrow('offline');
  expect(discovery.getDiscoverySnapshot().catalog.version).toBe('download');
});

it('shares in-flight details only, keeps signed URLs private, and bypasses for downloads',async()=>{
  const pending=deferred<Detail>();
  mockRequest.mockReturnValueOnce(pending.promise).mockResolvedValue({...body,title:'New'});
  const first=discovery.loadResource('flight');
  const second=discovery.loadResource('flight');
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect((await discovery.loadResource('flight',{forceRefresh:true})).title).toBe('New');
  pending.resolve(body);
  const [one,two]=await Promise.all([first,second]);
  expect(one).toBe(two);
  expect(one.media).toBe(base+signed);
  expect(one.lines?.[0]?.image).toBe(base+cover);
  await discovery.loadResource('flight');
  expect(mockRequest).toHaveBeenCalledTimes(3);
  expect(mockChanges.size).toBe(0);
  expect(mockWrite).not.toHaveBeenCalled();
});

it.each(['a','b'])('rejects old results after switching to another login generation of %s',async accountId=>{
  const pending=deferred<Detail>();
  mockRequest.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({...body,title:'New session'});
  const old=discovery.loadResource('flight');
  mockOwner={...mockOwner,accountId,generation:2};
  mockChanges.forEach(fn=>fn());
  expect(mockRequest.mock.calls[0][1].signal.aborted).toBe(true);
  const next=await discovery.loadResource('flight');
  pending.resolve(body);
  await expect(old).rejects.toThrow('request_aborted');
  expect(next.title).toBe('New session');
  expect(mockWrite).not.toHaveBeenCalled();
});

it('loads a guest article without membership, but rejects a stale response after login',async()=>{
  mockOwner={generation:1,status:'inactive',environment:'production'};
  const article={id:'article',kind:'article',body:'Public article',title:'Weather'};
  mockRequest.mockResolvedValue(article);
  await expect(discovery.loadResource('article')).resolves.toMatchObject(article);
  mockToken.mockResolvedValueOnce(undefined).mockResolvedValueOnce('new-user');
  await expect(discovery.loadResource('article')).rejects.toThrow('request_aborted');
  expect(mockWrite).not.toHaveBeenCalled();
});

it('recovers from a stuck detail read and ignores stale aborts',async()=>{
  jest.useFakeTimers();
  mockRequest.mockReturnValueOnce(new Promise(()=>{})).mockResolvedValueOnce(body);
  const blocked=discovery.loadResource('flight');
  jest.advanceTimersByTime(12001);
  await expect(blocked).rejects.toThrow('discovery_timeout');
  expect(mockRequest.mock.calls[0][1].signal.aborted).toBe(true);
  await expect(discovery.loadResource('flight')).resolves.toMatchObject({id:'flight'});
  const stop = new AbortController();
  stop.abort();
  await expect(discovery.loadResource('flight',{signal:stop.signal})).rejects.toThrow('request_aborted');
  expect(mockRequest).toHaveBeenCalledTimes(2);
});

it('recovers from corrupt storage and does not overwrite the disk copy with a partially understood release',async()=>{
  mockRead.mockResolvedValue('not-json');
  mockRequest.mockResolvedValueOnce(catalog('valid'));
  await discovery.refreshDiscovery();
  expect(discovery.getDiscoverySnapshot().catalog.version).toBe('valid');
  mockRequest.mockResolvedValueOnce({version:'future',sections:[
    ...catalog('future').sections,{kind:'future',id:'other',title:'Future',items:[]},
  ]});
  await discovery.refreshDiscovery();
  expect(discovery.getDiscoverySnapshot().catalog.version).toBe('future');
  expect(mockWrite).toHaveBeenCalledTimes(1);
  mockRequest.mockResolvedValueOnce({version:'unsupported',sections:[{kind:'future'}]});
  await discovery.refreshDiscovery();
  expect(discovery.getDiscoverySnapshot()).toMatchObject({failed:true,catalog:{version:'future'}});
});

it('does not cancel a shared network request while another screen is still using it',async()=>{
  const a=new AbortController(), b=new AbortController();
  const deferredBody=deferred<Detail>();
  mockRequest.mockReturnValueOnce(deferredBody.promise);
  const first=discovery.loadResource('flight',{signal:a.signal});
  const second=discovery.loadResource('flight',{signal:b.signal});
  expect(mockRequest).toHaveBeenCalledTimes(1);
  a.abort();
  await expect(first).rejects.toThrow('request_aborted');
  expect(mockRequest.mock.calls[0][1].signal.aborted).toBe(false);
  deferredBody.resolve(body);
  await expect(second).resolves.toMatchObject({id:'flight'});
  b.abort();
  expect(mockRequest.mock.calls[0][1].signal.aborted).toBe(false);
});

it('aborts the last consumer immediately and starts a new request on rapid reentry',async()=>{
  const a=new AbortController();
  mockRequest.mockReturnValueOnce(new Promise(()=>{})).mockResolvedValueOnce(body);
  const first=discovery.loadResource('flight',{signal:a.signal});
  a.abort();
  const second=discovery.loadResource('flight');
  await expect(first).rejects.toThrow('request_aborted');
  expect(mockRequest.mock.calls[0][1].signal.aborted).toBe(true);
  await expect(second).resolves.toMatchObject({id:'flight'});
  expect(mockRequest).toHaveBeenCalledTimes(2);
});

it('bounds a stalled authentication restore before asking for the article',async()=>{
  jest.useFakeTimers();
  mockOwner={generation:1,status:'inactive',environment:'production'};
  mockToken.mockReturnValueOnce(new Promise(()=>{}));
  const read=discovery.loadResource('article');
  jest.advanceTimersByTime(3001);
  await expect(read).rejects.toThrow('discovery_timeout');
  expect(mockRequest).not.toHaveBeenCalled();
});
