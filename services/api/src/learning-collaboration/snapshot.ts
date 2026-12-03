import type { CollaborationQuestion, CollaborationStudyCatalog } from '@icao/contracts/learning-collaboration';
import { ANNOTATION_PALETTE } from '@icao/contracts/annotation-management';
type Obj = Record<string, unknown>;
const obj=(v:unknown):Obj=>v&&typeof v==='object'&&!Array.isArray(v)?v as Obj:{};
const arr=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'):[];
const text=(v:unknown)=>typeof v==='string'?v:'';
export type SnapshotSources={releases:{bankId:string;payload:unknown}[];states:{bankId:string;cardId:string;state:unknown;updatedAt:Date|string}[];annotations:unknown;records:{payload:unknown;updatedAt:Date|string}[];resources?:{sourcePath:string;checksum:string}[];media:{id:string;bankId:string|null;cardId:string|null;createdAt?:Date|string}[]};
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
 const media=new Map<string,string[]>();for(const m of [...source.media].sort((a,b)=>(b.createdAt?new Date(b.createdAt).getTime():0)-(a.createdAt?new Date(a.createdAt).getTime():0)||b.id.localeCompare(a.id))){if(!m.bankId||!m.cardId)continue;const key=`${m.bankId}/${m.cardId}`;media.set(key,[...media.get(key)??[],m.id]);}
 const resources=new Map((source.resources??[]).map(r=>[r.sourcePath,r.checksum]));
 const tones=new Set(Object.keys(ANNOTATION_PALETTE));
 const result=new Map<string,CollaborationQuestion[]>();
 for(const release of source.releases){const questions:CollaborationQuestion[]=[];const seen=new Set<string>();
  for(const [categoryIndex,category] of arr(obj(release.payload).categories).entries())for(const [topicIndex,topic] of arr(category.topics).entries())for(const [cardIndex,card] of arr(topic.cards).entries()){
   if(card.retired||seen.has(text(card.id)))continue;seen.add(text(card.id));const key=`${release.bankId}/${card.id}`,entry=entries.get(key)??{},state=obj(states.get(key)?.state);
   const tags=arr(doc.tagDefinitions).filter(d=>Array.isArray(entry.tagIds)&&entry.tagIds.includes(d.id)&&tones.has(text(d.color))).map(d=>({label:text(d.label),color:text(d.color)}));
   const highlights=arr(entry.highlights).flatMap(h=>{const d=arr(doc.highlightDefinitions).find(d=>d.id===h.colorId&&tones.has(text(d.color)));return d?[{blockId:text(h.blockId),wordIndex:typeof h.wordIndex==='number'?h.wordIndex:0,color:text(d.color),label:text(d.label),quote:text(h.quote),contentFingerprint:text(h.contentFingerprint)}]:[];});
   const paths=[text(card.audio),text(card.image),...arr(topic.cards).filter(c=>c.kind==='image'&&!c.retired).map(c=>text(c.image))].filter(p=>resources.has(p));
   questions.push({sourceCard:structuredClone(card),sourceLocation:{categoryName:text(category.name),categoryNameEn:typeof category.nameEn==='string'?category.nameEn:undefined,topicName:text(topic.name),topicNameEn:typeof topic.nameEn==='string'?topic.nameEn:undefined,categoryIndex,topicIndex,cardIndex},resourceChecksums:Object.fromEntries(paths.map(path=>[path,resources.get(path)!])),bankId:release.bankId,categoryId:text(category.id),topicId:text(topic.id),cardId:text(card.id),title:text(card.taskTitle)||text(topic.name),audioText:text(card.audioText),image:typeof card.image==='string'?card.image:undefined,imageAlt:text(card.imageAlt),materials:arr(topic.cards).filter(c=>c.kind==="image"&&!c.retired).map(c=>({image:text(c.image),imageAlt:text(c.imageAlt)})),audioTextZh:text(card.audioTextZh),referenceText:text(card.referenceText),referenceTextZh:text(card.referenceTextZh),audio:typeof card.audio==='string'?card.audio:undefined,choices:Array.isArray(card.choices)?card.choices.filter((v):v is string=>typeof v==='string'):undefined,correctChoiceIndex:typeof card.correctChoiceIndex==='number'?card.correctChoiceIndex:undefined,selectedChoiceIndex:typeof state.selectedChoiceIndex==='number'?state.selectedChoiceIndex:undefined,learningState:{visited:state.visited===true,completed:state.completed===true,recorded:state.recorded===true},answerText:answers.get(key)?.text,note:text(entry.note),tags,highlights,recordingIds:media.get(key)??[],updatedAt:text(entry.updatedAt)||new Date(states.get(key)?.updatedAt??at).toISOString()});
  }result.set(release.bankId,questions);
 }return result;
}
export type SnapshotDirectory = Record<string, unknown> & { id: string; categories: (Record<string, unknown> & { id: string; topics: (Record<string, unknown> & { id: string; cards: unknown[] })[] })[] };
export type BankSnapshot={schemaVersion:1;questions:CollaborationQuestion[];syncedAt:string;dataset?:SnapshotDirectory};

/** Keep the release's presentation metadata, but load private question bodies by topic. */
export function snapshotDirectory(bankId:string,payload:unknown,questions:CollaborationQuestion[]):SnapshotDirectory {
 const source=obj(payload), categoryIds=[...new Set([...arr(source.categories).map(c=>text(c.id)),...questions.map(q=>q.categoryId)])];
 const categories=categoryIds.flatMap(categoryId=>{
  const original=arr(source.categories).find(c=>c.id===categoryId)??{}, categoryQuestions=questions.filter(q=>q.categoryId===categoryId);
  const topicIds=[...new Set([...arr(original.topics).map(t=>text(t.id)),...categoryQuestions.map(q=>q.topicId)])];
  const topics=topicIds.flatMap(topicId=>{
   const previous=arr(original.topics).find(t=>t.id===topicId)??{}, topicQuestions=categoryQuestions.filter(q=>q.topicId===topicId);
   if(!topicQuestions.length)return [];
   const ids=topicQuestions.map(q=>q.cardId), scope=obj(previous.scopeCardIds), all=new Set(ids);
   const limited=(value:unknown)=>Array.isArray(value)?value.filter((id):id is string=>typeof id==='string'&&all.has(id)):ids;
   const {access:_access,offlineContent:_offline,radioEntries:_radio,...metadata}=previous;void _access;void _offline;void _radio;
   return [{...metadata,id:topicId,name:text(previous.name)||topicQuestions[0]?.sourceLocation?.topicName||topicId,declaredCardCount:ids.length,cards:[],scopeCardIds:{all:ids,selected:limited(scope.selected),crash:limited(scope.crash)}}];
  });
  if(!topics.length)return [];
  return [{...original,id:categoryId,name:text(original.name)||categoryQuestions[0]?.sourceLocation?.categoryName||categoryId,topics,declaredTopicCount:topics.length,declaredCardCount:topics.reduce((n,t)=>n+t.declaredCardCount,0)}];
 });
 const {access:_access,offlineProjection:_offline,...metadata}=source;void _access;void _offline;
 return {...metadata,id:bankId,categories,declaredTopicCount:categories.reduce((n,c)=>n+c.topics.length,0),declaredCardCount:questions.length};
}

/** One overlay rule for the directory and question pages; later explicit question shares win. */
export function snapshotQuestions(rows:{bankId:string;cardId:string;data:unknown}[]):CollaborationQuestion[]{
 const questions=new Map<string,CollaborationQuestion>();
 for(const row of rows.filter(r=>r.cardId==='__bank__'))for(const q of (row.data as BankSnapshot).questions??[])questions.set(`${row.bankId}/${q.cardId}`,q);
 for(const row of rows.filter(r=>r.cardId!=='__bank__'))questions.set(`${row.bankId}/${row.cardId}`,row.data as CollaborationQuestion);
 return [...questions.values()];
}

/** Reorder only IDs already present in the share; never append newer private takes. */
export function orderSharedQuestionRecordings(questions:CollaborationQuestion[],newestFirstIds:string[]):CollaborationQuestion[]{
 const ranks=new Map(newestFirstIds.map((id,index)=>[id,index]));
 return questions.map(q=>({...q,recordingIds:[...q.recordingIds].sort((a,b)=>(ranks.get(a)??Number.MAX_SAFE_INTEGER)-(ranks.get(b)??Number.MAX_SAFE_INTEGER))}));
}

export function snapshotCatalog(rows:{bankId:string;cardId:string;data:unknown}[],syncedAt:string):CollaborationStudyCatalog<SnapshotDirectory>{
 const questions=snapshotQuestions(rows);
 const order=['listening','sentences900','radiotelephony','storytelling','opi'];
 return {syncedAt,banks:order.flatMap(bankId=>{
  const bankQuestions=questions.filter(q=>q.bankId===bankId);if(!bankQuestions.length)return [];
  const bank=rows.find(r=>r.bankId===bankId&&r.cardId==='__bank__')?.data as BankSnapshot|undefined;
  return [{dataset:snapshotDirectory(bankId,bank?.dataset,bankQuestions),metadataComplete:Boolean(bank?.dataset),progress:Object.fromEntries(bankQuestions.map(q=>[q.cardId,q.learningState??{visited:false,completed:false,recorded:false}]))}];
 })};
}
