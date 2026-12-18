import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  teachingTrainingCounts,
  type TeachingTrainingMarks,
} from '@icao/contracts/learning-collaboration';
import type { DatabaseService } from '../database/database.service';
import { accounts, teachingProfiles, userDocuments } from '../database/schema';
import { parseTeaching } from './teaching-records.service';
import { teachingAccessEnabled } from './collaboration.schemas';
import { TRAINING_DOCUMENT_KEY } from './training-key';

type Tx = Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0];
type Document = { marks: TeachingTrainingMarks; consent?: { teacherId: string; linkedAt: string } };
const catalog = new Set(Object.entries(teachingTrainingCounts).flatMap(([topic, count]) =>
  Array.from({length:count}, (_, i) => topic + '-' + i)));
const marksSchema = z.record(z.string().refine(id=>catalog.has(id)),
  z.object({ understood: z.boolean(), updatedAt: z.string().datetime() }).strict());
const syncSchema = z.object({
  accountId: z.string().uuid(), dataGeneration: z.number().int().nonnegative(), marks: marksSchema,
}).strict();
async function ensureApproved(tx: Tx, id: string) {
  const [profile] = await tx.select().from(teachingProfiles).where(eq(teachingProfiles.userId,id)).for('share');
  if (!teachingAccessEnabled(profile)) throw new ForbiddenException();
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

export async function syncTraining(db:DatabaseService['db'], owner:string, body:unknown) {
  const input=parseTeaching(syncSchema,body);
  if (input.accountId!==owner) throw new ForbiddenException();
  return db.transaction(async tx=>{
    const generation=await lockOwner(tx,owner);
    if (input.dataGeneration!==generation) throw new ConflictException('学习记录已重置，请重新同步');
    await ensureApproved(tx,owner);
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
    return {marks:doc.marks,refresh:false};
  });
}
