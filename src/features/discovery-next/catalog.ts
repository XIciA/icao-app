import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { apiRequest, getApiBaseUrl } from '@/platform/api-client';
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
const validId = (s: unknown): s is string => typeof s === 'string' && /^[a-z0-9-]{1,64}$/.test(s);
export function assetUrl(value?: string) {
  if (!value) return undefined;
  if (value.startsWith('/v1/discovery/')) return (getApiBaseUrl() ?? '') + value;
  if (/^https:\/\//i.test(value)) return value;
  return undefined;
}
export function parseCatalog(data: Catalog): Catalog {
  if (!data || !Array.isArray(data.sections) || typeof data.version !== 'string') throw new Error('invalid_catalog');
  if (!data.sections.length && data.version === '0') return fallback;
  const ids = new Set<string>();
  const sections: Section[] = [];
  for (const section of data.sections) {
    if (!known.has(section.kind)) continue;
    if (!section.title || !validId(section.id) || !Array.isArray(section.items) || ids.has(section.id)) throw new Error('bad_section');
    ids.add(section.id);
    const items: Resource[] = [];
    for (const item of section.items) {
      const {kind,id,title,subtitle,intro,source,duration,href,cover} = item;
      if (kind !== section.kind || !validId(id) || !title || ids.has('item:' + id)) throw new Error('bad_item');
      ids.add('item:' + id);
      // Never persist protected bodies, signed audio URLs or tokens with the public index.
      items.push({kind,id,title,subtitle,intro,source,duration,href,package:assetUrl(item.package),cover: assetUrl(cover)});
    }
    sections.push({id:section.id,title:section.title,kind:section.kind,source:section.source,items});
  }
  return {version:data.version,sections};
}
const listeners = new Set<() => void>();
let snapshot = { catalog: fallback, failed:false, loaded:false };
let request: Promise<void> | undefined;
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function update(catalog: Catalog, failed: boolean, loaded: boolean) {
  if (snapshot.catalog.version === catalog.version && snapshot.failed === failed && snapshot.loaded === loaded) return;
  snapshot = {catalog,failed,loaded};
  for (const notify of listeners) notify();
}
export function refreshDiscovery() {
  if (request) return request;
  request = (async () => {
    const key = 'icao.discovery.directory.1.' + getApiBaseUrl();
    if (!snapshot.loaded && snapshot.catalog === fallback) {
      try {
        const cache = await Storage.getItem(key);
        if (cache) update(parseCatalog(JSON.parse(cache)),false,false);
      } catch { /* An unreadable cache must not block the remote list. */ }
    }
    try {
      const raw = await apiRequest<Catalog>('/v1/discovery');
      const fresh = parseCatalog(raw);
      const changed = fresh.version !== snapshot.catalog.version;
      update(fresh,false,true);
      if (changed) void Storage.setItem(key,JSON.stringify(fresh)).catch(() => undefined);
    } catch { update(snapshot.catalog,true,true); }
  })().finally(() => { request=undefined; });
  return request;
}
export function useDiscoveryCatalog() {
  const value = useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
  const [refreshing, setRefreshing] = useState(false);
  useFocusEffect(useCallback(() => {
    void refreshDiscovery();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void refreshDiscovery(); });
    return () => sub.remove();
  }, []));
  return { ...value, refreshing, refresh: async () => {
    setRefreshing(true);
    try { await refreshDiscovery(); } finally { setRefreshing(false); }
  }};
}

export async function loadResource(id: string) {
  if (!validId(id)) throw new Error('invalid_item');
  const item = await apiRequest<Detail>('/v1/discovery/items/'+id);
  if (item.id !== id || !known.has(item.kind)) throw new Error('wrong_item');
  const lines = item.lines?.map(line => ({ ...line, image: typeof line.image === 'string' ? assetUrl(line.image) : undefined }));
  return {...item,media:assetUrl(item.media),cover:assetUrl(item.cover),lines};
}
