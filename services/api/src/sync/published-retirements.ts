import { sql } from 'drizzle-orm';
import type { DatabaseService } from '../database/database.service';
import { pruneReviewItems } from './relocated-learning';

type DB = Pick<DatabaseService['db'], 'execute'>;
type Value = Record<string, unknown>;
const object = (v: unknown): Value => v && typeof v === 'object' && !Array.isArray(v) ? v as Value : {};
export const identity = (bank: unknown, card: unknown) => JSON.stringify([bank, card]);
export type Retirements = ReadonlySet<string>;
export const none: Retirements = new Set();
export function removed(ids: Retirements, bank: unknown, card: unknown) {
  return ids.size > 0 && typeof bank === 'string' && typeof card === 'string' && ids.has(identity(bank,card));
}

// One per service instance. Read only version metadata on a cache hit. Always
// return a request-local snapshot, including when two releases cross in flight.
export class PublishedRetirements {
  private cached?: { revision: string; ids: Retirements };
  async read(tx: DB) {
    const releases = await tx.execute<{id:string; bank_id:string}>(sql`
      SELECT id, bank_id FROM question_bank_releases WHERE active ORDER BY bank_id,id`);
    if (!releases?.length) return { revision: '', ids: none };
    const revision = releases.map(r => r.id).join(',');
    if (this.cached?.revision === revision) return this.cached;
    const cards = await tx.execute<{bank:string; card:string}>(sql`
      SELECT q.bank_id AS bank, c->>'id' AS card
      FROM question_bank_releases q,
        LATERAL jsonb_array_elements(q.payload->'categories') cat,
        LATERAL jsonb_array_elements(cat->'topics') t,
        LATERAL jsonb_array_elements(t->'cards') c
      WHERE q.id IN (${sql.join(releases.map(r => sql`${r.id}::uuid`),sql`,`)})
        AND q.payload->>'id'=q.bank_id AND jsonb_typeof(c->'id')='string' AND c->>'id'<>''
      GROUP BY q.bank_id,c->>'id'
      HAVING count(*)=1 AND bool_and(c->'retired'='true'::jsonb
        AND coalesce(c->>'retirementMode','permanent')='permanent')`);
    const ids = new Set(cards.map(c => identity(c.bank,c.card)));
    return this.cached = { revision, ids };
  }
}

export function pruneAnnotations(doc: Value, ids: Retirements): Value {
  if (!ids.size) return doc;
  const gone = (v: unknown) => removed(ids,object(v).bankId,object(v).cardId);
  const entries = object(doc.entries);
  const keys = Object.keys(entries).filter(k => gone(entries[k]));
  const notes = Array.isArray(doc.recoveredNotes) ? doc.recoveredNotes : [];
  const retained = notes.filter(v => !gone(v));
  if (!keys.length && notes.length === retained.length) return doc;
  const next = {...entries}, deletedEntries = {...object(doc.deletedEntries)};
  for (const key of keys) {
    const at = object(entries[key]).updatedAt;
    if (typeof at === 'string' && !(key in deletedEntries)) deletedEntries[key] = { at, base: at };
    delete next[key];
  }
  return { ...doc, ...(keys.length ? { entries: next, deletedEntries } : {}),
    ...(notes.length !== retained.length ? { recoveredNotes: retained } : {}) };
}

export function pruneRecord(value: Value, ids: Retirements): Value {
  if (!ids.size || value.deleted === true) return value;
  const direct = removed(ids,value.bankId,value.cardId);
  const filtered = pruneReviewItems(value, raw => {
    const item = object(raw), source = object(item.source);
    return removed(ids,object(item.dataset).id ?? source.bankId,object(item.card).id ?? source.cardId);
  });
  if (!direct || filtered.deleted) return filtered;
  if (['studyReview','vercelStudyReview','vercelListeningReview'].some(key => {
    const items = object(filtered[key]).items;
    return Array.isArray(items) && items.length;
  })) {
    const result = {...filtered};
    delete result.cardId;
    return result;
  }
  return {deleted:true, recordType:value.recordType, sessionId:value.sessionId};
}

export function prunePayload(kind: string, value: Value, ids: Retirements): Value {
  if (!ids.size) return value;
  if (kind==='card_state' && removed(ids,value.bankId,value.cardId)) {
    return {...value, state:{visited:false,completed:false,note:'',updatedAt:value.updatedAt}};
  }
  if (kind==='document' && value.documentKey==='annotations') {
    const document=pruneAnnotations(object(value.document),ids);
    if (document!==value.document) return {...value,document};
  }
  if (kind==='learning_record' && value.record) {
    const record=pruneRecord(object(value.record),ids);
    if (record!==value.record) return {...value,record,...(record.deleted ? {deleted:true} : {})};
  }
  return value;
}
