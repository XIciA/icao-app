import { projectLearningSnapshot, type BankSnapshot } from './snapshot';
import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { and, eq, gt, ne, sql, desc, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { CollaborationQuestion, TeachingDashboard, TeachingItem, TeachingMessage, TeachingProfile } from '@icao/contracts/learning-collaboration';
import { DatabaseService } from '../database/database.service';
import { accounts, resourceObjects, teachingProfiles, teachingLinks, teachingItems, teachingSnapshots, collaborationMedia, communityPreferences, userDocuments, questionBankReleases, userCardStates, learningRecords } from '../database/schema';
import { API_CONFIG, type ApiConfig } from '../config';
import { bankSchema, lessonEnd, lessonSchema, messageSchema, questionSchema } from './collaboration.schemas';
import { aggregateCommunity } from './community';

type Tx = Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0];
const parse=<T>(schema:z.ZodType<T>,body:unknown):T=>{const r=schema.safeParse(body);if(!r.success)throw new BadRequestException('请核对填写内容');return r.data;};
const publicProfile=(p:typeof teachingProfiles.$inferSelect):TeachingProfile=>({userId:p.userId,role:p.role as TeachingProfile['role'],name:p.name,status:p.status as TeachingProfile['status'],inviteCode:p.inviteCode});
const outputItem=(row:typeof teachingItems.$inferSelect | undefined,viewer:string):TeachingItem=>{
  if(!row)throw new NotFoundException();
  const data={...(row.data as TeachingItem['data'])};
  if(row.kind==='lesson'&&viewer===row.studentId){delete data.note;delete data.score;}
  return {...row,kind:row.kind as TeachingItem['kind'],data,createdAt:row.createdAt.toISOString(),updatedAt:row.updatedAt.toISOString()};
};
@Injectable()
export class CollaborationService {
  constructor(private readonly database:DatabaseService,@Inject(API_CONFIG) private readonly config:ApiConfig){}
  async profile(uid:string, role?:string){
    const [p]=await this.database.db.select().from(teachingProfiles).where(eq(teachingProfiles.userId,uid));
    if(!p||p.status!=='approved'||(role&&p.role!==role))throw new ForbiddenException('请先开通对应的飞猪账号');return p;
  }
  async apply(uid:string,body:unknown){
    const v=parse(z.object({role:z.enum(['student','teacher']),name:z.string().trim().min(1).max(40),phone:z.string().trim().regex(/^\+?[0-9 -]{7,20}$/)}).strict(),body);
    const [old]=await this.database.db.select().from(teachingProfiles).where(eq(teachingProfiles.userId,uid));
    if(old){if(old.role!==v.role)throw new ConflictException('此账号已申请其他身份');return publicProfile(old);}
    const [row]=await this.database.db.insert(teachingProfiles).values({userId:uid,...v,status:this.config.teachingAutoApprove?'approved':'pending',inviteCode:randomUUID().replaceAll('-','').slice(0,12).toUpperCase()}).onConflictDoNothing().returning();
    if(!row){const [existing]=await this.database.db.select().from(teachingProfiles).where(eq(teachingProfiles.userId,uid));if(existing?.role===v.role)return publicProfile(existing);throw new ConflictException('此账号已申请其他身份');}return publicProfile(row);
  }
  async link(uid:string,body:unknown){
    await this.profile(uid,'student');const {code}=parse(z.object({code:z.string().trim().min(1).max(40)}).strict(),body);
    const [teacher]=await this.database.db.select().from(teachingProfiles).where(and(eq(teachingProfiles.inviteCode,code.toUpperCase()),eq(teachingProfiles.role,'teacher'),eq(teachingProfiles.status,'approved')));
    if(!teacher||teacher.userId===uid)throw new BadRequestException('请核对老师的关联码');
    await this.database.db.insert(teachingLinks).values({studentId:uid,teacherId:teacher.userId}).onConflictDoNothing();return {linked:true};
  }
  async relation(studentId:string,teacherId:string,shared=false,db=this.database.db as DatabaseService['db']|Tx){
    const [link]=await db.select().from(teachingLinks).where(and(eq(teachingLinks.studentId,studentId),eq(teachingLinks.teacherId,teacherId))).for('update');
    if(!link||(shared&&!link.sharedAt))throw new ForbiddenException(shared?'学生尚未开启学习共享':'尚未关联这位学生');return link;
  }
  async unlink(uid:string,other:string){
    const p=await this.profile(uid);const studentId=p.role==='student'?uid:other;const teacherId=p.role==='teacher'?uid:other;
    await this.database.db.transaction(async tx=>{
      await tx.delete(teachingLinks).where(and(eq(teachingLinks.studentId,studentId),eq(teachingLinks.teacherId,teacherId)));
      await tx.delete(teachingSnapshots).where(and(eq(teachingSnapshots.studentId,studentId),eq(teachingSnapshots.teacherId,teacherId)));
    });return {unlinked:true};
  }
  async dashboard(uid:string):Promise<TeachingDashboard>{
    const [p]=await this.database.db.select().from(teachingProfiles).where(eq(teachingProfiles.userId,uid));
    if(!p||p.status!=='approved')return {profile:p?publicProfile(p):null,relations:[],items:[]};
    const links=await this.database.db.select().from(teachingLinks).where(p.role==='student'?eq(teachingLinks.studentId,uid):eq(teachingLinks.teacherId,uid));
    const ids=links.map(l=>p.role==='student'?l.teacherId:l.studentId);
    const people=ids.length?await this.database.db.select().from(teachingProfiles).where(inArray(teachingProfiles.userId,ids)):[];
    const rows=await this.database.db.select().from(teachingItems).where(p.role==='student'?eq(teachingItems.studentId,uid):eq(teachingItems.teacherId,uid)).orderBy(desc(teachingItems.updatedAt)).limit(500);
    return {profile:publicProfile(p),relations:links.map(l=>({...l,name:people.find(x=>x.userId===(p.role==='student'?l.teacherId:l.studentId))?.name??'飞猪账号',sharedAt:l.sharedAt?.toISOString()??null})),
      items:rows.filter(r=>links.some(l=>l.studentId===r.studentId&&l.teacherId===r.teacherId)||p.role==='student').map(r=>outputItem(r,uid))};
  }
  private async checkMedia(uid:string,ids:string[],db=this.database.db as DatabaseService['db']|Tx){
    if(!ids.length)return;
    const rows=await db.select({id:collaborationMedia.id}).from(collaborationMedia).where(and(eq(collaborationMedia.userId,uid),inArray(collaborationMedia.id,ids)));
    if(new Set(rows.map(r=>r.id)).size!==new Set(ids).size)throw new BadRequestException('录音尚未保存，请重试');
  }
  private async lockAccount(tx:Tx,uid:string){const [owner]=await tx.select({status:accounts.status}).from(accounts).where(eq(accounts.id,uid)).for('update');if(owner?.status!=='active')throw new ForbiddenException('账号不可用');}
  private async resources(tx:Tx,releases:{payload:unknown}[]){
    const paths=new Set<string>();for(const release of releases){const p=release.payload as {categories?:{topics?:{cards?:{audio?:string;image?:string}[]}[]}[]};for(const c of p.categories??[])for(const t of c.topics??[])for(const q of t.cards??[])for(const path of [q.audio,q.image])if(path)paths.add(path);}
    if(!paths.size)return [];return tx.selectDistinctOn([resourceObjects.sourcePath],{sourcePath:resourceObjects.sourcePath,checksum:resourceObjects.checksum}).from(resourceObjects).where(and(inArray(resourceObjects.sourcePath,[...paths]),eq(resourceObjects.status,'ready'))).orderBy(resourceObjects.sourcePath,desc(resourceObjects.createdAt));
  }
  private sourceMedia(q:CollaborationQuestion,source:CollaborationQuestion):CollaborationQuestion{return {...q,audio:source.audio,image:source.image,imageAlt:source.imageAlt,materials:source.materials,resourceChecksums:source.resourceChecksums,learningState:q.learningState??source.learningState};}
  async sync(uid:string,body:unknown){
    await this.profile(uid,'student');
    const {teacherId}=parse(z.object({teacherId:z.string().uuid()}).strict(),body);const requestedAt=new Date();
    const run=()=>this.database.db.transaction(async tx=>{
      await this.lockAccount(tx,uid);
      await this.relation(uid,teacherId,false,tx);
      // All sources are read from one repeatable database snapshot after serializing this relationship.
      const releases=await tx.select().from(questionBankReleases).where(eq(questionBankReleases.active,true));
      const states=await tx.select().from(userCardStates).where(eq(userCardStates.userId,uid));
      const [annotations]=await tx.select().from(userDocuments).where(and(eq(userDocuments.userId,uid),eq(userDocuments.documentKey,'annotations')));
      const records=await tx.select().from(learningRecords).where(eq(learningRecords.userId,uid));
      const media=await tx.select().from(collaborationMedia).where(eq(collaborationMedia.userId,uid));
      const at=new Date();const banks=projectLearningSnapshot({releases,states,annotations:annotations?.payload,records,media,resources:await this.resources(tx,releases)},at.toISOString());
      const newerQuestions=await tx.select().from(teachingSnapshots).where(and(eq(teachingSnapshots.studentId,uid),eq(teachingSnapshots.teacherId,teacherId),ne(teachingSnapshots.cardId,'__bank__'),gt(teachingSnapshots.updatedAt,requestedAt)));
      await tx.delete(teachingSnapshots).where(and(eq(teachingSnapshots.studentId,uid),eq(teachingSnapshots.teacherId,teacherId)));
      for(const bankId of bankSchema.options){const data:BankSnapshot={schemaVersion:1,questions:banks.get(bankId)??[],syncedAt:at.toISOString()};
        await tx.insert(teachingSnapshots).values({studentId:uid,teacherId,bankId,cardId:'__bank__',data,updatedAt:at});}
      if(newerQuestions.length)await tx.insert(teachingSnapshots).values(newerQuestions);
      await tx.update(teachingLinks).set({sharedAt:at}).where(and(eq(teachingLinks.studentId,uid),eq(teachingLinks.teacherId,teacherId)));
      return {syncedAt:at.toISOString(),count:[...banks.values()].reduce((n,q)=>n+q.length,0)};
    },{isolationLevel:'repeatable read'});
    for(let attempt=0;;attempt++){try{return await run();}catch(error){const e=error as {code?:string;cause?:{code?:string}};if(attempt>=2||![e.code,e.cause?.code].includes('40001'))throw error;}}
  }
  private async currentQuestion(tx:Tx,uid:string,bankId:string,cardId:string){
    const releases=await tx.select().from(questionBankReleases).where(and(eq(questionBankReleases.active,true),eq(questionBankReleases.bankId,bankId)));
    const states=await tx.select().from(userCardStates).where(and(eq(userCardStates.userId,uid),eq(userCardStates.bankId,bankId),eq(userCardStates.cardId,cardId)));
    const [annotations]=await tx.select().from(userDocuments).where(and(eq(userDocuments.userId,uid),eq(userDocuments.documentKey,'annotations')));
    const records=await tx.select().from(learningRecords).where(eq(learningRecords.userId,uid));
    const media=await tx.select().from(collaborationMedia).where(and(eq(collaborationMedia.userId,uid),eq(collaborationMedia.bankId,bankId),eq(collaborationMedia.cardId,cardId)));
    const question=projectLearningSnapshot({releases,states,annotations:annotations?.payload,records,media,resources:await this.resources(tx,releases)},new Date().toISOString()).get(bankId)?.find(q=>q.cardId===cardId);
    if(!question)throw new NotFoundException('这道题的内容暂时无法读取');return question;
  }
  private async writeSnapshot(tx:Tx,studentId:string,teacherId:string,q:CollaborationQuestion){
    // Bump the relationship row's MVCC version so a waiting repeatable-read sync retries.
    await tx.update(teachingLinks).set({sharedAt:sql`${teachingLinks.sharedAt}`}).where(and(eq(teachingLinks.studentId,studentId),eq(teachingLinks.teacherId,teacherId)));
    await tx.insert(teachingSnapshots).values({studentId,teacherId,bankId:q.bankId,cardId:q.cardId,data:q}).onConflictDoUpdate({target:[teachingSnapshots.studentId,teachingSnapshots.teacherId,teachingSnapshots.bankId,teachingSnapshots.cardId],set:{data:q,updatedAt:new Date()}});
  }
  async space(uid:string,studentId:string,bankId?:string,offset=0){
    await this.profile(uid,'teacher');const selected=bankId?parse(bankSchema,bankId):undefined;
    if(!Number.isSafeInteger(offset)||offset<0)throw new BadRequestException();
    return this.database.db.transaction(async tx=>{
      const relation=await this.relation(studentId,uid,true,tx);
      const rows=await tx.select().from(teachingSnapshots).where(and(eq(teachingSnapshots.studentId,studentId),eq(teachingSnapshots.teacherId,uid),selected?eq(teachingSnapshots.bankId,selected):undefined));
      const questions=new Map<string,CollaborationQuestion>();
      for(const row of rows.filter(r=>r.cardId==='__bank__'))for(const q of (row.data as BankSnapshot).questions??[])questions.set(`${q.bankId}/${q.cardId}`,q);
      for(const row of rows.filter(r=>r.cardId!=='__bank__'))questions.set(`${row.bankId}/${row.cardId}`,row.data as CollaborationQuestion);
      const all=[...questions.values()];const page=all.slice(offset,offset+100);
      return {syncedAt:relation.sharedAt!.toISOString(),questions:page,total:all.length,nextOffset:offset+page.length<all.length?offset+page.length:null};
    });
  }
  async createQuestion(uid:string,body:unknown){
    await this.profile(uid,'student');
    const v=parse(z.object({id:z.string().uuid(),teacherId:z.string().uuid(),question:questionSchema,message:messageSchema}).strict(),body);
    return this.database.db.transaction(async tx=>{
      await this.lockAccount(tx,uid);await this.checkMedia(uid,[...v.message.mediaIds,...v.question.recordingIds],tx);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${v.id}, 0))`);
      await this.relation(uid,v.teacherId,true,tx);
      const [old]=await tx.select().from(teachingItems).where(eq(teachingItems.id,v.id));
      if(old){if(old.studentId!==uid||old.teacherId!==v.teacherId||old.kind!=='question')throw new ConflictException('请求编号已用于其他内容');return outputItem(old,uid);}
      const question=this.sourceMedia(v.question,await this.currentQuestion(tx,uid,v.question.bankId,v.question.cardId));
      await this.writeSnapshot(tx,uid,v.teacherId,question);
      const message:TeachingMessage={...v.message,by:uid,role:'student',createdAt:new Date().toISOString()};delete (message as TeachingMessage&{question?:unknown}).question;
      const [row]=await tx.insert(teachingItems).values({id:v.id,studentId:uid,teacherId:v.teacherId,kind:'question',title:v.question.title,status:'pending',data:{question,messages:[message]}}).returning();return outputItem(row,uid);
    });
  }
  async message(uid:string,id:string,body:unknown){
    const p=await this.profile(uid);const v=parse(messageSchema,body);
    return this.database.db.transaction(async tx=>{
      await this.lockAccount(tx,uid);await this.checkMedia(uid,[...v.mediaIds,...v.question?.recordingIds??[]],tx);
      const [row]=await tx.select().from(teachingItems).where(eq(teachingItems.id,id)).for('update');
      if(!row||![row.studentId,row.teacherId].includes(uid))throw new NotFoundException();
      await this.relation(row.studentId,row.teacherId,false,tx);
      if(row.kind==='lesson')throw new BadRequestException();
      const data=row.data as TeachingItem['data'];if(data.messages?.some(m=>m.id===v.id))return outputItem(row,uid);
      if(p.role==='student'&&row.kind==='question'){
        if(!data.question)throw new BadRequestException('题目不存在');
        if(v.question&&(v.question.cardId!==data.question.cardId||v.question.bankId!==data.question.bankId))throw new BadRequestException('请更新本题学习状态');
        const source=await this.currentQuestion(tx,uid,data.question.bankId,data.question.cardId);const question=v.question?this.sourceMedia(v.question,source):source;
        data.question=question;await this.writeSnapshot(tx,uid,row.teacherId,question);
      }
      const message:TeachingMessage={id:v.id,by:uid,role:p.role as TeachingMessage['role'],text:v.text,mediaIds:v.mediaIds,createdAt:new Date().toISOString()};
      data.messages=[...data.messages??[],message];
      const [updated]=await tx.update(teachingItems).set({data,status:row.kind==='question'?(p.role==='teacher'?'replied':'pending'):row.status,updatedAt:new Date()}).where(eq(teachingItems.id,id)).returning();return outputItem(updated,uid);
    });
  }
  async lesson(uid:string,body:unknown){
    await this.profile(uid,'teacher');const v=parse(lessonSchema,body);try{lessonEnd(v);}catch(e){throw new BadRequestException((e as Error).message);}
    await this.relation(v.studentId,uid);
    const {id,studentId,...data}=v;
    const [row]=await this.database.db.insert(teachingItems).values({id,studentId,teacherId:uid,kind:'lesson',title:`第 ${v.number} 课时`,status:'completed',data}).onConflictDoNothing().returning();
    if(!row)throw new ConflictException('课程单已提交，请刷新');return outputItem(row,uid);
  }
  async homework(uid:string,body:unknown){
    await this.profile(uid,'teacher');const v=parse(z.object({id:z.string().uuid(),studentId:z.string().uuid(),title:z.string().trim().min(1).max(200),tasks:z.array(z.string().trim().min(1).max(20000)).min(1).max(30)}).strict(),body);
    await this.relation(v.studentId,uid);
    const [row]=await this.database.db.insert(teachingItems).values({id:v.id,studentId:v.studentId,teacherId:uid,kind:'homework',title:v.title,status:'pending',data:{tasks:v.tasks.map(text=>({id:randomUUID(),text,submissions:[]})),messages:[]}}).onConflictDoNothing().returning();
    if(!row)throw new ConflictException('作业已发布，请刷新');return outputItem(row,uid);
  }
  async submitTask(uid:string,id:string,taskId:string,body:unknown){
    await this.profile(uid,'student');const v=parse(messageSchema,body);
    return this.database.db.transaction(async tx=>{
      await this.lockAccount(tx,uid);await this.checkMedia(uid,[...v.mediaIds,...v.question?.recordingIds??[]],tx);
      const [row]=await tx.select().from(teachingItems).where(and(eq(teachingItems.id,id),eq(teachingItems.studentId,uid),eq(teachingItems.kind,'homework'))).for('update');
      if(!row)throw new NotFoundException();await this.relation(uid,row.teacherId,false,tx);
      const data=row.data as TeachingItem['data'];const task=data.tasks?.find(t=>t.id===taskId);if(!task)throw new NotFoundException();
      if(task.submissions.some(s=>s.id===v.id))return outputItem(row,uid);
      task.submissions.push({id:v.id,by:uid,role:'student',text:v.text,mediaIds:v.mediaIds,createdAt:new Date().toISOString()});
      const [updated]=await tx.update(teachingItems).set({data,status:data.tasks!.every(t=>t.submissions.length)?'submitted':'pending',updatedAt:new Date()}).where(eq(teachingItems.id,id)).returning();return outputItem(updated,uid);
    });
  }
  async community(uid:string,bankId:string,cardId:string){
    parse(bankSchema,bankId);
    const entries=sql`case when jsonb_typeof(${userDocuments.payload}->'entries')='object' then ${userDocuments.payload}->'entries' else '{}'::jsonb end`;
    // Project one question inside PostgreSQL: large personal annotation histories never cross into Node here.
    const payload=sql<unknown>`jsonb_build_object(
      'tagDefinitions',coalesce(${userDocuments.payload}->'tagDefinitions','[]'::jsonb),
      'highlightDefinitions',coalesce(${userDocuments.payload}->'highlightDefinitions','[]'::jsonb),
      'entries',coalesce((select jsonb_object_agg(e.key,e.value) from jsonb_each(${entries}) e where e.value->>'bankId'=${bankId} and e.value->>'cardId'=${cardId}),'{}'::jsonb))`;
    const rows=await this.database.db.select({userId:userDocuments.userId,payload}).from(userDocuments).where(and(eq(userDocuments.documentKey,'annotations'),
      sql`exists (select 1 from jsonb_each(${entries}) e where e.value->>'bankId'=${bankId} and e.value->>'cardId'=${cardId})`,
      sql`not exists(select 1 from community_preferences p where p.user_id=${userDocuments.userId} and p.bank_id=${bankId} and p.card_id=${cardId} and not p.enabled)`));
    const [preference]=await this.database.db.select().from(communityPreferences).where(and(eq(communityPreferences.userId,uid),eq(communityPreferences.bankId,bankId),eq(communityPreferences.cardId,cardId)));
    return {...aggregateCommunity(rows,bankId,cardId),enabled:preference?.enabled??true};
  }
  async sharePreference(uid:string,body:unknown){
    const v=parse(z.object({bankId:bankSchema,cardId:z.string().min(1).max(240),enabled:z.boolean()}).strict(),body);
    await this.database.db.insert(communityPreferences).values({userId:uid,...v}).onConflictDoUpdate({target:[communityPreferences.userId,communityPreferences.bankId,communityPreferences.cardId],set:{enabled:v.enabled,updatedAt:new Date()}});return {enabled:v.enabled};
  }
  async bulkPreference(uid:string,body:unknown){
    const {enabled}=parse(z.object({enabled:z.boolean()}).strict(),body);
    // Snapshot the published catalogue at operation time, including unvisited cards.
    const releases=await this.database.db.select().from(questionBankReleases).where(eq(questionBankReleases.active,true));
    const keys=new Map<string,{bankId:string;cardId:string}>();
    for(const r of releases){if(!bankSchema.safeParse(r.bankId).success)continue;const p=r.payload as {categories?:{topics?:{cards?:{id:string;retired?:boolean}[]}[]}[]};for(const c of p.categories??[])for(const t of c.topics??[])for(const card of t.cards??[])if(!card.retired)keys.set(`${r.bankId}:${card.id}`,{bankId:r.bankId,cardId:card.id});}
    await this.database.db.transaction(async tx=>{const list=[...keys.values()];for(let i=0;i<list.length;i+=500)await tx.insert(communityPreferences).values(list.slice(i,i+500).map(k=>({...k,userId:uid,enabled}))).onConflictDoUpdate({target:[communityPreferences.userId,communityPreferences.bankId,communityPreferences.cardId],set:{enabled,updatedAt:new Date()}});});
    return {updated:keys.size,enabled};
  }
}
