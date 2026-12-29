// Runs outside the request process. No application schema changes or client reset.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { setTimeout as pause } from 'node:timers/promises';
import { and, eq, inArray, sql } from 'drizzle-orm';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from '../database/schema';
import { PublishedRetirements, pruneAnnotations, pruneRecord, removed } from './published-retirements';
import { emptyRetiredState } from './retired-learning';

const {userDocuments, userCardStates, learningRecords, syncChanges, accounts, aiPointReservations} = schema;
type Value = Record<string,unknown>;
type DB = ReturnType<typeof drizzle<typeof schema>>;
type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];

export async function reconcile(db: DB, apply: boolean, previous?: string) {
  const reader = new PublishedRetirements();
  const {revision,ids} = await reader.read(db);
  if (!revision || revision.split(',').length !== 5) throw Error('unexpected_catalog');
  const fingerprint = createHash('sha256').update(JSON.stringify([...ids].sort())).digest('hex');
  const summary = {fingerprint,apply,targets:ids.size,documents:0,entries:0,states:0,mixed:0,deleted:0,ai:0,events:0};
  if (!ids.size || previous === fingerprint) return summary;
  // Bound each write to one account and one revision. An intervening sync, user
  // deletion, or a new publication invalidates the pass and causes a retry.
  const write = async (userId:string, update:(tx:Tx,now:Date)=>Promise<void>) => {
    if (!apply) return;
    await db.transaction(async tx=>{
      await tx.execute(sql`set local lock_timeout='750ms'`);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'learning:'+userId},0))`);
      const rows = await tx.execute<{id:string}>(sql`select id from question_bank_releases where active order by bank_id,id for share`);
      if (rows.map(r=>r.id).join(',')!==revision) throw Error('release_changed');
      await update(tx,new Date());
    });
    summary.events++;
  };
  function checked(rows:unknown[]) { if (rows.length!==1) throw Error('concurrent_edit'); }
  const docs = await db.select().from(userDocuments).where(eq(userDocuments.documentKey,'annotations'));
  for (const row of docs) {
    const value = row.payload as Value;
    const document = pruneAnnotations(value,ids);
    if (document===value) continue;
    const userId=row.userId, version=row.version+1, documentKey='annotations';
    summary.documents++;
    summary.entries += Object.keys(value.entries??{}).length-Object.keys(document.entries??{}).length;
    await write(userId,async(tx,updatedAt)=>{
      checked(await tx.update(userDocuments).set({payload:document,version,updatedAt})
        .where(and(eq(userDocuments.userId,userId),eq(userDocuments.documentKey,documentKey),
          eq(userDocuments.version,row.version),sql`payload=${JSON.stringify(value)}::jsonb`)).returning({version:userDocuments.version}));
      await tx.insert(syncChanges).values({userId,kind:'document',entityKey:documentKey,version,
        payload:{documentKey,document,version,updatedAt:updatedAt.toISOString()}});
    });
  }
  const cardIds = [...ids].map(key=>(JSON.parse(key) as [string,string])[1]);
  const cards = await db.select().from(userCardStates).where(inArray(userCardStates.cardId,cardIds));
  for (const row of cards) {
    const {userId,bankId,topicId,cardId}=row;
    if (!removed(ids,bankId,cardId)) continue;
    const old=row.state as Value;
    if (isDeepStrictEqual(old,emptyRetiredState(String(old.updatedAt)))) continue;
    summary.states++;
    await write(userId,async(tx,updatedAt)=>{
      const version=row.version+1, state=emptyRetiredState(updatedAt.toISOString());
      checked(await tx.update(userCardStates).set({state,version,updatedAt})
        .where(and(eq(userCardStates.userId,userId),eq(userCardStates.bankId,bankId),eq(userCardStates.topicId,topicId),
          eq(userCardStates.cardId,cardId),eq(userCardStates.version,row.version),sql`state=${JSON.stringify(old)}::jsonb`))
        .returning({version:userCardStates.version}));
      await tx.insert(syncChanges).values({userId,kind:'card_state',entityKey:[bankId,topicId,cardId].join(':'),version,
        payload:{bankId,topicId,cardId,state,version,updatedAt:updatedAt.toISOString()}});
    });
  }
  let cursor:string|undefined;
  // Prefilter bounded batches on the server. Full snapshots can be megabytes.
  // Check the exact bank + card again in pruneRecord before doing any write.
  const keys=sql`array[${sql.join(cardIds.map(id=>sql`${id}`), sql`,`)}]::text[]`;
  for (;;) {
    const candidates: {id:string;hit:boolean}[]=await db.execute(sql`
      with batch as materialized (
        select id,payload from learning_records ${cursor ? sql`where id > ${cursor}::uuid` : sql``}
        order by id limit 256
      )
      select id,(payload->>'cardId'=any(${keys})
        or jsonb_path_query_array(payload,'$.*.items[*].card.id') ?| ${keys}
        or jsonb_path_query_array(payload,'$.*.items[*].source.cardId') ?| ${keys}) as hit
      from batch order by id`);
    if (!candidates.length) break;
    cursor=candidates.at(-1)!.id;
    const hits=candidates.filter(c=>c.hit).map(c=>c.id);
    for (const id of hits) {
      const [row]=await db.select().from(learningRecords).where(eq(learningRecords.id,id));
      if (!row) continue;
      const value=row.payload as Value, record=pruneRecord(value,ids);
      if (record===value) continue;
      const {userId,clientRecordId:recordId}=row;
      const ai=value.recordType==='ai_result',version=row.version+1;
      if (record.deleted) summary.deleted++; else summary.mixed++;
      if (ai) summary.ai++;
      await write(userId,async(tx,updatedAt)=>{
        checked(await tx.update(learningRecords).set({payload:record,version,updatedAt})
          .where(and(eq(learningRecords.userId,userId),eq(learningRecords.id,row.id),
            eq(learningRecords.version,row.version),sql`payload=${JSON.stringify(value)}::jsonb`)).returning({id:learningRecords.id}));
        const [owner] = ai ? await tx.select({generation:accounts.aiResultGeneration}).from(accounts).where(eq(accounts.id,userId)) : [];
        const op=value.aiOperation as Value|undefined;
        if (ai && record.deleted && typeof op?.operationId==='string' && (op.environment==='production'||op.environment==='sandbox')) {
          await tx.update(aiPointReservations).set({resultPayload:null,resultDeletedAt:updatedAt})
            .where(and(eq(aiPointReservations.accountId,userId),eq(aiPointReservations.operationId,op.operationId),
              eq(aiPointReservations.environment,op.environment)));
        }
        await tx.insert(syncChanges).values({userId,kind:'learning_record',entityKey:recordId,version,
          payload:{record,recordId,version,occurredAt:row.occurredAt.toISOString(),updatedAt:updatedAt.toISOString(),
            ...(owner?{aiResultGeneration:owner.generation}:{}),...(record.deleted?{deleted:true}:{})}});
      });
    }
    await pause(100);
  }
  if ((await reader.read(db)).revision!==revision) throw Error('release_changed');
  return summary;
}

async function main() {
  if (!process.env.DATABASE_URL) throw Error('database_required');
  const client=postgres(process.env.DATABASE_URL,{max:1,prepare:false,connection:{application_name:'icao-retirement'}});
  try {
    const result=await reconcile(drizzle(client,{schema}),process.argv.includes('--apply'),process.env.RECONCILED_FINGERPRINT);
    console.log(JSON.stringify(result));
  } finally { await client.end(); }
}
if (require.main===module) void main().catch(error=>{
  // Never log learner data, bound query values or database credentials.
  const safe=['release_changed','concurrent_edit','unexpected_catalog','database_required'];
  console.error(safe.includes(error?.message)?error.message:'retirement_failed');
  process.exitCode=1;
});
