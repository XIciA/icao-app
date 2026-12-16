import { addStudentProgress, goalSchema, syncTraining, trainingSharing } from './training';
import { isTeachingContact, directTeachingQuestionTitle, teachingHomeworkStatus } from '@icao/contracts/learning-collaboration';
import { notifyTeachingRecipient, type TeachingItemData } from './teaching-attention';
import { TeachingRecordsService, teachingItemView, nextTeachingEventTime } from './teaching-records.service';
import { projectLearningSnapshot, snapshotDirectory, snapshotQuestions, snapshotCatalog, orderSharedQuestionRecordings, type BankSnapshot } from './snapshot';
import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { and, eq, gt, ne, sql, desc, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { CollaborationQuestion, TeachingDashboard, TeachingItem, TeachingMessage, TeachingProfile, TeachingHomeworkTemplate } from '@icao/contracts/learning-collaboration';
import { DatabaseService } from '../database/database.service';
import { accounts, resourceObjects, teachingProfiles, teachingLinks, teachingItems, teachingSnapshots, teachingHomeworkTemplates, collaborationMedia, communityPreferences, userDocuments, questionBankReleases, userCardStates, learningRecords } from '../database/schema';
import { API_CONFIG, type ApiConfig } from '../config';
import { teachingAccessEnabled, bankSchema, lessonEnd, lessonSchema, messageSchema, questionSchema } from './collaboration.schemas';
import { aggregateCommunity } from './community';

type Tx = Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0];
const parse=<T>(schema:z.ZodType<T>,body:unknown):T=>{const r=schema.safeParse(body);if(!r.success)throw new BadRequestException('请核对填写内容');return r.data;};
const homeworkContent = z.object({title:z.string().trim().min(1).max(200),tasks:z.array(z.string().trim().min(1).max(20000)).min(1).max(30)});
const templateView = (row:typeof teachingHomeworkTemplates.$inferSelect):TeachingHomeworkTemplate => ({id:row.id,title:row.title,tasks:row.tasks,updatedAt:row.updatedAt.toISOString()});
const publicProfile=(p:typeof teachingProfiles.$inferSelect):TeachingProfile=>({accessSuspended:(p.dossier as {accessSuspended?:boolean}).accessSuspended===true,userId:p.userId,role:p.role as TeachingProfile['role'],name:p.name,status:p.status as TeachingProfile['status'],inviteCode:'',phone:p.phone,applicationNote:p.applicationNote,rejectionReason:p.rejectionReason,reviewReply:(p.dossier as {reviewReply?:string}).reviewReply});
const outputItem=(row:typeof teachingItems.$inferSelect | undefined,viewer:string):TeachingItem=>{
  if(!row)throw new NotFoundException();
  return teachingItemView(row,viewer===row.studentId);
};
@Injectable()
export class CollaborationService {
  constructor(private readonly records:TeachingRecordsService,private readonly database:DatabaseService,@Inject(API_CONFIG) private readonly config:ApiConfig){}
  async profile(uid:string, role?:string, db=this.database.db as DatabaseService['db']|Tx){
    const [p]=await db.select().from(teachingProfiles).where(eq(teachingProfiles.userId,uid)).for('share');
    if(!teachingAccessEnabled(p)||(role&&p.role!==role))throw new ForbiddenException('请先开通对应的飞猪账号');return p;
  }
  async apply(uid:string,body:unknown){
    const v=parse(z.object({role:z.enum(['student','teacher']),name:z.string().trim().min(1).max(40),phone:z.string().trim().refine(isTeachingContact),applicationNote:z.string().trim().max(2000).default('')}).strict(),body);
    const [old]=await this.database.db.select().from(teachingProfiles).where(eq(teachingProfiles.userId,uid));
    if(old && (old.dossier as {accessSuspended?:boolean}).accessSuspended) throw new ForbiddenException('教学权限已暂停，请联系管理员恢复；已有学习记录保留');
    if(old){if(old.role!==v.role)throw new ConflictException('此账号已申请其他身份');if(old.status==='rejected'){const [updated]=await this.database.db.update(teachingProfiles).set({...v,status:'pending',rejectionReason:''}).where(and(eq(teachingProfiles.userId,uid),eq(teachingProfiles.status,'rejected'))).returning();if(!updated)throw new ConflictException('申请已更新，请刷新');return publicProfile(updated);}return publicProfile(old);}
    const [row]=await this.database.db.insert(teachingProfiles).values({userId:uid,...v,status:'pending',inviteCode:randomUUID().replaceAll('-','').slice(0,12).toUpperCase()}).onConflictDoNothing().returning();
    if(!row){const [existing]=await this.database.db.select().from(teachingProfiles).where(eq(teachingProfiles.userId,uid));if(existing?.role===v.role)return publicProfile(existing);throw new ConflictException('此账号已申请其他身份');}return publicProfile(row);
  }
  async link(_uid:string,_body:unknown){void _uid;void _body;throw new ForbiddenException('授课教师由管理员分配');}
  async relation(studentId:string,teacherId:string,shared=false,db=this.database.db as DatabaseService['db']|Tx){
    const [link]=await db.select().from(teachingLinks).where(and(eq(teachingLinks.studentId,studentId),eq(teachingLinks.teacherId,teacherId))).for('update');
    if(!link||(shared&&!link.sharedAt))throw new ForbiddenException(shared?'学生尚未开启学习共享':'尚未关联这位学生');return link;
  }
  async unlink(_uid:string,_other:string){void _uid;void _other;throw new ForbiddenException('师生关系由管理员维护');}
  async dashboard(uid:string):Promise<TeachingDashboard>{
    const [p]=await this.database.db.select().from(teachingProfiles).where(eq(teachingProfiles.userId,uid));
    if(!teachingAccessEnabled(p))return {profile:p?publicProfile(p):null,relations:[],items:[]};
    const links=await this.database.db.select().from(teachingLinks).where(p.role==='student'?eq(teachingLinks.studentId,uid):eq(teachingLinks.teacherId,uid));
    const ids=links.map(l=>p.role==='student'?l.teacherId:l.studentId);
    const people=ids.length?await this.database.db.select().from(teachingProfiles).where(inArray(teachingProfiles.userId,ids)):[];
    const owner=p.role==='student'?eq(teachingItems.studentId,uid):eq(teachingItems.teacherId,uid);
    // Course history must not disappear when newer homework/questions fill the dashboard.
    const [lessons, recent, unread]=await Promise.all([
      this.database.db.select().from(teachingItems).where(and(owner,eq(teachingItems.kind,'lesson'))).orderBy(desc(teachingItems.createdAt)),
      this.database.db.select().from(teachingItems).where(and(owner,ne(teachingItems.kind,'lesson'))).orderBy(desc(teachingItems.updatedAt)).limit(500),
      this.database.db.select().from(teachingItems).where(and(owner,ne(teachingItems.kind,'lesson'),ne(teachingItems.status,'void'),sql`coalesce((${teachingItems.data}->'attention'->${p.role}->>'version')::bigint,0) > coalesce((${teachingItems.data}->'attention'->${p.role}->>'readVersion')::bigint,0)`)),
    ]);
    const rows=[...new Map([...lessons,...recent,...unread].map(row=>[row.id,row])).values()];
    const items=rows.filter(r=>links.some(l=>l.studentId===r.studentId&&l.teacherId===r.teacherId)||p.role==='student').map(r=>outputItem(r,uid));
    if (p.role==='student') await addStudentProgress(this.database.db,uid,items);
    return {profile:publicProfile(p),dossiers:await this.records.dossiers(uid,p.role),relations:links.map(l=>({...l,name:people.find(x=>x.userId===(p.role==='student'?l.teacherId:l.studentId))?.name??'飞猪账号',sharedAt:l.sharedAt?.toISOString()??null})),
      items};
  }
  private async checkMedia(uid:string,ids:string[],db=this.database.db as DatabaseService['db']|Tx){
    if(!ids.length)return;
    const rows=await db.select({id:collaborationMedia.id}).from(collaborationMedia).where(and(
      eq(collaborationMedia.userId,uid),inArray(collaborationMedia.id,ids),
      sql`${collaborationMedia.bankId} is distinct from 'voice-practice'`,
    ));
    if(new Set(rows.map(r=>r.id)).size!==new Set(ids).size)throw new BadRequestException('录音尚未保存，请重试');
  }
  private async lockAccount(tx:Tx,uid:string){const [owner]=await tx.select({status:accounts.status}).from(accounts).where(eq(accounts.id,uid)).for('update');if(owner?.status!=='active')throw new ForbiddenException('账号不可用');}
  private async resources(tx:Tx,releases:{payload:unknown}[]){
    const paths=new Set<string>();for(const release of releases){const p=release.payload as {categories?:{topics?:{cards?:{audio?:string;image?:string}[]}[]}[]};for(const c of p.categories??[])for(const t of c.topics??[])for(const q of t.cards??[])for(const path of [q.audio,q.image])if(path)paths.add(path);}
    if(!paths.size)return [];return tx.selectDistinctOn([resourceObjects.sourcePath],{sourcePath:resourceObjects.sourcePath,checksum:resourceObjects.checksum}).from(resourceObjects).where(and(inArray(resourceObjects.sourcePath,[...paths]),eq(resourceObjects.status,'ready'))).orderBy(resourceObjects.sourcePath,desc(resourceObjects.createdAt));
  }
  private sourceMedia(q:CollaborationQuestion,source:CollaborationQuestion):CollaborationQuestion{return {...source,note:q.note,tags:q.tags,highlights:q.highlights,recordingIds:orderSharedQuestionRecordings([q],source.recordingIds)[0]!.recordingIds,updatedAt:q.updatedAt,answerText:q.answerText,selectedChoiceIndex:q.selectedChoiceIndex,learningState:q.learningState??source.learningState};}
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
      for(const bankId of bankSchema.options){const questions=banks.get(bankId)??[];const data:BankSnapshot={schemaVersion:1,questions,syncedAt:at.toISOString(),dataset:snapshotDirectory(bankId,releases.find(release=>release.bankId===bankId)?.payload,questions)};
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
  async catalog(uid:string,studentId:string){
    await this.profile(uid,'teacher');
    return this.database.db.transaction(async tx=>{
      const relation=await this.relation(studentId,uid,true,tx);
      const rows=await tx.select().from(teachingSnapshots).where(and(eq(teachingSnapshots.studentId,studentId),eq(teachingSnapshots.teacherId,uid)));
      return snapshotCatalog(rows,relation.sharedAt!.toISOString());
    });
  }
  async space(uid:string,studentId:string,bankId?:string,offset=0,categoryId?:string,topicId?:string){
    await this.profile(uid,'teacher');const selected=bankId?parse(bankSchema,bankId):undefined;
    if(!Number.isSafeInteger(offset)||offset<0||[categoryId,topicId].some(id=>id!==undefined&&(!id.length||id.length>240))||(categoryId!==undefined&&!selected)||(topicId!==undefined&&!categoryId))throw new BadRequestException();
    return this.database.db.transaction(async tx=>{
      const relation=await this.relation(studentId,uid,true,tx);
      const rows=await tx.select().from(teachingSnapshots).where(and(eq(teachingSnapshots.studentId,studentId),eq(teachingSnapshots.teacherId,uid),selected?eq(teachingSnapshots.bankId,selected):undefined));
      const all=snapshotQuestions(rows).filter(q=>(!categoryId||q.categoryId===categoryId)&&(!topicId||q.topicId===topicId));const page=all.slice(offset,offset+100);
      const sharedIds=[...new Set(page.flatMap(q=>q.recordingIds))];
      const media=sharedIds.length?await tx.select({id:collaborationMedia.id}).from(collaborationMedia).where(and(eq(collaborationMedia.userId,studentId),inArray(collaborationMedia.id,sharedIds))).orderBy(desc(collaborationMedia.createdAt),desc(collaborationMedia.id)):[];
      return {syncedAt:relation.sharedAt!.toISOString(),questions:orderSharedQuestionRecordings(page,media.map(m=>m.id)),total:all.length,nextOffset:offset+page.length<all.length?offset+page.length:null};
    });
  }
  async createQuestion(uid:string,body:unknown){
    await this.profile(uid,'student');
    const v=parse(z.object({id:z.string().uuid(),teacherId:z.string().uuid(),question:questionSchema.optional(),message:messageSchema}).strict(),body);
    return this.database.db.transaction(async tx=>{
      await this.lockAccount(tx,uid);await this.checkMedia(uid,[...v.message.mediaIds,...v.question?.recordingIds??[]],tx);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${v.id}, 0))`);
      await this.relation(uid,v.teacherId,false,tx);
      const [old]=await tx.select().from(teachingItems).where(eq(teachingItems.id,v.id));
      if(old){if(old.studentId!==uid||old.teacherId!==v.teacherId||old.kind!=='question')throw new ConflictException('请求编号已用于其他内容');return outputItem(old,uid);}
      const question=v.question?this.sourceMedia(v.question,await this.currentQuestion(tx,uid,v.question.bankId,v.question.cardId)):undefined;
      if(question)await this.writeSnapshot(tx,uid,v.teacherId,question);
      const message:TeachingMessage={...v.message,by:uid,role:'student',createdAt:new Date().toISOString()};delete (message as TeachingMessage&{question?:unknown}).question;
      const [row]=await tx.insert(teachingItems).values({id:v.id,studentId:uid,teacherId:v.teacherId,kind:'question',title:v.question?.title??directTeachingQuestionTitle(v.message.text),status:'pending',data:{question,messages:[message],attention:{teacher:{version:1,readVersion:0}}}}).returning();return outputItem(row,uid);
    });
  }
  async message(uid:string,id:string,body:unknown){
    const p=await this.profile(uid);const v=parse(messageSchema,body);
    return this.database.db.transaction(async tx=>{
      await this.lockAccount(tx,uid);await this.checkMedia(uid,[...v.mediaIds,...v.question?.recordingIds??[]],tx);
      const [row]=await tx.select().from(teachingItems).where(eq(teachingItems.id,id)).for('update');
      if(!row||![row.studentId,row.teacherId].includes(uid))throw new NotFoundException();
      await this.relation(row.studentId,row.teacherId,false,tx);
      if(row.status==='void')throw new BadRequestException('记录已作废');
      if(row.kind==='lesson')throw new BadRequestException();
      if(row.kind==='homework' && uid!==row.teacherId)throw new ForbiddenException('只有老师可以发布评语');
      const data=row.data as TeachingItemData;if(data.messages?.some(m=>m.id===v.id))return outputItem(row,uid);
      if(p.role==='student'&&row.kind==='question'&&data.question){
        if(v.question&&(v.question.cardId!==data.question.cardId||v.question.bankId!==data.question.bankId))throw new BadRequestException('请更新本题学习状态');
        const source=await this.currentQuestion(tx,uid,data.question.bankId,data.question.cardId);const question=v.question?this.sourceMedia(v.question,source):source;
        data.question=question;await this.writeSnapshot(tx,uid,row.teacherId,question);
      }
      const eventAt=nextTeachingEventTime(row);
      const message:TeachingMessage={id:v.id,by:uid,role:p.role as TeachingMessage['role'],text:v.text,mediaIds:v.mediaIds,createdAt:eventAt};
      data.messages=[...data.messages??[],message];
      notifyTeachingRecipient(data,uid===row.studentId?'teacher':'student');
      const [updated]=await tx.update(teachingItems).set({data,status:row.kind==='question'?(p.role==='teacher'?'replied':'pending'):teachingHomeworkStatus({status:row.status,data}),updatedAt:new Date(eventAt)}).where(eq(teachingItems.id,id)).returning();return outputItem(updated,uid);
    });
  }
  async markRead(uid:string,id:string,body:unknown){
    const profile=await this.profile(uid);
    const {version}=parse(z.object({version:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)}).strict(),body);
    return this.database.db.transaction(async tx=>{
      const [row]=await tx.select().from(teachingItems).where(eq(teachingItems.id,id)).for('update');
      if(!row||row.kind==='lesson'||![row.studentId,row.teacherId].includes(uid))throw new NotFoundException();
      await this.relation(row.studentId,row.teacherId,false,tx);
      const role=uid===row.studentId?'student':'teacher';
      if(profile.role!==role)throw new ForbiddenException();
      const data=structuredClone(row.data) as TeachingItemData,state=data.attention?.[role];
      if(version>(state?.version??0))throw new BadRequestException('请刷新后重试');
      if(state&&version>state.readVersion){state.readVersion=version;await tx.update(teachingItems).set({data}).where(eq(teachingItems.id,id));}
      return {read:true};
    });
  }
  async lesson(uid:string,body:unknown){
    await this.profile(uid,'teacher');const v=parse(lessonSchema,body);try{lessonEnd(v);}catch(e){throw new BadRequestException((e as Error).message);}
    await this.relation(v.studentId,uid);
    const {id,studentId,...data}=v;
    const [row]=await this.database.db.insert(teachingItems).values({id,studentId,teacherId:uid,kind:'lesson',title:`第 ${v.number} 课时`,status:'completed',data}).onConflictDoNothing().returning();
    if(!row)throw new ConflictException('课程单已提交，请刷新');return outputItem(row,uid);
  }
  syncTraining(uid:string,body:unknown){return syncTraining(this.database.db,uid,body);}
  trainingSharing(uid:string,studentId?:string){return trainingSharing(this.database.db,uid,studentId);}
  setTrainingSharing(uid:string,body:unknown){return trainingSharing(this.database.db,uid,undefined,body);}
  async homework(uid:string,body:{id:string;studentId:string;title:string;tasks:string[];trainings?:(z.infer<typeof goalSchema>|null)[]}):Promise<TeachingItem>;
  async homework(uid:string,body:unknown):Promise<TeachingItem|{items:TeachingItem[]}>;
  async homework(uid:string,body:unknown){
    await this.profile(uid,'teacher');
    const v=parse(homeworkContent.extend({trainings:z.array(goalSchema.nullable()).max(30).optional(),id:z.string().uuid(),dueAt:z.string().datetime().optional(),studentId:z.string().uuid().optional(),studentIds:z.array(z.string().uuid()).min(1).max(100).optional()}).strict().refine(v=>Boolean(v.studentId)!==Boolean(v.studentIds)),body);
    if(v.trainings && v.trainings.length!==v.tasks.length) throw new BadRequestException('请核对专项任务');
    const studentIds=[...new Set(v.studentIds??[v.studentId!])].sort();
    return this.database.db.transaction(async tx=>{
      await this.lockAccount(tx,uid);
      for(const studentId of studentIds)await this.relation(studentId,uid,false,tx);
      const rows=await tx.insert(teachingItems).values(studentIds.map((studentId,index)=>({id:index===0?v.id:randomUUID(),studentId,teacherId:uid,kind:'homework',title:v.title,status:'pending',data:{attention:{student:{version:1,readVersion:0}},tasks:v.tasks.map((text,i)=>({id:randomUUID(),text,...(v.trainings?.[i]?{training:v.trainings[i]}:{}),submissions:[]})),messages:[]}}))).onConflictDoNothing().returning();
      // A repeated request rolls the entire batch back, including its additional students.
      if(rows.length!==studentIds.length)throw new ConflictException('作业已发布，请刷新');
      const items=rows.map(row=>outputItem(row,uid));return v.studentIds?{items}:items[0]!;
    });
  }
  async homeworkTemplates(uid:string){
    await this.profile(uid,'teacher');
    const rows=await this.database.db.select().from(teachingHomeworkTemplates).where(eq(teachingHomeworkTemplates.teacherId,uid)).orderBy(desc(teachingHomeworkTemplates.updatedAt));
    return {templates:rows.map(templateView)};
  }
  async createHomeworkTemplate(uid:string,body:unknown){
    await this.profile(uid,'teacher');const v=parse(homeworkContent.extend({id:z.string().uuid()}).strict(),body);
    const [row]=await this.database.db.insert(teachingHomeworkTemplates).values({...v,teacherId:uid}).onConflictDoNothing().returning();
    if(row)return templateView(row);
    const [old]=await this.database.db.select().from(teachingHomeworkTemplates).where(and(eq(teachingHomeworkTemplates.id,v.id),eq(teachingHomeworkTemplates.teacherId,uid)));
    if(!old||old.title!==v.title||JSON.stringify(old.tasks)!==JSON.stringify(v.tasks))throw new ConflictException('模板已变更，请刷新');return templateView(old);
  }
  async editHomeworkTemplate(uid:string,id:string,body:unknown){
    await this.profile(uid,'teacher');const v=parse(homeworkContent.strict(),body);
    const [row]=await this.database.db.update(teachingHomeworkTemplates).set({...v,updatedAt:new Date()}).where(and(eq(teachingHomeworkTemplates.id,id),eq(teachingHomeworkTemplates.teacherId,uid))).returning();
    if(!row)throw new NotFoundException('模板不存在');return templateView(row);
  }
  async deleteHomeworkTemplate(uid:string,id:string){
    await this.profile(uid,'teacher');
    const rows=await this.database.db.delete(teachingHomeworkTemplates).where(and(eq(teachingHomeworkTemplates.id,id),eq(teachingHomeworkTemplates.teacherId,uid))).returning({id:teachingHomeworkTemplates.id});
    if(!rows.length)throw new NotFoundException('模板不存在');return {deleted:true};
  }
  async submitTask(uid:string,id:string,taskId:string,body:unknown){
    await this.profile(uid,'student');const v=parse(messageSchema,body);
    return this.database.db.transaction(async tx=>{
      await this.lockAccount(tx,uid);await this.checkMedia(uid,[...v.mediaIds,...v.question?.recordingIds??[]],tx);
      const [row]=await tx.select().from(teachingItems).where(and(eq(teachingItems.id,id),eq(teachingItems.studentId,uid),eq(teachingItems.kind,'homework'))).for('update');
      if(!row)throw new NotFoundException();if(row.status==='void')throw new BadRequestException('记录已作废');await this.relation(uid,row.teacherId,false,tx);
      const data=row.data as TeachingItemData;const task=data.tasks?.find(t=>t.id===taskId);if(!task)throw new NotFoundException();
      if(task.training)throw new BadRequestException('完成专项训练后将自动提交');
      if(task.submissions.some(s=>s.id===v.id))return outputItem(row,uid);
      const eventAt=nextTeachingEventTime(row);
      task.submissions.push({id:v.id,by:uid,role:'student',text:v.text,mediaIds:v.mediaIds,createdAt:eventAt});
      notifyTeachingRecipient(data,'teacher');
      const [updated]=await tx.update(teachingItems).set({data,status:teachingHomeworkStatus({status:row.status,data}),updatedAt:new Date(eventAt)}).where(eq(teachingItems.id,id)).returning();return outputItem(updated,uid);
    });
  }
  async community(uid:string,bankId:string,cardId:string){
    parse(bankSchema,bankId);
    const global = await this.communitySetting(uid);
    if (!global.enabled) return { enabled: false, tags: [], highlights: [], notes: [] };
    const entries=sql`case when jsonb_typeof(${userDocuments.payload}->'entries')='object' then ${userDocuments.payload}->'entries' else '{}'::jsonb end`;
    // Project one question inside PostgreSQL: large personal annotation histories never cross into Node here.
    const payload=sql<unknown>`jsonb_build_object(
      'tagDefinitions',coalesce(${userDocuments.payload}->'tagDefinitions','[]'::jsonb),
      'highlightDefinitions',coalesce(${userDocuments.payload}->'highlightDefinitions','[]'::jsonb),
      'entries',coalesce((select jsonb_object_agg(e.key,e.value) from jsonb_each(${entries}) e where e.value->>'bankId'=${bankId} and e.value->>'cardId'=${cardId}),'{}'::jsonb))`;
    const rows=await this.database.db.select({userId:userDocuments.userId,payload}).from(userDocuments).where(and(eq(userDocuments.documentKey,'annotations'),
      sql`exists (select 1 from jsonb_each(${entries}) e where e.value->>'bankId'=${bankId} and e.value->>'cardId'=${cardId})`,
      sql`coalesce((select p.enabled from community_preferences p where p.user_id=${userDocuments.userId} and p.bank_id='*' and p.card_id='*'), true) and coalesce((select p.enabled from community_preferences p where p.user_id=${userDocuments.userId} and p.bank_id=${bankId} and p.card_id=${cardId}), true)`));
    // Retain the legacy per-question response for installed clients. New clients
    // gate the module using the account setting endpoint.
    const [preference] = await this.database.db.select().from(communityPreferences).where(and(eq(communityPreferences.userId,uid),eq(communityPreferences.bankId,bankId),eq(communityPreferences.cardId,cardId)));
    return {...aggregateCommunity(rows,bankId,cardId),enabled:preference?.enabled??true};
  }
  // Reserved scope in the existing preference owner. Real bank IDs cannot be '*'.
  // Explicitly enabling all questions clears legacy withdrawals. Later withdrawals
  // from installed clients remain respected; a global off always wins.
  async communitySetting(uid: string) {
    const [row] = await this.database.db.select().from(communityPreferences).where(and(
      eq(communityPreferences.userId, uid), eq(communityPreferences.bankId, '*'), eq(communityPreferences.cardId, '*')));
    return { enabled: row?.enabled ?? true };
  }
  async setCommunitySetting(uid: string, body: unknown) {
    const { enabled } = parse(z.object({ enabled: z.boolean() }).strict(), body);
    await this.database.db.transaction(async tx => {
      await tx.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, uid)).for('update');
      if (enabled) await tx.delete(communityPreferences).where(and(eq(communityPreferences.userId, uid), ne(communityPreferences.bankId, '*')));
      await tx.insert(communityPreferences).values({ userId: uid, bankId: '*', cardId: '*', enabled })
        .onConflictDoUpdate({ target: [communityPreferences.userId, communityPreferences.bankId, communityPreferences.cardId], set: { enabled, updatedAt: new Date() } });
    });
    return { enabled };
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
