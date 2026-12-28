import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { apiAccessToken, apiRequest, getApiBaseUrl } from '@/platform/api-client';
import { accountRequest } from '@/platform/account-request';
import { getNativeCommerceEnvironmentState } from '@/features/native-commercial-testflight/commerce-environment.native';
import Storage from '@/platform/storage';
import type { DiscoveryReaderLine } from './ui/types';

export type Kind = 'promo' | 'opi' | 'video' | 'listen' | 'read' | 'article';
export type Resource = {
  id: string; kind: Kind; title: string; subtitle?: string; intro?: string; source?: string;
  package?: string; cover?: string; duration?: number; href?: string;
};
export type Detail = Resource & { media?: string; lines?: DiscoveryReaderLine[]; body?: string };
export type Section = { id: string; title: string; kind: Kind; source?: 'hotspots' | 'resources'; items: Resource[] };
export type Catalog = { version: string; sections: Section[] };
export const guestKind = (kind: Kind) => kind === 'article' || kind === 'promo' || kind === 'opi';
export const entryPath = (id: string) => '/discovery-item?id=' + encodeURIComponent(id);
export const listPath = (id: string) => '/discovery-list?id=' + encodeURIComponent(id);
const fallback: Catalog = { version: 'local', sections: [
  {id:'promo', title:'推荐', kind:'promo', items:[
    {id:'christmas',kind:'promo',title:'你的圣诞登机牌',subtitle:'圣诞礼物',href:'https://gift.readyoufife.com/'},
    {id:'courses',kind:'promo',title:'飞猪 ICAO · 系统备考课程',subtitle:'飞猪 ICAO',href:'/content/courses'},
    {id:'guide',kind:'promo',title:'3 分钟上手「听你五个」',subtitle:'使用指南',href:'https://readyoufife.com/app-guide/index.html'},
  ]},
  {id:'opi',title:'OPI 热点',kind:'opi',source:'hotspots',items:[]},
  {id:'scene-900',title:'900 句场景演绎',kind:'video',items:[]},
  {id:'atc-listening',title:'陆空通话精听',kind:'listen',items:[]},
  {id:'aviation-reading',title:'航空英语精读',kind:'read',items:[]},
  {id:'resources',title:'备考经验分享',kind:'article',source:'resources',items:[]},
] };
const known = new Set(fallback.sections.map(s => s.kind));
const validId = (s: unknown): s is string => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(s);

export function assetUrl(value?: string) {
  if (typeof value !== 'string' || !value || /[\s\\]/.test(value)) return undefined;
  if (value.startsWith('/v1/discovery/assets/')) return (getApiBaseUrl() ?? '') + value;
  const base=getApiBaseUrl();
  if (base && value.startsWith(base+'/v1/discovery/assets/')) return value;
  if (/^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(value)) return value;
  return undefined;
}

// Allow public summaries only. Signed media, article bodies and unknown fields
// must not follow a directory into shared storage, including from older builds.
function publicText(value: unknown) {
  if (typeof value !== 'string' || /[?&#](?:[^&#=]*(?:signature|token|credential)|expires|auth|sig|key)=/i.test(value)) return undefined;
  return value;
}

export function parseCatalog(data: Catalog): Catalog {
  if (!data || !Array.isArray(data.sections) || !publicText(data.version)) throw new Error('invalid_catalog');
  if (!data.sections.length && data.version === '0') return fallback;
  const ids = new Set<string>();
  const sections: Section[] = [];
  for (const section of data.sections) {
    if (!known.has(section.kind)) continue;
    if (!publicText(section.title) || !validId(section.id) || !Array.isArray(section.items) || ids.has(section.id)) throw new Error('bad_section');
    ids.add(section.id);
    const items: Resource[] = [];
    for (const item of section.items) {
      const {kind,id,title,duration} = item;
      if (kind !== section.kind || !validId(id) || !publicText(title) || ids.has('item:' + id)) throw new Error('bad_item');
      ids.add('item:' + id);
      const href = guestKind(kind) ? publicText(item.href) : undefined;
      items.push({
        kind,id,title,subtitle:publicText(item.subtitle),intro:publicText(item.intro),source:publicText(item.source),
        duration:typeof duration==='number' && Number.isFinite(duration) && duration>=0 ? duration : undefined,
        href:href==='/content/courses' ? href : assetUrl(href),
        package:kind==='promo' ? assetUrl(publicText(item.package)) : undefined,
        cover:assetUrl(publicText(item.cover)),
      });
    }
    const source = section.source==='hotspots' || section.source==='resources' ? section.source : undefined;
    sections.push({id:section.id,title:section.title,kind:section.kind,source,items});
  }
  if (data.sections.length && !sections.length) throw new Error('unsupported_catalog');
  return {version:data.version,sections};
}

// The platform client bounds fetch, but reading a stalled JSON body (or waiting
// for authentication) can outlive that timeout. Cover the entire operation.
async function readWithTimeout<T>(timeoutMs:number, read:(signal:AbortSignal)=>Promise<T>, signal?:AbortSignal) {
  if (signal?.aborted) throw new Error('request_aborted');
  const controller = new AbortController();
  let cancel!: (error:Error)=>void;
  const interrupted = new Promise<never>((_,reject)=>{cancel=reject;});
  const stop = (message:string) => { cancel(new Error(message)); controller.abort(); };
  const abort = () => stop('request_aborted');
  signal?.addEventListener('abort',abort,{once:true});
  const timer = setTimeout(()=>stop('discovery_timeout'),timeoutMs);
  try {
    return await Promise.race([read(controller.signal),interrupted]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',abort);
  }
}

const listeners = new Set<() => void>();
export const subscribeDiscoveryCatalog = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
let snapshot = { catalog: fallback, failed:false, loaded:false };
export const getDiscoverySnapshot = () => snapshot;
let readingCache = false;
let lastFetch = 0;
let requested = 0;
let applied = 0;
let request: Promise<void> | undefined;
// Keep the shipped, API-scoped cache key so upgrades work on first offline use.
function directoryKey() {
  const base=getApiBaseUrl();
  return base ? 'icao.discovery.directory.1.' + base : undefined;
}

function update(catalog: Catalog, failed: boolean, loaded: boolean) {
  const same = snapshot.catalog.version === catalog.version;
  if (same && snapshot.failed === failed && snapshot.loaded === loaded) return;
  snapshot = {catalog:same ? snapshot.catalog : catalog,failed,loaded};
  for (const notify of listeners) notify();
}

async function readCachedDirectory() {
  if (readingCache || applied || snapshot.catalog !== fallback) return;
  const key = directoryKey();
  if(!key)return;
  readingCache = true;
  try {
    const raw = await Storage.getItem(key);
    if (raw && !applied && key===directoryKey()) {
      // Offline item checks must not treat a cached list as live proof of
      // withdrawal. It is browseable while the network verdict is pending.
      update(parseCatalog(JSON.parse(raw)),snapshot.failed,snapshot.loaded);
    }
  } catch { /* A broken local cache must not prevent a remote refresh. */ }
  finally { readingCache = false; }
}

async function fetchDirectory(signal?:AbortSignal) {
  const key = directoryKey();
  const ticket = ++requested;
  const raw = await readWithTimeout(8000, requestSignal =>
    apiRequest<Catalog>('/v1/discovery',{signal:requestSignal,cache:'no-store'}),signal);
  if (key!==directoryKey() || signal?.aborted) throw new Error('request_aborted');
  const fresh = parseCatalog(raw);
  // A forced download check can overtake the automatic focus refresh.
  if (ticket < applied) return snapshot.catalog;
  applied = ticket;
  lastFetch = Date.now();
  const changed = fresh.version !== snapshot.catalog.version;
  update(fresh,false,true);
  // Newer clients may understand more sections. Keep the complete disk copy
  // if this client only knows how to display part of the current release.
  if (key && changed && raw.sections.length===fresh.sections.length) {
    void Storage.setItem(key,JSON.stringify(fresh)).catch(()=>undefined);
  }
  return snapshot.catalog;
}

/** Downloads need a live publication and must never silently use the fallback. */
export async function getFreshDiscoveryCatalog(signal?:AbortSignal):Promise<Catalog> {
  const result = await fetchDirectory(signal);
  if (result === fallback) throw new Error('discovery_not_published');
  return result;
}

export function refreshDiscovery() {
  if (request) return request;
  void readCachedDirectory();
  const ticket = requested + 1;
  request = fetchDirectory().then(()=>undefined,()=>{
    if (ticket >= applied) update(snapshot.catalog,true,true);
  }).finally(()=>{request=undefined;});
  return request;
}

export function useDiscoveryCatalog() {
  const value = useSyncExternalStore(subscribeDiscoveryCatalog,getDiscoverySnapshot,getDiscoverySnapshot);
  const [refreshing, setRefreshing] = useState(false);
  useFocusEffect(useCallback(() => {
    // Suppress only the burst of focus events while pushing list/detail routes.
    // Foreground events and pull-to-refresh always revalidate.
    if (!lastFetch || Date.now()-lastFetch>=1500) void refreshDiscovery();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void refreshDiscovery(); });
    return () => sub.remove();
  }, []));
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try { await refreshDiscovery(); } finally { setRefreshing(false); }
  },[]);
  return { ...value, refreshing, refresh };
}

type ResourceOptions = {forceRefresh?:boolean;signal?:AbortSignal};
type InFlight = {token?:string;request:Promise<Detail>;controller:AbortController;readers:number};
const pending = new Map<string, InFlight>();

// Releasing one screen must not cancel an identical request still in use by
// another screen. Downloads always own their own request and cancellation.
function join(flight:InFlight, signal?:AbortSignal) {
  flight.readers++;
  if (!signal) return flight.request;
  return new Promise<Detail>((resolve,reject)=>{
    const abort=()=>{
      if (--flight.readers===0) flight.controller.abort();
      reject(new Error('request_aborted'));
    };
    signal.addEventListener('abort',abort,{once:true});
    void flight.request.then(
      item=>{signal.removeEventListener('abort',abort);resolve(item);},
      error=>{signal.removeEventListener('abort',abort);reject(error);},
    );
  });
}

export async function loadResource(id:string, {forceRefresh=false,signal}:ResourceOptions={}):Promise<Detail> {
  if (!validId(id)) throw new Error('invalid_item');
  if (signal?.aborted) throw new Error('request_aborted');
  const base = getApiBaseUrl();
  const owner = getNativeCommerceEnvironmentState();
  const active = owner.accountId && owner.status==='active';
  // Guest articles can open before account restoration. Do not incorrectly
  // require a commerce session, or combine requests across a login transition.
  const token = active ? undefined : await readWithTimeout(3000,apiAccessToken,signal);
  if (signal?.aborted) throw new Error('request_aborted');
  const key = JSON.stringify([base,owner.accountId,owner.generation,snapshot.catalog.version,id]);
  const previous = !forceRefresh ? pending.get(key) : undefined;
  if (previous && !previous.controller.signal.aborted && previous.token===token) return join(previous,signal);

  const read = async (requestSignal:AbortSignal) => {
    const path = '/v1/discovery/items/'+id;
    const init = {signal:requestSignal,cache:'no-store'} as const;
    const item = active ? await accountRequest<Detail>(path,init) : await apiRequest<Detail>(path,init);
    if (requestSignal.aborted || base!==getApiBaseUrl() || (!active && token!==await apiAccessToken())) {
      throw new Error('request_aborted');
    }
    if (!item || item.id!==id || !known.has(item.kind)) throw new Error('wrong_item');
    const lines = item.lines?.map(line => ({ ...line, image: typeof line.image === 'string' ? assetUrl(line.image) : undefined }));
    return {...item,media:assetUrl(item.media),cover:assetUrl(item.cover),lines};
  };

  if (forceRefresh) return readWithTimeout(12000,read,signal);
  const controller = new AbortController();
  const operation = readWithTimeout(12000,read,controller.signal);
  const flight = {token,request:operation,controller,readers:0};
  pending.set(key,flight);
  const remove=()=>{if(pending.get(key)===flight)pending.delete(key);};
  void operation.then(remove,remove);
  return join(flight,signal);
}
