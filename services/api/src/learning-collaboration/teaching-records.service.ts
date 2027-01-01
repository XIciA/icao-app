import { applyExam, examStatusSchema } from './teaching-exam';
import { isTeachingContact, isTeachingCourse, directTeachingQuestionTitle, defaultTeachingAlertRules, countsAsRegularLesson, teachingStudentNumber, teachingHomeworkStatus } from '@icao/contracts/learning-collaboration';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { notifyTeachingRecipient, teachingAttention, type TeachingItemData } from './teaching-attention';
import {nameInitials} from './teaching-student-number';
import type { CollaborationQuestion, TeachingAdminDashboard, TeachingAdminProfile, TeachingDossier, TeachingFollowup, TeachingItem } from '@icao/contracts/learning-collaboration';
import { DatabaseService } from '../database/database.service';
import { collaborationMedia, teachingAlertSettings, teachingProfiles, teachingLinks, teachingItems, teachingSnapshots, opsAuditEvents, opsStaffAccounts } from '../database/schema';
import { AdminAuditService } from '../admin/admin-audit.service';
import { teachingAccessEnabled, optionalTeachingDate, lessonSchema, lessonEnd, messageSchema } from './collaboration.schemas';
import {computeTeachingAlerts,teachingAlertRulesSchema} from './teaching-alerts';
const text = z.string().trim().max(20000);
export const dossierSchema = z.object({ historicalLessonsPending:z.boolean().optional(),nameInitials:z.string().trim().regex(/^[A-Za-z]+$/).max(40).optional(), alertsPausedUntil:optionalTeachingDate.optional(), supervisorName:z.string().trim().max(80).default(''), course: z.string().trim().max(160), enrolledAt: optionalTeachingDate, historicalLessons: z.number().int().min(0).max(10000), graduated: z.boolean(),
  examinations: z.array(z.object({ id: z.string().uuid(), time: z.string().max(40), status: z.enum(['备考中','已报名','已考待结果','已出结果']), result: text, note: text }).strict()).max(100) }).strict();
export const reviewSchema = z.object({ decision: z.enum(['approved','rejected']), reason: z.string().trim().min(1).max(2000), teacherId: z.string().uuid().optional(), name: z.string().trim().min(1).max(40).optional(), phone: z.string().trim().refine(isTeachingContact).optional(), dossier: dossierSchema.optional() }).strict();
export const parseTeaching = <T>(schema: z.ZodType<T>, value: unknown): T => { const result = schema.safeParse(value); if (!result.success) throw new BadRequestException('请核对填写内容'); return result.data; };
type Profile = typeof teachingProfiles.$inferSelect;
export function dossierView(profile: Profile, completedLessons: number, teacher?: Profile, viewer: 'student'|'teacher'|'admin' = 'admin'): TeachingDossier {
  const d = profile.dossier as Partial<TeachingDossier>;
  const initials=d.nameInitials||nameInitials(profile.name);
  const result: TeachingDossier = { studentId: profile.userId, name: profile.name, phone: profile.phone, studentNumber: teachingStudentNumber(initials,d.enrolledAt??''), teacherId: teacher?.userId, teacherName: teacher?.name,supervisorName:viewer === 'student' ? undefined : d.supervisorName ?? '',
    historicalLessonsPending:d.historicalLessonsPending,course: d.course ?? '', enrolledAt: d.enrolledAt ?? '', historicalLessons: d.historicalLessons ?? 0, completedLessons, graduated: d.graduated ?? false, learningSummary: viewer === 'student' ? '' : d.learningSummary ?? '', examinations: viewer === 'student' ? [] : d.examinations ?? [],
    passDate:d.passDate, examResults:d.examResults, examRevision:d.examRevision,
    legacyExamTime:viewer === 'student' ? undefined : d.legacyExamTime,
    nameInitials:initials,examDate:d.examDate??'',alertsPausedUntil:viewer==='admin'?d.alertsPausedUntil:undefined,examTime: d.examTime ?? '', examPassed: d.examPassed ?? false, learningHistory: viewer === 'student' ? undefined : d.learningHistory ?? [],
    followups: viewer === 'student' ? [] : d.followups ?? [], summaryHistory: viewer === 'student' ? undefined : d.summaryHistory ?? [] };
  return result;
}
export function teachingItemView(row: typeof teachingItems.$inferSelect, student: boolean): TeachingItem {
  const data = structuredClone(row.data) as TeachingItemData;
  const attention = teachingAttention(data, student ? 'student' : 'teacher');
  delete data.attention; delete data.dueAt;
  // Old homework stays accessible as ordinary tasks. Never expose private training goals.
  if (row.kind === 'homework') {
    for (const tasks of [data.tasks, ...(data.history ?? []).map(edit => edit.data.tasks)]) {
      if (!Array.isArray(tasks)) continue;
      for (const task of tasks) {
        if (!task || typeof task !== 'object') continue;
        delete task.training;
        delete task.trainingProgress;
      }
    }
  }
  if (student && row.kind === 'lesson') { delete data.score; delete data.attitude; delete data.effect; delete data.note; delete data.history;
    if (row.status !== 'completed') delete data.lessonImageIds; }
  return { ...row, ...attention, status: row.kind === 'homework' ? teachingHomeworkStatus({status: row.status, data}) : row.status, kind: row.kind as TeachingItem['kind'], data, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}
type LessonTx = Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0];

// 2.1.0 omits the new fields on edit. Only explicit null/[] clears them.
export async function applyLessonFields(tx: LessonTx, teacherId: string, data: TeachingItemData, v: z.infer<typeof lessonSchema>) {
  const ids = v.lessonImageIds;
  if (ids?.length) {
    const images = await tx.select({ id: collaborationMedia.id }).from(collaborationMedia).where(and(
      eq(collaborationMedia.userId, teacherId), inArray(collaborationMedia.id, ids),
      eq(collaborationMedia.durationMillis, 0),
      inArray(collaborationMedia.mimeType, ['image/jpeg','image/png','image/webp']),
    )).for('share');
    if (images.length !== ids.length) throw new BadRequestException('请重新选择课堂笔记图片');
  }
  if (ids !== undefined) data.lessonImageIds = ids;
  for (const key of ['attitude','effect'] as const) {
    if (v[key] === null) delete data[key];
    else if (v[key] !== undefined) data[key] = v[key];
  }
  if (v.score === null) delete data.score;
  else if (v.score !== undefined) data.score = v.score;
  Object.assign(data, {date:v.date, start:v.start, end:v.end, number:v.number, lessonType:v.lessonType, comment:v.comment, note:v.note});
}

/** Transactions lock each item; monotonic event time also orders writes within one millisecond. */
export function nextTeachingEventTime(row: typeof teachingItems.$inferSelect): string {
  const data=row.data as TeachingItem['data'];
  const messages=[...data.messages??[],...(data.tasks??[]).flatMap(t=>t.submissions)];
  const previous=Math.max(row.updatedAt.getTime(),Date.parse(data.requirementsUpdatedAt??'')||0,
    ...messages.map(m=>Math.max(Date.parse(m.createdAt)||0,Date.parse(m.updatedAt??'')||0)));
  return new Date(Math.max(Date.now(),previous+1)).toISOString();
}
@Injectable()
export class TeachingRecordsService {
  constructor(private readonly database: DatabaseService, private readonly audit: AdminAuditService) {}
  async dossiers(uid: string, role: string) {
    const links = await this.database.db.select().from(teachingLinks).where(role === 'student' ? eq(teachingLinks.studentId,uid) : eq(teachingLinks.teacherId,uid));
    const result: TeachingDossier[] = [];
    for (const link of links) {
      const [student] = await this.database.db.select().from(teachingProfiles).where(eq(teachingProfiles.userId,link.studentId));
      const [teacher] = await this.database.db.select().from(teachingProfiles).where(eq(teachingProfiles.userId,link.teacherId));
      const counts = await this.database.db.select({count:sql<number>`count(*)::int`}).from(teachingItems).where(and(eq(teachingItems.studentId,link.studentId),eq(teachingItems.kind,'lesson'),eq(teachingItems.status,'completed'),sql`coalesce(${teachingItems.data}->>'lessonType','regular') = 'regular'`));
      if (student) result.push(dossierView(student,counts[0]?.count??0,teacher,role === 'student' ? 'student' : 'teacher'));
    }
    if(role==='student'&&!links.length){
      const [student]=await this.database.db.select().from(teachingProfiles).where(eq(teachingProfiles.userId,uid));
      if(student?.status==='approved'&&student.role==='student')result.push(dossierView(student,0,undefined,'student'));
    }
    return result;
  }
  async adminSharedSpace(studentId:string,offset:number){
    const rows=await this.database.db.select().from(teachingSnapshots).where(eq(teachingSnapshots.studentId,studentId)).orderBy(teachingSnapshots.updatedAt);
    const questions=new Map<string,CollaborationQuestion>();
    for(const row of rows){const list=row.cardId==='__bank__'?(row.data as {questions:CollaborationQuestion[]}).questions:[row.data as CollaborationQuestion];for(const q of list??[])questions.set(`${q.bankId}/${q.cardId}`,q);}
    const all=[...questions.values()];return {questions:all.slice(offset,offset+50),total:all.length,nextOffset:offset+50<all.length?offset+50:null};
  }
  async adminDashboard():Promise<TeachingAdminDashboard> {
    const profiles = await this.database.db.select().from(teachingProfiles).orderBy(desc(teachingProfiles.createdAt));
    const links = await this.database.db.select().from(teachingLinks);
    const items = await this.database.db.select().from(teachingItems).orderBy(desc(teachingItems.updatedAt));
    const audit = await this.database.db.select().from(opsAuditEvents).where(eq(opsAuditEvents.targetType,'teaching')).orderBy(desc(opsAuditEvents.createdAt)).limit(100);
    return { profiles: profiles.map(p => ({ accessSuspended:(p.dossier as {accessSuspended?:boolean}).accessSuspended===true,userId:p.userId,role:p.role as TeachingAdminProfile['role'],status:p.status as TeachingAdminProfile['status'],name:p.name,phone:p.phone,applicationNote:p.applicationNote,rejectionReason:p.rejectionReason,reviewReply:(p.dossier as {reviewReply?:string}).reviewReply,inviteCode:'',createdAt:p.createdAt.toISOString(),testing:(p.dossier as {testing?:TeachingAdminProfile['testing']}).testing,
      dossier:p.role === 'student' ? dossierView(p,items.filter(i=>i.studentId===p.userId&&countsAsRegularLesson(teachingItemView(i,false))).length,profiles.find(t=>t.userId===links.find(l=>l.studentId===p.userId)?.teacherId)) : undefined })),
      items: items.map(i=>teachingItemView(i,false)), audit: audit.map(a=>({id:String(a.sequence),action:a.action,at:a.createdAt.toISOString(),actor:a.actorStaffId??'测试管理员',target:a.targetId??'',reason:a.reason,before:a.beforeState,after:a.afterState})) };
  }
  async alerts(){
    const [settings]=await this.database.db.select().from(teachingAlertSettings).where(eq(teachingAlertSettings.id,'default'));
    const rules=settings?parseTeaching(teachingAlertRulesSchema,settings.rules):defaultTeachingAlertRules;
    return {rules,revision:settings?.revision??0,alerts:computeTeachingAlerts(await this.adminDashboard(),rules),computedAt:new Date().toISOString()};
  }
  async saveAlertRules(input:unknown,actor:string,requestId:string){
    const v=parseTeaching(z.object({rules:teachingAlertRulesSchema,revision:z.number().int().min(0)}).strict(),input);
    return this.database.db.transaction(async tx=>{
      let row;
      if(v.revision===0)[row]=await tx.insert(teachingAlertSettings).values({id:'default',rules:v.rules}).onConflictDoNothing().returning();
      else [row]=await tx.update(teachingAlertSettings).set({rules:v.rules,revision:v.revision+1,updatedAt:new Date()}).where(and(eq(teachingAlertSettings.id,'default'),eq(teachingAlertSettings.revision,v.revision))).returning();
      if(!row)throw new ConflictException('规则已更新，请刷新后再保存');
      await this.audit.record({action:'teaching.alert_rules',actorStaffId:actor,actorRole:'admin',targetType:'teaching',targetId:'default',reason:'修改预警规则',requestId,afterState:v.rules},tx);
      return {saved:true};
    });
  }
  async review(id:string, input:unknown, actor:string, requestId:string) {
    const v = parseTeaching(reviewSchema,input);
    return this.database.db.transaction(async tx => {
      const [p] = await tx.select().from(teachingProfiles).where(eq(teachingProfiles.userId,id)).for('update');
      if (!p) throw new NotFoundException();
      if (p.status === 'approved') throw new ConflictException('已审核通过，请从档案维护资料');
      if (p.status !== 'pending') throw new ConflictException('申请已处理，请等待申请人重新提交');
      if (v.decision === 'approved' && p.role === 'student') {
        if (!v.teacherId || !v.dossier?.course || !v.dossier.enrolledAt) throw new BadRequestException('请指定教师、课程班型和报名日期');
        if (!isTeachingCourse(v.dossier.course)) throw new BadRequestException('请从列表选择课程班型');
        const [teacher] = await tx.select().from(teachingProfiles).where(eq(teachingProfiles.userId,v.teacherId)).for('update');
        if (!teachingAccessEnabled(teacher) || teacher.role !== 'teacher') throw new BadRequestException('请选择已开通教师');
        const links = await tx.select().from(teachingLinks).where(eq(teachingLinks.studentId,id));
        if (links.some(l=>l.teacherId!==v.teacherId)) throw new ConflictException('学生已关联其他教师，请先核对历史关系');
        await tx.insert(teachingLinks).values({studentId:id,teacherId:v.teacherId}).onConflictDoNothing();
      }
      const after = { status:v.decision,rejectionReason:v.decision==='rejected'?v.reason:'',name:v.name??p.name,phone:v.phone??p.phone,dossier:{...p.dossier as object,...v.dossier,reviewReply:v.reason,studentNumber:teachingStudentNumber(v.dossier?.nameInitials||nameInitials(v.name??p.name),v.dossier?.enrolledAt??'')} };
      await tx.update(teachingProfiles).set(after).where(eq(teachingProfiles.userId,id));
      await this.audit.record({action:'teaching.review',actorStaffId:actor,actorRole:'admin',targetType:'teaching',targetId:id,reason:('审核：'+(v.reason||'通过申请')).slice(0,500),requestId,beforeState:p,afterState:after},tx);
      return {saved:true};
    });
  }
  async setAccess(id:string,input:unknown,actor:string,requestId:string) {
    const v=parseTeaching(z.object({enabled:z.boolean(),reason:z.string().trim().min(1).max(500)}).strict(),input);
    return this.database.db.transaction(async tx => {
      const [profile]=await tx.select().from(teachingProfiles).where(eq(teachingProfiles.userId,id)).for('update');
      if(!profile)throw new NotFoundException();
      const dossier=profile.dossier as {accessSuspended?:boolean;reviewReply?:string};
      // Enrollment remains the audited approval flow. This action only suspends
      // or restores an already approved teaching identity; it never deletes data.
      if(profile.status!=='approved'&&!dossier.accessSuspended)throw new ConflictException('请先完成申请审核');
      const after={status:v.enabled?'approved':'rejected',rejectionReason:v.enabled?'':v.reason,
        dossier:{...dossier,accessSuspended:!v.enabled,reviewReply:v.reason}};
      await tx.update(teachingProfiles).set(after).where(eq(teachingProfiles.userId,id));
      // The audit column requires 3–500 characters. Keep the applicant's original reply intact.
      const reason = Array.from(v.reason).length < 3 ? (v.enabled ? '恢复：' : '停用：') + v.reason : v.reason;
      await this.audit.record({action:'teaching.access',actorStaffId:actor,actorRole:'admin',targetType:'teaching',targetId:id,reason,requestId,beforeState:profile,afterState:after},tx);
      return {saved:true};
    });
  }
  async updateDossier(id:string,input:unknown,actor:string,requestId:string) {
    const v=parseTeaching(z.object({teacherId:z.string().uuid().optional(),name:z.string().trim().min(1).max(40),phone:z.string().trim().refine(phone=>phone===''||isTeachingContact(phone)),dossier:dossierSchema.optional()}).strict(),input);
    return this.database.db.transaction(async tx=>{
      const [p]=await tx.select().from(teachingProfiles).where(eq(teachingProfiles.userId,id)).for('update');if(!p)throw new NotFoundException();if(p.role==='student'&&!v.dossier)throw new BadRequestException('请补全学生档案');
      if(v.dossier && v.dossier.course !== ((p.dossier as {course?:string}).course ?? '') && !isTeachingCourse(v.dossier.course))
        throw new BadRequestException('请从列表选择课程班型');
      if(v.teacherId){
        if(p.role!=='student')throw new BadRequestException();
        const [teacher]=await tx.select().from(teachingProfiles).where(eq(teachingProfiles.userId,v.teacherId));
        const links=await tx.select().from(teachingLinks).where(eq(teachingLinks.studentId,id));
        if(links.some(l=>l.teacherId!==v.teacherId))throw new ConflictException('不可更换已关联教师');
        if(!teachingAccessEnabled(teacher)||teacher.role!=='teacher')throw new BadRequestException('请选择已开通教师');
        await tx.insert(teachingLinks).values({studentId:id,teacherId:v.teacherId}).onConflictDoNothing();
      }
      const after={name:v.name,phone:v.phone,dossier:{...p.dossier as object,...v.dossier,...(v.dossier?{studentNumber:teachingStudentNumber(v.dossier.nameInitials||nameInitials(v.name),v.dossier.enrolledAt)}:{})}};
      await tx.update(teachingProfiles).set(after).where(eq(teachingProfiles.userId,id));
      await this.audit.record({action:'teaching.dossier',actorStaffId:actor,actorRole:'admin',targetType:'teaching',targetId:id,reason:'维护学生档案',requestId,beforeState:p,afterState:after},tx);return {saved:true};
    });
  }
  async updateLearning(uid:string,studentId:string,input:unknown,admin=false,requestId:string=randomUUID()) {
    const v=parseTeaching(z.union([
      examStatusSchema,
      z.object({kind:z.literal('summary'),text,previous:text.optional()}).strict(),
      z.object({kind:z.literal('exam'),time:z.string().trim().max(160),date:optionalTeachingDate.optional(),passed:z.boolean()}).strict(),
      z.object({kind:z.literal('followup'),id:z.string().uuid().optional(),text:text.min(1),visibility:z.enum(['student','internal'])}).strict()
    ]),input);
    return this.database.db.transaction(async tx=>{
      let author='管理员';
      const self = !admin && uid === studentId;
      if(self && v.kind !== 'exam-status') throw new ForbiddenException();
      if(!admin && !self){
        const [actor]=await tx.select().from(teachingProfiles).where(eq(teachingProfiles.userId,uid));
        const [link]=await tx.select().from(teachingLinks).where(and(eq(teachingLinks.studentId,studentId),eq(teachingLinks.teacherId,uid)));
        if(!teachingAccessEnabled(actor)||actor.role!=='teacher'||!link) throw new ForbiddenException();
        author=actor.name;
      }
      if(admin){const [staff]=await tx.select({email:opsStaffAccounts.email}).from(opsStaffAccounts).where(eq(opsStaffAccounts.id,uid));author=staff?.email??`管理员 ${uid.slice(0,8)}`;}
      const [p]=await tx.select().from(teachingProfiles).where(eq(teachingProfiles.userId,studentId)).for('update');if(!p||p.role!=='student')throw new NotFoundException();
      if(self && !teachingAccessEnabled(p)) throw new ForbiddenException();
      const d=structuredClone(p.dossier) as Partial<TeachingDossier>;const at=new Date().toISOString();
      if(v.kind==='summary'){
        const before=d.learningSummary??'';
        if(v.text===before)return {saved:true};
        if(v.previous!==undefined&&v.previous!==before)throw new ConflictException('学情已被更新，请刷新后再修改');
        d.learningHistory=[...d.learningHistory??[],{id:randomUUID(),before,after:v.text,by:uid,author,role:admin?'admin':'teacher',at}];
        d.learningSummary=v.text;
      }
      else if(v.kind==='exam-status') applyExam(d, v);
      else if(v.kind==='exam'){
        // Legacy staff clients may still send a free-text estimate. Do not erase newer structured results.
        if(d.examRevision)throw new ConflictException('请更新客户端后编辑考试信息');
        d.examTime=v.time;d.examPassed=v.passed;if(v.date!==undefined)d.examDate=v.date;
      }
      else{d.followups=d.followups??[];const old=v.id?d.followups.find(f=>f.id===v.id):undefined;if(v.id&&!old)throw new NotFoundException();if(old&&!admin&&old.by!==uid)throw new ForbiddenException('只能修改自己填写的跟进');
        const record:TeachingFollowup={id:old?.id??randomUUID(),text:v.text,visibility:'internal',by:old?.by??uid,author:old?.author??author,at:old?.at??at,history:old?[...old.history??[],{text:old.text,at,by:uid}]:[]};d.followups=d.followups.filter(f=>f.id!==record.id);d.followups.push(record);}
      await tx.update(teachingProfiles).set({dossier:d}).where(eq(teachingProfiles.userId,studentId));
      if(admin)await this.audit.record({action:'teaching.learning',actorStaffId:uid,actorRole:'admin',targetType:'teaching',targetId:studentId,reason:'维护学习情况',requestId,beforeState:p.dossier,afterState:d},tx);
      return {saved:true};
    });
  }
  async editItem(uid:string,id:string,input:unknown) {
    return this.database.db.transaction(async tx=>{
      const [p]=await tx.select().from(teachingProfiles).where(eq(teachingProfiles.userId,uid));
      const [row]=await tx.select().from(teachingItems).where(eq(teachingItems.id,id)).for('update');
      if(!row||!teachingAccessEnabled(p))throw new NotFoundException();if(row.status==='void')throw new ConflictException('此记录已作废');
      const [link]=await tx.select().from(teachingLinks).where(and(eq(teachingLinks.studentId,row.studentId),eq(teachingLinks.teacherId,row.teacherId)));if(!link)throw new ForbiddenException();
      const data=structuredClone(row.data) as TeachingItemData;const previous=structuredClone(data);delete previous.history;delete previous.attention;
      let title=row.title;const eventAt=nextTeachingEventTime(row);
      if(row.kind==='lesson') {if(p.role!=='teacher'||row.teacherId!==uid)throw new ForbiddenException();const v=parseTeaching(lessonSchema,input);if(v.studentId!==row.studentId||v.id!==id)throw new BadRequestException();try{lessonEnd(v);}catch(e){throw new BadRequestException((e as Error).message);}await applyLessonFields(tx, uid, data, v);title=`第 ${v.number} 课时`;}
      else if(row.kind==='homework') {
        const v=parseTeaching(z.union([z.object({kind:z.literal('requirements'),title:text.min(1),dueAt:z.union([z.literal(''),z.string().datetime()]).optional(),tasks:z.array(z.object({id:z.string().uuid(),text:text.min(1)})).min(1).max(30)}),z.object({kind:z.literal('submission'),taskId:z.string().uuid(),message:messageSchema}),z.object({kind:z.literal('feedback'),message:messageSchema})]),input);
        if(v.kind==='requirements'){if(row.teacherId!==uid)throw new ForbiddenException();if(row.title===v.title&&JSON.stringify(data.tasks?.map(t=>({id:t.id,text:t.text})))===JSON.stringify(v.tasks))return {saved:true};if(data.tasks?.some(t=>!v.tasks.some(n=>n.id===t.id)))throw new BadRequestException('已有任务不能移除');title=v.title;data.requirementsUpdatedAt=eventAt;if (new Set(v.tasks.map(t=>t.id)).size !== v.tasks.length) throw new BadRequestException('任务编号不能重复');
          data.tasks=v.tasks.map(t=>{
            const existing=data.tasks?.find(o=>o.id===t.id);
            return {...t,...(existing?.training?{training:existing.training}:{}),submissions:existing?.submissions??[]};
          });}
        else {
          const messages=v.kind==='feedback'?data.messages:data.tasks?.find(t=>t.id===v.taskId)?.submissions;const m=messages?.find(m=>m.id===v.message.id);if(!m||m.by!==uid||(v.kind==='feedback'?row.teacherId!==uid:row.studentId!==uid))throw new ForbiddenException();if(JSON.stringify(m.mediaIds)!==JSON.stringify(v.message.mediaIds))throw new BadRequestException('修改时保留原附件；新增材料请再次提交');if(m.text===v.message.text)return {saved:true};m.text=v.message.text;m.updatedAt=eventAt;}
      } else if(row.kind==='question') {
        const v=parseTeaching(z.object({kind:z.literal('message'),message:messageSchema}).strict(),input);
        const m=data.messages?.find(m=>m.id===v.message.id);
        if(!m||m.by!==uid||![row.studentId,row.teacherId].includes(uid))throw new ForbiddenException();
        if(JSON.stringify(m.mediaIds)!==JSON.stringify(v.message.mediaIds))throw new BadRequestException('修改时保留原附件');
        if(m.text===v.message.text)return {saved:true};m.text=v.message.text;m.updatedAt=eventAt;
        if(!data.question&&m.id===data.messages?.[0]?.id)title=directTeachingQuestionTitle(m.text);
      } else throw new BadRequestException();
      if(row.kind!=='lesson')notifyTeachingRecipient(data,uid===row.studentId?'teacher':'student');
      data.history=[...data.history??[],{at:eventAt,by:uid,data:{...previous,title:row.title} as Record<string,unknown>}];
      await tx.update(teachingItems).set({data,title,status:row.kind==='homework'?teachingHomeworkStatus({status:row.status,data}):row.kind==='question'&&uid===row.studentId?'pending':row.status,updatedAt:new Date(eventAt)}).where(eq(teachingItems.id,id));return {saved:true};
    });
  }
  async voidItem(id:string,actor:string,reason:string,requestId:string){
    if(!reason.trim())throw new BadRequestException('请填写作废原因');
    return this.database.db.transaction(async tx=>{const [row]=await tx.select().from(teachingItems).where(eq(teachingItems.id,id)).for('update');if(!row||row.kind==='question')throw new NotFoundException();await tx.update(teachingItems).set({status:'void',updatedAt:new Date()}).where(eq(teachingItems.id,id));await this.audit.record({action:'teaching.void',actorStaffId:actor,actorRole:'admin',targetType:'teaching',targetId:id,reason:('作废记录：'+reason).slice(0,500),requestId,beforeState:row,afterState:{status:'void'}},tx);return {saved:true};});
  }
}
