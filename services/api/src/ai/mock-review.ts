import { ConflictException, HttpException } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { accounts, aiMockReports, aiPointReservations } from '../database/schema';
import type { CommerceTransaction } from '../commerce/ai-usage-rules.service';
import { AiAllowanceService } from '../commerce/ai-allowance.service';
import { billableReview, type FreezeRequest, type MockIdentity } from './turbo-review';

type Owner = { accountId: string; environment: 'production' | 'sandbox' };
type Scope = Owner & { consentRevision: number };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const identity = (item: Omit<MockIdentity,'sessionId'>) => hash([item.itemId,item.source,item.questionId,item.recordingId]);
const key = ({accountId, environment}: Owner, sessionId: string) => and(eq(aiMockReports.accountId,accountId),
  eq(aiMockReports.environment,environment),eq(aiMockReports.sessionHash,hash(sessionId)));

export async function reviewPricing(tx: CommerceTransaction, owner: Owner) {
  const {accountId,environment} = owner;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'account:' + accountId}, 0))`);
  const context = await new AiAllowanceService().prepare(tx, accountId, environment, new Date());
  return { accountId, environment, available: Math.max(context.available + context.bonusAvailable, context.legacyAvailable),
    ruleVersion:context.ruleVersion, costs:context.rule.costs };
}

export async function freezeMock(tx: CommerceTransaction, scope: Scope, input: FreezeRequest) {
  const {sessionId, ready, ruleVersion, points} = input;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'learning:' + scope.accountId}, 0))`);
  const [owner] = await tx.select({ generation: accounts.aiResultGeneration }).from(accounts)
    .where(and(eq(accounts.id,scope.accountId),eq(accounts.status,'active'))).limit(1);
  if (!owner) throw new ConflictException('account_unavailable');
  const scopeHash = hash(input);
  const [prior] = await tx.select().from(aiMockReports).where(key(scope,sessionId)).limit(1);
  if (prior) {
    if (prior.generation !== owner.generation || prior.consentRevision !== scope.consentRevision || prior.scopeHash !== scopeHash)
      throw new ConflictException('mock_report_scope_changed');
    return {sessionId,points};
  }
  const quote = await reviewPricing(tx, scope);
  if (points > quote.available) throw new HttpException('insufficient_ai_points',402);
  if (new Set(ready.map(row => row.recordingId)).size !== ready.length ||
    new Set(ready.map(row => row.itemId)).size !== ready.length ||
    ready.reduce((sum,row) => sum + row.unitPoints,0) !== points ||
    quote.ruleVersion !== ruleVersion || ready.some(row => row.unitPoints !== quote.costs[billableReview(row.source.bankId,true)]))
    throw new ConflictException('mock_report_quote_changed');
  const entries = Object.fromEntries(ready.map(row => [hash(row.itemId), { identity: identity(row), limit: row.unitPoints }]));
  await tx.insert(aiMockReports).values({...scope, generation:owner.generation, sessionHash:hash(sessionId), scopeHash, entries, ruleVersion, maxPoints:points});
  return {sessionId,points};
}

// This runs inside the reservation transaction after acquiring both learning/account locks.
// A rejected claim rolls back all point allocations. One successful operation per frozen item.
export async function claimMock(tx: CommerceTransaction, scope: Scope, item: MockIdentity, operationId: string, digest: string, points: number) {
  const condition = key(scope,item.sessionId);
  const [report] = await tx.select().from(aiMockReports).where(condition).limit(1);
  const entry = report?.entries[hash(item.itemId)];
  const [owner] = await tx.select({generation:accounts.aiResultGeneration}).from(accounts).where(eq(accounts.id,scope.accountId)).limit(1);
  if (!report || !entry || report.generation !== owner?.generation || report.consentRevision !== scope.consentRevision ||
    identity(item) !== entry.identity || (entry.digest && entry.digest !== digest) || points > entry.limit)
    throw new ConflictException('mock_report_scope_changed');
  if (entry.operationId && entry.operationId !== operationId) {
    const [previous] = await tx.select({status:aiPointReservations.status,deleted:aiPointReservations.resultDeletedAt})
      .from(aiPointReservations).where(and(eq(aiPointReservations.accountId,scope.accountId),
        eq(aiPointReservations.environment,scope.environment),eq(aiPointReservations.operationId,entry.operationId))).limit(1);
    if (!previous || previous.status !== 'released' || previous.deleted) throw new ConflictException('mock_review_already_claimed');
  }
  entry.operationId = operationId;
  entry.digest = digest;
  await tx.update(aiMockReports).set({entries:report.entries}).where(condition);
}
