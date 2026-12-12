import type { CommunitySummary } from '@icao/contracts/learning-collaboration';
import { createHash } from 'node:crypto';
import { ANNOTATION_PALETTE } from '@icao/contracts/annotation-management';

type Entry = {bankId?:string;cardId?:string;tagIds?:string[];note?:string;highlights?:{blockId:string;wordIndex:number;colorId:string;quote:string;contentFingerprint?:string}[]};
type Document = {entries?:Record<string,Entry>;tagDefinitions?:{id:string;color:string;label?:string}[];highlightDefinitions?:{id:string;color:string}[]};
/** Only anonymous allowed fields leave this projection. Never return raw documents/user IDs. */
export function aggregateCommunity(rows: {userId:string;payload:unknown}[], bankId:string, cardId:string): Omit<CommunitySummary,'enabled'> {
  const tags=new Map<string,Set<string>>(); const labels=new Map<string,Map<string,Set<string>>>(); const marks=new Map<string,{value:CommunitySummary['highlights'][number];users:Set<string>}>();
  const notes:CommunitySummary['notes']=[];
  const tones=new Set<string>(Object.keys(ANNOTATION_PALETTE));
  for(const row of rows){
    const doc=row.payload as Document;
    const entries=Object.values(doc.entries??{}).filter(e=>e.bankId===bankId&&e.cardId===cardId);
    for(const entry of entries){
      for(const tagId of entry.tagIds??[]){const definition=doc.tagDefinitions?.find(d=>d.id===tagId);const color=definition?.color;if(!color||!tones.has(color))continue;
        const set=tags.get(color)??new Set();set.add(row.userId);tags.set(color,set);
        const label=definition?.label?.trim();
        if(label){const group=labels.get(color)??new Map<string,Set<string>>();const people=group.get(label)??new Set<string>();people.add(row.userId);group.set(label,people);labels.set(color,group);}}
      for(const h of entry.highlights??[]){const color=doc.highlightDefinitions?.find(d=>d.id===h.colorId)?.color;if(!color||!tones.has(color))continue;
        const key=JSON.stringify([h.blockId,h.wordIndex,color,h.contentFingerprint,h.quote]);
        const m=marks.get(key)??{value:{blockId:h.blockId,wordIndex:h.wordIndex,color,quote:h.quote,contentFingerprint:h.contentFingerprint??'',count:0},users:new Set<string>()};
        m.users.add(row.userId);marks.set(key,m);}
      if(entry.note?.trim())notes.push({id:createHash('sha256').update(`${bankId}:${cardId}:${row.userId}`).digest('hex').slice(0,24),text:entry.note});
    }
  }
  return {tags:[...tags].map(([color,users])=>({color,count:users.size,labels:[...(labels.get(color)??[])].map(([label,people])=>({label,count:people.size})).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label))})),highlights:[...marks.values()].map(m=>({...m.value,count:m.users.size})),notes};
}
