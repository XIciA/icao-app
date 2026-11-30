import type { CollaborationQuestion } from '@icao/contracts/learning-collaboration';
import { ANNOTATION_PALETTE } from '@icao/contracts/annotation-management';
type Obj = Record<string, unknown>;
const obj=(v:unknown):Obj=>v&&typeof v==='object'&&!Array.isArray(v)?v as Obj:{};
const arr=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'):[];
const text=(v:unknown)=>typeof v==='string'?v:'';
export type SnapshotSources={releases:{bankId:string;payload:unknown}[];states:{bankId:string;cardId:string;state:unknown;updatedAt:Date|string}[];annotations:unknown;records:{payload:unknown;updatedAt:Date|string}[];resources?:{sourcePath:string;checksum:string}[];media:{id:string;bankId:string|null;cardId:string|null}[]};
/** Materializes an immutable teacher view from server-owned content and synced user state. */
export function projectLearningSnapshot(source:SnapshotSources,at:string):Map<string,CollaborationQuestion[]>{
 const doc=obj(source.annotations), entries=new Map<string,Obj>();
 for(const e of Object.values(obj(doc.entries))){const value=obj(e);entries.set(`${value.bankId}/${value.cardId}`,value);}
 const states=new Map(source.states.map(s=>[`${s.bankId}/${s.cardId}`,s]));
 const answers=new Map<string,{text:string;at:number}>();
 for(const record of source.records){const p=obj(record.payload);if(p.deleted)continue;
  for(const field of ['studyReview','vercelStudyReview','vercelListeningReview']){const r=obj(p[field]);for(const item of arr(r.items)){const card=obj(item.card),dataset=obj(item.dataset);const value=obj(r.answers)[text(item.id)];const key=`${dataset.id??p.bankId}/${card.id??item.id}`;
   if(typeof value==='string'&&(!answers.has(key)||Date.parse(String(record.updatedAt))>answers.get(key)!.at))answers.set(key,{text:value,at:Date.parse(String(record.updatedAt))});}}
 }
 const media=new Map<string,string[]>();for(const m of source.media){if(!m.bankId||!m.cardId)continue;const key=`${m.bankId}/${m.cardId}`;media.set(key,[...media.get(key)??[],m.id]);}
 const resources=new Map((source.resources??[]).map(r=>[r.sourcePath,r.checksum]));
 const tones=new Set(Object.keys(ANNOTATION_PALETTE));
 const result=new Map<string,CollaborationQuestion[]>();
 for(const release of source.releases){const questions:CollaborationQuestion[]=[];const seen=new Set<string>();
  for(const category of arr(obj(release.payload).categories))for(const topic of arr(category.topics))for(const card of arr(topic.cards)){
   if(card.retired||seen.has(text(card.id)))continue;seen.add(text(card.id));const key=`${release.bankId}/${card.id}`,entry=entries.get(key)??{},state=obj(states.get(key)?.state);
   const tags=arr(doc.tagDefinitions).filter(d=>Array.isArray(entry.tagIds)&&entry.tagIds.includes(d.id)&&tones.has(text(d.color))).map(d=>({label:text(d.label),color:text(d.color)}));
   const highlights=arr(entry.highlights).flatMap(h=>{const d=arr(doc.highlightDefinitions).find(d=>d.id===h.colorId&&tones.has(text(d.color)));return d?[{blockId:text(h.blockId),wordIndex:typeof h.wordIndex==='number'?h.wordIndex:0,color:text(d.color),label:text(d.label),quote:text(h.quote),contentFingerprint:text(h.contentFingerprint)}]:[];});
   const paths=[text(card.audio),text(card.image),...arr(topic.cards).filter(c=>c.kind==='image'&&!c.retired).map(c=>text(c.image))].filter(p=>resources.has(p));
   questions.push({resourceChecksums:Object.fromEntries(paths.map(path=>[path,resources.get(path)!])),bankId:release.bankId,categoryId:text(category.id),topicId:text(topic.id),cardId:text(card.id),title:text(card.taskTitle)||text(topic.name),audioText:text(card.audioText),image:typeof card.image==='string'?card.image:undefined,imageAlt:text(card.imageAlt),materials:arr(topic.cards).filter(c=>c.kind==="image"&&!c.retired).map(c=>({image:text(c.image),imageAlt:text(c.imageAlt)})),audioTextZh:text(card.audioTextZh),referenceText:text(card.referenceText),referenceTextZh:text(card.referenceTextZh),audio:typeof card.audio==='string'?card.audio:undefined,choices:Array.isArray(card.choices)?card.choices.filter((v):v is string=>typeof v==='string'):undefined,correctChoiceIndex:typeof card.correctChoiceIndex==='number'?card.correctChoiceIndex:undefined,selectedChoiceIndex:typeof state.selectedChoiceIndex==='number'?state.selectedChoiceIndex:undefined,learningState:{visited:state.visited===true,completed:state.completed===true,recorded:state.recorded===true},answerText:answers.get(key)?.text,note:text(entry.note),tags,highlights,recordingIds:media.get(key)??[],updatedAt:text(entry.updatedAt)||new Date(states.get(key)?.updatedAt??at).toISOString()});
  }result.set(release.bankId,questions);
 }return result;
}
export type BankSnapshot={schemaVersion:1;questions:CollaborationQuestion[];syncedAt:string};
