import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { and, eq, ne, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  teachingTrainingCounts, teachingHomeworkStatus, type TeachingTrainingSharing,
  type TeachingTrainingMarks, type TeachingItem, type TeachingTask,
} from '@icao/contracts/learning-collaboration';
import type { DatabaseService } from '../database/database.service';
import { accounts, teachingItems, teachingLinks, teachingProfiles, userDocuments } from '../database/schema';
import { notifyTeachingRecipient, type TeachingItemData } from './teaching-attention';
import { nextTeachingEventTime, parseTeaching } from './teaching-records.service';
import { teachingAccessEnabled } from './collaboration.schemas';
import { TRAINING_DOCUMENT_KEY } from './training-key';

type Tx = Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0];
type Document = { marks: TeachingTrainingMarks; consent?: { teacherId: string; linkedAt: string } };
const catalog = new Set(Object.entries(teachingTrainingCounts).flatMap(([topic, count]) =>
  Array.from({length:count}, (_, i) => topic + '-' + i)));
export const goalSchema = z.object({ topicId: z.string(), count: z.number().int().positive() })
  .strict().refine(goal => Object.hasOwn(teachingTrainingCounts, goal.topicId) &&
    goal.count <= teachingTrainingCounts[goal.topicId]!);
const marksSchema = z.record(z.string().refine(id=>catalog.has(id)),
  z.object({ understood: z.boolean(), updatedAt: z.string().datetime() }).strict());
const syncSchema = z.object({
  accountId: z.string().uuid(), dataGeneration: z.number().int().nonnegative(), marks: marksSchema,
}).strict();
const consentSchema = z.object({teacherId:z.string().uuid(),enabled:z.boolean()}).strict();

async function ensureApproved(tx: Tx, id: string, role?: 'teacher' | 'student') {
  const [profile] = await tx.select().from(teachingProfiles).where(eq(teachingProfiles.userId,id)).for('share');
  if (!teachingAccessEnabled(profile) || (role && profile.role !== role)) throw new ForbiddenException();
  return profile.role;
}

async function readDocument(db: DatabaseService['db'] | Tx, owner: string): Promise<Document> {
  const [row] = await db.select({data:userDocuments.payload}).from(userDocuments)
    .where(and(eq(userDocuments.userId,owner),eq(userDocuments.documentKey, TRAINING_DOCUMENT_KEY)));
  if (!row) return { marks:{} };
  return z.object({marks: marksSchema, consent: z.object({teacherId:z.string().uuid(),
    linkedAt:z.string().datetime()}).optional()}).strict().parse(row.data);
}

async function saveDocument(tx: Tx, owner:string, payload:Document) {
  await tx.insert(userDocuments).values({userId:owner, documentKey:TRAINING_DOCUMENT_KEY, payload})
    .onConflictDoUpdate({target:[userDocuments.userId,userDocuments.documentKey],
      set:{payload,updatedAt:new Date(),version:sql`${userDocuments.version} + 1`}});
}

async function lockOwner(tx:Tx, id:string) {
  const [account]=await tx.select({status:accounts.status,generation:accounts.learningDataGeneration})
    .from(accounts).where(eq(accounts.id,id)).for('update');
  if (account?.status !== 'active') throw new ForbiddenException();
  return account.generation;
}

function progress(task:TeachingTask, createdAt:Date, marks:TeachingTrainingMarks) {
  const goal = task.training!;
  return Math.min(goal.count,Object.entries(marks).filter(([id,mark]) =>
    id.startsWith(goal.topicId+'-') && Date.parse(mark.updatedAt) >= createdAt.getTime()).length);
}

export async function addStudentProgress(db: DatabaseService['db'], owner:string, items:TeachingItem[]) {
  if (!items.some(i => i.data.tasks?.some(t=>t.training))) return;
  const {marks} = await readDocument(db,owner);
  for(const item of items) for(const task of item.data.tasks??[]) {
    if (task.training) task.trainingProgress = task.submissions.length ? task.training.count :
      progress(task,new Date(item.createdAt),marks);
  }
}

// Skills stay private. Only submit a completion receipt for assigned work, never raw answers.
async function submitFinishedTasks(tx:Tx, studentId:string, marks:TeachingTrainingMarks) {
  // Match message(), submitTask() and markRead(): lock the work first, then
  // the current relationship. Concurrent reviews cannot wait on the inverse order.
  const rows = await tx.select().from(teachingItems).where(and(
    eq(teachingItems.studentId,studentId),
    eq(teachingItems.kind,'homework'),ne(teachingItems.status,'void'),
    sql`jsonb_path_exists(${teachingItems.data}, '$.tasks[*] ? (exists(@.training) && @.submissions.size() == 0)')`
  )).orderBy(teachingItems.id).for('update');
  if (!rows.length) return false;
  const links = await tx.select({id:teachingLinks.teacherId}).from(teachingLinks)
    .where(eq(teachingLinks.studentId,studentId)).for('share');
  const teachers = new Set(links.map(l=>l.id));
  let refresh = false;
  for (const row of rows) {
    if (!teachers.has(row.teacherId)) continue;
    refresh = true;
    const data = row.data as TeachingItemData;
    const finished = data.tasks?.filter(t => t.training && !t.submissions.length &&
      progress(t,row.createdAt,marks) >= t.training.count);
    if (!finished?.length) continue;
    const eventAt=nextTeachingEventTime(row);
    for (const task of finished) task.submissions.push({
      id:randomUUID(),by:studentId,role:'student',mediaIds:[],createdAt:eventAt,
      text:'已完成专项训练 · '+task.training!.count+' 条',
    });
    notifyTeachingRecipient(data,'teacher');
    await tx.update(teachingItems).set({data,status:teachingHomeworkStatus({status:row.status,data}),
      updatedAt:new Date(eventAt)}).where(eq(teachingItems.id,row.id));
  }
  return refresh;
}

export async function syncTraining(db:DatabaseService['db'], owner:string, body:unknown) {
  const input=parseTeaching(syncSchema,body);
  if (input.accountId!==owner) throw new ForbiddenException();
  return db.transaction(async tx=>{
    const generation=await lockOwner(tx,owner);
    if (input.dataGeneration!==generation) throw new ConflictException('学习记录已重置，请重新同步');
    const role=await ensureApproved(tx,owner);
    const doc=await readDocument(tx,owner);
    const now=Date.now();
    let changed=false;
    for(const [id,mark] of Object.entries(input.marks)) {
      const at=Date.parse(mark.updatedAt);
      if(at>now+60_000)throw new BadRequestException('设备时间有误，请检查日期设置');
      const current=doc.marks[id];
      // On equal timestamps, the persisted answer wins, including retried writes.
      if (!current || Date.parse(current.updatedAt)<at) {
        doc.marks[id]={...mark,updatedAt:new Date(at).toISOString()};
        changed=true;
      }
    }
    if (changed) await saveDocument(tx,owner,doc);
    const refresh=changed && role==='student' && await submitFinishedTasks(tx,owner,doc.marks);
    return {marks:doc.marks,refresh};
  });
}

export function trainingSharing(db:DatabaseService['db'], viewer:string, studentId?:string, update?:unknown) {
  const owner=studentId??viewer;
  const request=update===undefined?undefined:parseTeaching(consentSchema,update);
  if(studentId && request) throw new ForbiddenException();
  return db.transaction(async (tx):Promise<TeachingTrainingSharing>=>{
    await lockOwner(tx,owner);
    await ensureApproved(tx,owner,'student');
    const teacher=studentId?viewer:request?.teacherId;
    const [link]=await tx.select().from(teachingLinks).where(and(eq(teachingLinks.studentId,owner),
      teacher?eq(teachingLinks.teacherId,teacher):undefined)).for('share');
    if(!link) {
      if(teacher) throw new ForbiddenException();
      return {enabled:false, teacherId:null,topics:[]};
    }
    if(studentId || request?.enabled) await ensureApproved(tx,link.teacherId,'teacher');
    const doc=await readDocument(tx,owner);
    const linkedAt=link.createdAt.toISOString();
    if(request) {
      if(request.enabled) doc.consent={teacherId:link.teacherId,linkedAt};
      else delete doc.consent;
      await saveDocument(tx,owner,doc);
    }
    const enabled=doc.consent?.teacherId===link.teacherId && doc.consent.linkedAt===linkedAt;
    const topics=enabled?Object.keys(teachingTrainingCounts).map(topicId=>{
      const ids=Object.keys(doc.marks).filter(id=>id.startsWith(topicId+'-'));
      const weakIds=ids.filter(id=>!doc.marks[id]!.understood);
      return {topicId,practiced:ids.length,weak:weakIds.length,weakIds};
    }):[];
    return {teacherId:link.teacherId,enabled,topics};
  });
}
