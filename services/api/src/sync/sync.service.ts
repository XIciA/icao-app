import { PublishedRetirements, none, pruneRecord, pruneAnnotations, prunePayload, removed, type Retirements } from './published-retirements';
import { mergeCardProgress } from './card-progress';
import { isRelocatedOldLocation } from './relocated-learning';
import { timed } from '../performance/request-performance';
import { preserveManagedAnnotations, mergeOfflineAnnotations } from '@icao/contracts/annotation-management';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type {
  CardStateMutation,
  ClearLearningDataRequest,
  DeleteAllAiResultsRequest,
  DocumentMutation,
  LearningRecordMutation,
  PrivacyDeletionResponse,
  SyncChange,
  SyncMutation,
  SyncPullResponse,
  SyncPushRequest,
  SyncPushResponse,
  SyncPushResult,
} from '@icao/contracts';
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, isNotNull, lt, ne, sql } from 'drizzle-orm';
import { z } from 'zod';

import { DatabaseService } from '../database/database.service';
import { voicePracticeReports, accounts, aiPointReservations, collaborationMedia, collaborationMediaCleanup, communityPreferences, teachingItems, teachingLinks, teachingSnapshots, learningRecords, privacyActionReceipts, profiles, syncChanges, syncMutations, userCardStates, userDocuments } from '../database/schema';
import { mergeVocabularyDocuments, vocabularyDocumentSchema, vocabularyDocumentForPolicy } from './vocabulary-document';
import { VocabularyLiveService, VOCABULARY_PUBLICATION_LOCK } from '../vocabulary/vocabulary-live.service';
import type { VocabularyMigrationPolicy } from '@icao/contracts/vocabulary-live';

import { emptyRetiredState, isRetiredCard, sanitizeRetiredAnnotations, sanitizeRetiredLearningRecord, sanitizeRetiredSyncPayload } from './retired-learning';

import { TRAINING_DOCUMENT_KEY } from '../learning-collaboration/training-key';

const VOCABULARY_DOCUMENT_KEY = 'vocabulary';
const ACCOUNT_PROFILE_KEY = 'account_profile';
const accountProfileSchema = z.object({
  displayName: z.string().trim().min(1).refine((value) => Array.from(value).length <= 24),
  target: z.enum(['icao4-first', 'icao4-recert', 'icao5-first', 'icao5-recert']),
  studyScope: z.enum(['all', 'selected', 'crash']).optional(),
  studySetup: z.enum(['pending', 'completed']).optional(),
  avatarUri: z.string().max(180_000).regex(/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+=*$/u).nullable(),
});

const stateSchema = z.object({
  visited: z.boolean(),
  completed: z.boolean(),
  selectedChoiceIndex: z.number().int().nonnegative().optional(),
  lastVisitedAt: z.string().datetime().optional(),
  recorded: z.boolean().optional(),
  recordingDurationMillis: z.number().int().nonnegative().optional(),
  tagIds: z.array(z.string()).optional(),
  highlights: z.array(z.object({
    blockId: z.union([z.enum(['question', 'reference']), z.string().regex(/^choice-\d+$/)]),
    wordIndex: z.number().int().nonnegative(),
    colorId: z.string(),
    quote: z.string(),
  })).optional(),
  note: z.string(),
  updatedAt: z.string().datetime(),
});

const cardMutationSchema = z.object({
  mutationId: z.string().min(1).max(160),
  kind: z.literal('card_state'),
  payload: z.object({
    bankId: z.string().min(1).max(100),
    topicId: z.string().min(1).max(200),
    cardId: z.string().min(1).max(200),
    state: stateSchema,
    version: z.number().int().positive(),
    updatedAt: z.string().datetime(),
  }),
});

const recordMutationSchema = z.object({
  mutationId: z.string().min(1).max(160),
  kind: z.literal('learning_record'),
  payload: z.object({
    recordId: z.string().min(1).max(200),
    record: z.record(z.string(), z.unknown()).optional(),
    deleted: z.boolean().optional(),
    aiResultGeneration: z.number().int().nonnegative().optional(),
    occurredAt: z.string().datetime(),
    version: z.number().int().positive().optional(),
    updatedAt: z.string().datetime().optional(),
  }).refine((payload) => payload.deleted === true || payload.record !== undefined),
});

const documentMutationSchema = z.object({
  mutationId: z.string().min(1).max(160),
  kind: z.literal('document'),
  payload: z.object({
    documentKey: z.string().min(1).max(100),
    document: z.record(z.string(), z.unknown()),
    version: z.number().int().positive(),
    updatedAt: z.string().datetime(),
  }),
});

const pushSchema = z.object({
  ownerUserId: z.string().uuid().optional(),
  cursor: z.number().int().nonnegative().optional(),
  dataGeneration: z.number().int().nonnegative().optional(),
  aiResultGeneration: z.number().int().nonnegative().optional(),
  mutations: z.array(z.discriminatedUnion('kind', [cardMutationSchema, recordMutationSchema, documentMutationSchema])).max(100),
});

const privacyDeletionResponseSchema = z.object({
  aiResultGeneration: z.number().int().nonnegative(),
  dataGeneration: z.number().int().nonnegative(),
  deletedCount: z.number().int().nonnegative(),
});

type PrivacyAction = 'delete_all_ai_results' | 'clear_learning_data';
type PrivacyActionRequest = DeleteAllAiResultsRequest | ClearLearningDataRequest;

function hashMutation(mutation: SyncMutation) {
  return createHash('sha256').update(JSON.stringify(mutation)).digest('hex');
}

function hashPrivacyRequest(action: PrivacyAction, request: PrivacyActionRequest) {
  return createHash('sha256').update(JSON.stringify({
    action,
    confirmation: request.confirmation,
    idempotencyKey: request.idempotencyKey,
  })).digest('hex');
}

function entityKey(mutation: CardStateMutation) {
  return [mutation.payload.bankId, mutation.payload.topicId, mutation.payload.cardId].join(':');
}

@Injectable()
export class SyncService {
  private readonly published = new PublishedRetirements();
  constructor(private readonly database: DatabaseService, private readonly liveVocabulary: VocabularyLiveService) {}

  async push(userId: string, raw: SyncPushRequest): Promise<SyncPushResponse> {
    const parsed = pushSchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('invalid_sync_payload');
    if (parsed.data.ownerUserId && parsed.data.ownerUserId !== userId) throw new ConflictException('sync_user_mismatch');

    const response = await timed('sync.push.transaction', () => this.database.db.transaction(async (tx) => {
      const hasVocabulary = parsed.data.mutations.some(mutation => mutation.kind === 'document' && mutation.payload.documentKey === VOCABULARY_DOCUMENT_KEY);
      if (hasVocabulary) await timed('sync.lock', () => tx.execute(sql`select pg_advisory_xact_lock(${VOCABULARY_PUBLICATION_LOCK})`));
      const policy = hasVocabulary ? (await this.liveVocabulary.get(tx)).policy : undefined;
      await timed('sync.lock', () => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`learning:${userId}`}, 0))`));
      const [account] = await tx.select({
        aiResultGeneration: accounts.aiResultGeneration,
        dataGeneration: accounts.learningDataGeneration,
      }).from(accounts).where(eq(accounts.id, userId)).limit(1);
      if (!account) throw new ConflictException('sync_user_mismatch');
      const requestedDataGeneration = parsed.data.dataGeneration ?? 0;
      const requestedAiResultGeneration = parsed.data.aiResultGeneration ?? 0;
      if (requestedDataGeneration !== account.dataGeneration) {
        return {
          aiResultGeneration: account.aiResultGeneration,
          dataGeneration: account.dataGeneration,
          resetLearningData: true as const,
          results: parsed.data.mutations.map((mutation) => ({
            mutationId: mutation.mutationId,
            status: 'discarded' as const,
          })),
        };
      }
      await tx.insert(profiles).values({ userId }).onConflictDoNothing();
      const {ids} = await this.published.read(tx);
      const output: SyncPushResult[] = [];
      for (const mutation of parsed.data.mutations as SyncMutation[]) {
        const isAiResult = mutation.kind === 'learning_record'
          && mutation.payload.deleted !== true && mutation.payload.record?.recordType === 'ai_result';
        if (isAiResult && requestedAiResultGeneration !== account.aiResultGeneration) {
          output.push({ mutationId: mutation.mutationId, status: 'discarded' });
          continue;
        }
        const payloadHash = hashMutation(mutation);
        const [existingMutation] = await tx.select().from(syncMutations).where(and(
          eq(syncMutations.userId, userId),
          eq(syncMutations.mutationId, mutation.mutationId),
        )).limit(1);
        if (existingMutation) {
          if (existingMutation.payloadHash !== payloadHash) throw new ConflictException('mutation_id_reused');
          const previous = existingMutation.result as SyncPushResult | null;
          output.push({ ...(previous ?? { mutationId: mutation.mutationId, status: 'duplicate' }), ...(previous?.authoritative ? { authoritative: prunePayload(mutation.kind, sanitizeRetiredSyncPayload(mutation.kind, previous.authoritative as Record<string, unknown>, policy), ids) as SyncPushResult['authoritative'] } : {}), status: 'duplicate' });
          continue;
        }

        const result = mutation.kind === 'card_state'
          ? await this.applyCardState(tx, userId, mutation, ids)
          : mutation.kind === 'learning_record'
            ? await this.applyLearningRecord(tx, userId, mutation, account.aiResultGeneration, ids)
            : await this.applyDocument(tx, userId, mutation, policy, ids);
        await tx.insert(syncMutations).values({
          userId,
          mutationId: mutation.mutationId,
          kind: mutation.kind,
          payloadHash,
          result,
        });
        output.push(result);
      }
      return {
        aiResultGeneration: account.aiResultGeneration,
        dataGeneration: account.dataGeneration,
        resetAiResults: requestedAiResultGeneration !== account.aiResultGeneration,
        results: output,
      };
    }));

    return {
      ...response,
      cursor: response.resetLearningData ? parsed.data.cursor ?? 0 : await this.latestCursor(userId),
    };
  }

  private async applyCardState(
    tx: Parameters<Parameters<typeof this.database.db.transaction>[0]>[0],
    userId: string,
    mutation: CardStateMutation,
    ids: Retirements = none,
  ): Promise<SyncPushResult> {
    const target = and(
      eq(userCardStates.userId, userId),
      eq(userCardStates.bankId, mutation.payload.bankId),
      eq(userCardStates.topicId, mutation.payload.topicId),
      eq(userCardStates.cardId, mutation.payload.cardId),
    );
    const [current] = await tx.select().from(userCardStates).where(target).limit(1);
    if (removed(ids,mutation.payload.bankId,mutation.payload.cardId) || isRetiredCard(mutation.payload.bankId, mutation.payload.cardId) || isRelocatedOldLocation(mutation.payload.bankId, mutation.payload.topicId, mutation.payload.cardId)) {
      const version = Math.max(mutation.payload.version, (current?.version ?? 0) + 1);
      const updatedAt = new Date();
      const state = emptyRetiredState(updatedAt.toISOString());
      const values = { userId, bankId: mutation.payload.bankId, topicId: mutation.payload.topicId, cardId: mutation.payload.cardId, state, version, updatedAt };
      if (current) await tx.update(userCardStates).set(values).where(target);
      else await tx.insert(userCardStates).values(values);
      const payload = { ...mutation.payload, state, version, updatedAt: updatedAt.toISOString() };
      await tx.insert(syncChanges).values({ userId, kind: mutation.kind, entityKey: entityKey(mutation), payload, version });
      return { mutationId: mutation.mutationId, status: 'accepted', authoritative: payload };
    }

    if (current && mutation.payload.version <= current.version) {
      const currentState = current.state as CardStateMutation['payload']['state'];
      const merged = mergeCardProgress(currentState, mutation.payload.state, false);
      const gainedProgress = merged.visited !== currentState.visited
        || merged.completed !== currentState.completed || merged.lastVisitedAt !== currentState.lastVisitedAt;
      if (gainedProgress) {
        const updatedAt = new Date();
        const version = current.version + 1;
        const state = {
          ...merged,
          updatedAt: updatedAt.toISOString(),
        };
        await tx.update(userCardStates).set({ state, version, updatedAt }).where(target);
        const payload = {
          bankId: current.bankId,
          topicId: current.topicId,
          cardId: current.cardId,
          state,
          version,
          updatedAt: updatedAt.toISOString(),
        };
        await tx.insert(syncChanges).values({
          userId,
          kind: mutation.kind,
          entityKey: entityKey(mutation),
          payload,
          version,
        });
        return { mutationId: mutation.mutationId, status: 'conflict', authoritative: payload };
      }
      return {
        mutationId: mutation.mutationId,
        status: 'conflict',
        authoritative: {
          bankId: current.bankId,
          topicId: current.topicId,
          cardId: current.cardId,
          state: currentState,
          version: current.version,
          updatedAt: current.updatedAt.toISOString(),
        },
      };
    }

    const updatedAt = new Date(mutation.payload.updatedAt);
    const state = current
      ? { ...mergeCardProgress(current.state as CardStateMutation['payload']['state'], mutation.payload.state, true), updatedAt: updatedAt.toISOString() }
      : mergeCardProgress(mutation.payload.state, mutation.payload.state, true);
    const values = {
      userId,
      bankId: mutation.payload.bankId,
      topicId: mutation.payload.topicId,
      cardId: mutation.payload.cardId,
      state,
      version: mutation.payload.version,
      updatedAt,
    };
    if (current) await tx.update(userCardStates).set(values).where(target);
    else await tx.insert(userCardStates).values(values);
    const payload = { ...mutation.payload, state, updatedAt: values.updatedAt.toISOString() };
    await tx.insert(syncChanges).values({
      userId,
      kind: mutation.kind,
      entityKey: entityKey(mutation),
      payload,
      version: mutation.payload.version,
    });
    return { mutationId: mutation.mutationId, status: 'accepted', authoritative: payload };
  }

  private async applyLearningRecord(
    tx: Parameters<Parameters<typeof this.database.db.transaction>[0]>[0],
    userId: string,
    mutation: LearningRecordMutation,
    aiResultGeneration: number,
    ids: Retirements = none,
  ): Promise<SyncPushResult> {
    if (mutation.payload.record && mutation.payload.deleted !== true) {
      const record = sanitizeRetiredLearningRecord(mutation.payload.record);
      mutation = { ...mutation, payload: { ...mutation.payload, record, ...(record.deleted ? { deleted: true } : {}) } };
    }
    const target = and(
      eq(learningRecords.userId, userId),
      eq(learningRecords.clientRecordId, mutation.payload.recordId),
    );
    let version = mutation.payload.version ?? 1;
    const occurredAt = new Date(mutation.payload.occurredAt);
    const updatedAt = new Date(mutation.payload.updatedAt ?? mutation.payload.occurredAt);
    const deleting = mutation.payload.deleted === true;
    const [current] = await tx.select().from(learningRecords).where(target).limit(1);
    const descriptor = { ...(current?.payload as Record<string, unknown> ?? {}), ...mutation.payload.record };
    const incomingIsAiResult = descriptor.recordType === 'ai_result';
    // A retired snapshot is not an explicit user deletion. Never upgrade its
    // version or cascade it to unrelated children of a mixed session.
    const incomingRecord = deleting ? { deleted: true, recordType: descriptor.recordType, sessionId: descriptor.sessionId } : pruneRecord(mutation.payload.record!,ids);
    // Deletion wins over an offline copy with an older entity version.
    if (deleting) version = Math.max(version, (current?.version ?? 0) + 1);
    if (!deleting && incomingIsAiResult && typeof descriptor.sessionId === 'string') {
      const [deletedSession] = await tx.select().from(learningRecords).where(and(
        eq(learningRecords.userId, userId),
        sql`${learningRecords.payload}->>'sessionId' = ${descriptor.sessionId}`,
        sql`${learningRecords.payload}->>'deleted' = 'true'`,
        sql`coalesce(${learningRecords.payload}->>'recordType', '') <> 'ai_result'`,
      )).limit(1);
      if (deletedSession) return { mutationId: mutation.mutationId, status: 'discarded', authoritative: {
        recordId: mutation.payload.recordId, deleted: true, aiResultGeneration,
        occurredAt: mutation.payload.occurredAt, updatedAt: deletedSession.updatedAt.toISOString(), version,
      } };
    }
    if (!deleting && incomingRecord.deleted && current && !pruneRecord(current.payload as Record<string, unknown>,ids).deleted) {
      return {mutationId:mutation.mutationId, status:'conflict', authoritative: {
        recordId:current.clientRecordId,record:pruneRecord(current.payload as Record<string,unknown>,ids),
        occurredAt:current.occurredAt.toISOString(),version:current.version,updatedAt:current.updatedAt.toISOString(),
        ...(incomingIsAiResult ? {aiResultGeneration} : {}) }};
    }
    const currentDeleted = (current?.payload as { deleted?: unknown } | undefined)?.deleted === true;
    if (currentDeleted && !deleting) {
      // Old devices may carry versions newer than the deletion. Advance the
      // tombstone so those clients actually apply it instead of skipping it.
      const tombstoneVersion = Math.max(current!.version, version);
      if (tombstoneVersion > current!.version) {
        await tx.update(learningRecords).set({ version: tombstoneVersion, updatedAt: new Date() }).where(target);
      }
      return {
        mutationId: mutation.mutationId, status: 'conflict',
        authoritative: { recordId: current!.clientRecordId, deleted: true,
          record: current!.payload as Record<string, unknown>,
          ...(incomingIsAiResult ? { aiResultGeneration } : {}),
          occurredAt: current!.occurredAt.toISOString(), version: tombstoneVersion,
          updatedAt: new Date().toISOString() },
      };
    }
    const values = {
      userId,
      clientRecordId: mutation.payload.recordId,
      payload: incomingRecord,
      occurredAt,
      version,
      updatedAt,
    };
    const [applied] = await tx.insert(learningRecords).values(values).onConflictDoUpdate({
      target: [learningRecords.userId, learningRecords.clientRecordId],
      set: {
        payload: values.payload,
        occurredAt: values.occurredAt,
        version: values.version,
        updatedAt: values.updatedAt,
      },
      setWhere: lt(learningRecords.version, version),
    }).returning();
    if (!applied) {
      const [current] = await tx.select().from(learningRecords).where(target).limit(1);
      if (!current) throw new ConflictException('learning_record_conflict');
      const currentIsAiResult = (current.payload as { recordType?: unknown }).recordType === 'ai_result';
      return {
        mutationId: mutation.mutationId,
        status: 'conflict',
        authoritative: {
          recordId: current.clientRecordId,
          ...((current.payload as { deleted?: unknown }).deleted === true
            ? { deleted: true as const, record: current.payload as Record<string, unknown> }
            : { record: pruneRecord(current.payload as Record<string, unknown>,ids) }),
          ...(currentIsAiResult ? { aiResultGeneration } : {}),
          occurredAt: current.occurredAt.toISOString(),
          version: current.version,
          updatedAt: current.updatedAt.toISOString(),
        },
      };
    }
    const payload = {
      recordId: applied.clientRecordId,
      ...(incomingRecord.deleted ? { deleted: true as const, record: applied.payload as Record<string, unknown> } : { record: applied.payload as Record<string, unknown> }),
      ...(incomingIsAiResult ? { aiResultGeneration } : {}),
      occurredAt: applied.occurredAt.toISOString(),
      version: applied.version,
      updatedAt: applied.updatedAt.toISOString(),
    };
    if (deleting) {
      if (incomingIsAiResult) await this.deleteOperationResult(tx, userId, descriptor);
      await this.scrubRecordSyncPayloads(tx, userId, applied.clientRecordId, payload);
      if (!incomingIsAiResult && typeof descriptor.sessionId === 'string') {
        const children = await tx.select().from(learningRecords).where(and(
          eq(learningRecords.userId, userId),
          sql`${learningRecords.payload}->>'sessionId' = ${descriptor.sessionId}`,
          sql`${learningRecords.payload}->>'recordType' = 'ai_result'`,
          sql`coalesce(${learningRecords.payload}->>'deleted', 'false') <> 'true'`,
        ));
        for (const child of children) await this.writeAiResultTombstone(tx, userId, child, aiResultGeneration);
      }
    }
    await tx.insert(syncChanges).values({
      userId,
      kind: mutation.kind,
      entityKey: applied.clientRecordId,
      payload,
      version: applied.version,
    });
    return {
      mutationId: mutation.mutationId,
      status: 'accepted',
      authoritative: {
        recordId: applied.clientRecordId,
        ...(incomingRecord.deleted ? { deleted: true as const, record: applied.payload as Record<string, unknown> } : { record: applied.payload as Record<string, unknown> }),
        ...(incomingIsAiResult ? { aiResultGeneration } : {}),
        occurredAt: applied.occurredAt.toISOString(),
        version: applied.version,
        updatedAt: applied.updatedAt.toISOString(),
      },
    };
  }

  private async applyDocument(
    tx: Parameters<Parameters<typeof this.database.db.transaction>[0]>[0],
    userId: string,
    mutation: DocumentMutation,
    policy?: VocabularyMigrationPolicy,
    ids: Retirements = none,
  ): Promise<SyncPushResult> {
    if (mutation.payload.documentKey === 'legal-consent' || mutation.payload.documentKey === TRAINING_DOCUMENT_KEY) throw new BadRequestException('reserved_document_key');
    if (mutation.payload.documentKey === ACCOUNT_PROFILE_KEY) {
      const profile = accountProfileSchema.safeParse(mutation.payload.document);
      if (!profile.success) throw new BadRequestException('invalid_account_profile');
      mutation = { ...mutation, payload: { ...mutation.payload, document: profile.data } };
    }
    if (mutation.payload.documentKey === VOCABULARY_DOCUMENT_KEY) {
      return this.applyVocabularyDocument(tx, userId, mutation, policy);
    }
    const target = and(
      eq(userDocuments.userId, userId),
      eq(userDocuments.documentKey, mutation.payload.documentKey),
    );
    const [current] = await tx.select().from(userDocuments).where(target).limit(1);
    // Older installed clients still send profile edits without the new field.
    if (mutation.payload.documentKey === ACCOUNT_PROFILE_KEY && mutation.payload.document.studyScope === undefined) {
      const previousScope = (current?.payload as Record<string, unknown> | undefined)?.studyScope;
      if (previousScope === 'all' || previousScope === 'selected' || previousScope === 'crash') {
        mutation = { ...mutation, payload: { ...mutation.payload, document: { ...mutation.payload.document, studyScope: previousScope } } };
      }
    }
    // Completion is monotonic; old clients must not remove or resurrect setup.
    if (mutation.payload.documentKey === ACCOUNT_PROFILE_KEY) {
      const previousSetup = (current?.payload as Record<string, unknown> | undefined)?.studySetup;
      if (previousSetup === 'completed' || (previousSetup === 'pending' && mutation.payload.document.studySetup === undefined)) {
        mutation = { ...mutation, payload: { ...mutation.payload, document: { ...mutation.payload.document, studySetup: previousSetup } } };
      }
    }
    if (current && mutation.payload.documentKey === ACCOUNT_PROFILE_KEY
      && mutation.payload.version <= current.version
      && mutation.payload.document.studySetup === 'completed'
      && (current.payload as Record<string, unknown>).studySetup === 'pending') {
      // A delayed completion may merge without reverting newer profile choices.
      mutation = { ...mutation, payload: { ...mutation.payload, version: current.version + 1,
        document: { ...(current.payload as Record<string, unknown>), studySetup: 'completed' } } };
    }
    if (mutation.payload.documentKey === 'annotations' && mutation.payload.document.offlineMerge === true) {
      mutation = { ...mutation, payload: { ...mutation.payload,
        version: Math.max(mutation.payload.version, (current?.version ?? 0) + 1),
        document: mergeOfflineAnnotations((current?.payload ?? {}) as Record<string, unknown>, mutation.payload.document) } };
    }
    if (current && mutation.payload.version <= current.version) {
      return {
        mutationId: mutation.mutationId,
        status: 'conflict',
        authoritative: {
          documentKey: current.documentKey,
          document: mutation.payload.documentKey === 'annotations' ? pruneAnnotations(sanitizeRetiredAnnotations(current.payload as Record<string, unknown>),ids) : current.payload as Record<string, unknown>,
          version: current.version,
          updatedAt: current.updatedAt.toISOString(),
        },
      };
    }
    if (mutation.payload.documentKey === 'annotations') {
      mutation = { ...mutation, payload: { ...mutation.payload, document: pruneAnnotations(sanitizeRetiredAnnotations(preserveManagedAnnotations(current?.payload as Record<string, unknown> | undefined, mutation.payload.document)),ids) } };
    }
    const values = {
      userId,
      documentKey: mutation.payload.documentKey,
      payload: mutation.payload.document,
      version: mutation.payload.version,
      updatedAt: new Date(mutation.payload.updatedAt),
    };
    if (current) await tx.update(userDocuments).set(values).where(target);
    else await tx.insert(userDocuments).values(values);
    const payload = { ...mutation.payload, updatedAt: values.updatedAt.toISOString() };
    await tx.insert(syncChanges).values({
      userId,
      kind: mutation.kind,
      entityKey: mutation.payload.documentKey,
      payload,
      version: mutation.payload.version,
    });
    return { mutationId: mutation.mutationId, status: 'accepted', authoritative: payload };
  }

  private async applyVocabularyDocument(
    tx: Parameters<Parameters<typeof this.database.db.transaction>[0]>[0],
    userId: string,
    mutation: DocumentMutation,
    policy?: VocabularyMigrationPolicy,
  ): Promise<SyncPushResult> {
    const incoming = vocabularyDocumentSchema.safeParse(mutation.payload.document);
    if (!incoming.success) throw new BadRequestException('invalid_vocabulary_document');
    const target = and(
      eq(userDocuments.userId, userId),
      eq(userDocuments.documentKey, VOCABULARY_DOCUMENT_KEY),
    );
    const [current] = await tx.select().from(userDocuments).where(target).limit(1);
    const document = current
      ? mergeVocabularyDocuments(current.payload, mutation.payload.document, policy)
      : vocabularyDocumentForPolicy(mutation.payload.document, policy);
    const version = current ? Math.max(current.version + 1, mutation.payload.version) : mutation.payload.version;
    const updatedAt = new Date(document.updatedAt);
    const values = {
      userId,
      documentKey: VOCABULARY_DOCUMENT_KEY,
      payload: document,
      version,
      updatedAt,
    };
    if (current) await tx.update(userDocuments).set(values).where(target);
    else await tx.insert(userDocuments).values(values);
    const payload = {
      documentKey: VOCABULARY_DOCUMENT_KEY,
      document,
      version,
      updatedAt: updatedAt.toISOString(),
    };
    await tx.insert(syncChanges).values({
      userId,
      kind: mutation.kind,
      entityKey: VOCABULARY_DOCUMENT_KEY,
      payload,
      version,
    });
    return {
      mutationId: mutation.mutationId,
      status: current && mutation.payload.version <= current.version ? 'conflict' : 'accepted',
      authoritative: payload,
    };
  }

  async pull(userId: string, rawCursor?: string, ownerUserId?: string): Promise<SyncPullResponse> {
    if (ownerUserId && ownerUserId !== userId) throw new ConflictException('sync_user_mismatch');
    const cursor = rawCursor === undefined ? 0 : Number(rawCursor);
    if (!Number.isSafeInteger(cursor) || cursor < 0) throw new BadRequestException('invalid_sync_cursor');
    return timed('sync.pull.transaction', () => this.database.db.transaction(async (tx) => {
      await timed('sync.lock', () => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`learning:${userId}`}, 0))`));
      const limit = 200;
      const [account] = await tx.select({
        aiResultGeneration: accounts.aiResultGeneration,
        dataGeneration: accounts.learningDataGeneration,
      }).from(accounts).where(eq(accounts.id, userId)).limit(1);
      if (!account) throw new ConflictException('sync_user_mismatch');
      // Pull is a state restore, not an event replay. Sending superseded snapshots
      // makes a clean installation visibly walk through every historical version.
      // Compact before pagination, retaining the latest tombstone as well as writes.
      // The global sequence still fences pagination and subsequent incremental pulls.
      const latest = tx.selectDistinctOn([syncChanges.kind, syncChanges.entityKey]).from(syncChanges)
        .where(and(eq(syncChanges.userId, userId), gt(syncChanges.sequence, cursor)))
        .orderBy(syncChanges.kind, syncChanges.entityKey, desc(syncChanges.sequence)).as('latest_changes');
      const rows = await tx.select().from(latest).orderBy(asc(latest.sequence)).limit(limit + 1);
      const page = rows.slice(0, limit);
      const hasVocabulary = page.some(row => row.kind === 'document' && (row.payload as Record<string, unknown>).documentKey === VOCABULARY_DOCUMENT_KEY);
      const policy = hasVocabulary ? (await this.liveVocabulary.get(tx)).policy : undefined;
      const ids = page.length || cursor === 0 ? (await this.published.read(tx)).ids : none;
      const changes: SyncChange[] = page.map((row) => ({
        cursor: row.sequence,
        kind: row.kind as SyncChange['kind'],
        entityKey: row.entityKey,
        payload: prunePayload(row.kind,sanitizeRetiredSyncPayload(row.kind, row.payload as Record<string, unknown>, policy),ids),
        version: row.version,
        changedAt: row.createdAt.toISOString(),
      }));
      const bootstrapChanges: SyncChange[] = [];
      if (cursor === 0) {
        // Restore the latest session first without skipping any ordinary cursor pages.
        // Canonical rows exclude tombstones/AI children and include their full saved detail.
        const [recent] = await tx.select().from(learningRecords).where(and(
          eq(learningRecords.userId, userId),
          sql`coalesce(${learningRecords.payload}->>'deleted', 'false') <> 'true'`,
          sql`${learningRecords.payload}->>'recordType' is distinct from 'ai_result'`,
        )).orderBy(desc(learningRecords.occurredAt), desc(learningRecords.clientRecordId)).limit(1);
        if (recent) bootstrapChanges.push({ cursor: 0, kind: 'learning_record', entityKey: recent.clientRecordId,
          payload: sanitizeRetiredSyncPayload('learning_record', { recordId: recent.clientRecordId, record: recent.payload,
            occurredAt: recent.occurredAt.toISOString(), updatedAt: recent.updatedAt.toISOString(), version: recent.version }),
          version: recent.version, changedAt: recent.updatedAt.toISOString() });
        // Ordinary topic practice resumes from lastVisitedAt. One latest location per
        // bank makes the five recent positions usable while older progress restores.
        const recentCards = await tx.selectDistinctOn([userCardStates.bankId]).from(userCardStates).where(and(
          eq(userCardStates.userId, userId),
          inArray(userCardStates.bankId, ['listening', 'sentences900', 'radiotelephony', 'storytelling', 'opi']),
          sql`${userCardStates.state}->>'visited' = 'true'`,
        )).orderBy(userCardStates.bankId,
          desc(sql`coalesce(${userCardStates.state}->>'lastVisitedAt', ${userCardStates.state}->>'updatedAt', '')`), desc(userCardStates.updatedAt));
        for (const card of recentCards) bootstrapChanges.push({ cursor: 0, kind: 'card_state', entityKey: `${card.bankId}:${card.topicId}:${card.cardId}`,
          payload: sanitizeRetiredSyncPayload('card_state', { bankId: card.bankId, topicId: card.topicId, cardId: card.cardId, state: card.state,
            updatedAt: card.updatedAt.toISOString(), version: card.version }), version: card.version, changedAt: card.updatedAt.toISOString() });
      }
      return {
        ...(cursor === 0 ? { bootstrapChanges: bootstrapChanges.map(change => ({...change,payload:prunePayload(change.kind,change.payload,ids)})) } : {}),
        changes,
        cursor: changes.at(-1)?.cursor ?? cursor,
        hasMore: rows.length > limit,
        dataGeneration: account.dataGeneration,
        aiResultGeneration: account.aiResultGeneration,
      };
    }));
  }

  async deleteAiResult(userId: string, recordId: string): Promise<PrivacyDeletionResponse> {
    return this.database.db.transaction(async (tx) => {
      await timed('sync.lock', () => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`learning:${userId}`}, 0))`));
      const [account] = await tx.select({
        aiResultGeneration: accounts.aiResultGeneration,
        dataGeneration: accounts.learningDataGeneration,
      }).from(accounts).where(eq(accounts.id, userId)).limit(1);
      if (!account) throw new ConflictException('sync_user_mismatch');
      const target = and(eq(learningRecords.userId, userId), eq(learningRecords.clientRecordId, recordId));
      const [record] = await tx.select().from(learningRecords).where(target).limit(1);
      if (!record || (record.payload as { recordType?: unknown }).recordType !== 'ai_result') {
        return { ...account, deletedCount: 0 };
      }
      if ((record.payload as { deleted?: unknown }).deleted === true) {
        return { ...account, deletedCount: 0 };
      }
      await this.writeAiResultTombstone(tx, userId, record, account.aiResultGeneration);
      return { ...account, deletedCount: 1 };
    });
  }

  async deleteAllAiResults(
    userId: string,
    request: DeleteAllAiResultsRequest,
  ): Promise<PrivacyDeletionResponse> {
    return this.withPrivacyDeletionReceipt(userId, 'delete_all_ai_results', request, async (tx) => {
      const [account] = await tx.update(accounts).set({
        aiResultGeneration: sql`${accounts.aiResultGeneration} + 1`,
        updatedAt: new Date(),
      }).where(eq(accounts.id, userId)).returning({
        aiResultGeneration: accounts.aiResultGeneration,
        dataGeneration: accounts.learningDataGeneration,
      });
      if (!account) throw new ConflictException('sync_user_mismatch');
      await tx.update(aiPointReservations).set({ resultPayload: null, resultDeletedAt: new Date() }).where(eq(aiPointReservations.accountId, userId));
      await tx.execute(sql`update ${voicePracticeReports} set data = jsonb_set(jsonb_set(data - 'overall', '{attempts}', coalesce((select jsonb_agg(a - 'analysis' - 'analysisError') from jsonb_array_elements(data->'attempts') a), '[]'::jsonb)), '{questions}', coalesce((select jsonb_agg(q - 'explanation') from jsonb_array_elements(data->'questions') q), '[]'::jsonb)) where user_id = ${userId} and deleted_at is null`);
      const records = await tx.select().from(learningRecords).where(and(
        eq(learningRecords.userId, userId),
        sql`${learningRecords.payload}->>'recordType' = 'ai_result'`,
        sql`coalesce(${learningRecords.payload}->>'deleted', 'false') <> 'true'`,
      ));
      for (const record of records) {
        await this.writeAiResultTombstone(tx, userId, record, account.aiResultGeneration);
      }
      return { ...account, deletedCount: records.length };
    });
  }

  async clearLearningData(
    userId: string,
    request: ClearLearningDataRequest,
  ): Promise<PrivacyDeletionResponse> {
    return this.withPrivacyDeletionReceipt(userId, 'clear_learning_data', request, async (tx) => {
      const [account] = await tx.update(accounts).set({
        learningDataGeneration: sql`${accounts.learningDataGeneration} + 1`,
        aiResultGeneration: sql`${accounts.aiResultGeneration} + 1`,
        updatedAt: new Date(),
      }).where(eq(accounts.id, userId)).returning({
        aiResultGeneration: accounts.aiResultGeneration,
        dataGeneration: accounts.learningDataGeneration,
      });
      if (!account) throw new ConflictException('sync_user_mismatch');
      await tx.update(aiPointReservations).set({ resultPayload: null, resultDeletedAt: new Date() }).where(eq(aiPointReservations.accountId, userId));
      await tx.update(voicePracticeReports).set({data:{},deletedAt:new Date(),revision:sql`${voicePracticeReports.revision} + 1`}).where(eq(voicePracticeReports.userId,userId));
      const cards = await tx.delete(userCardStates)
        .where(eq(userCardStates.userId, userId)).returning({ userId: userCardStates.userId });
      const records = await tx.delete(learningRecords)
        .where(eq(learningRecords.userId, userId)).returning({ id: learningRecords.id });
      const documents = await tx.delete(userDocuments)
        .where(and(eq(userDocuments.userId, userId), ne(userDocuments.documentKey, ACCOUNT_PROFILE_KEY), ne(userDocuments.documentKey, 'legal-consent'))).returning({ userId: userDocuments.userId });
      // Serialize against explicit student sharing before withdrawing its snapshot.
      await tx.select({ studentId: teachingLinks.studentId }).from(teachingLinks)
        .where(eq(teachingLinks.studentId, userId)).for('update');
      await tx.delete(teachingSnapshots).where(eq(teachingSnapshots.studentId, userId));
      await tx.update(teachingLinks).set({ sharedAt: null }).where(eq(teachingLinks.studentId, userId));
      // Clearing learning content must not silently turn account-wide sharing back on.
      await tx.delete(communityPreferences).where(and(eq(communityPreferences.userId, userId), ne(communityPreferences.bankId, '*')));
      // Preserve recordings already delivered in a question or homework snapshot.
      // The account lock also serializes media upload and teaching-item submission.
      const obsoleteMedia = await tx.select({ id: collaborationMedia.id, objectKey: collaborationMedia.objectKey })
        .from(collaborationMedia).where(and(
          eq(collaborationMedia.userId, userId), isNotNull(collaborationMedia.bankId),
          sql`not exists (select 1 from ${teachingItems}
            where ${teachingItems.kind} in ('question', 'homework') and (
              jsonb_path_exists(${teachingItems.data}, '$.**.mediaIds[*] ? (@ == $id)'::jsonpath,
                jsonb_build_object('id', ${collaborationMedia.id}::text))
              or jsonb_path_exists(${teachingItems.data}, '$.**.recordingIds[*] ? (@ == $id)'::jsonpath,
                jsonb_build_object('id', ${collaborationMedia.id}::text))))`,
        ));
      for (let offset = 0; offset < obsoleteMedia.length; offset += 200) {
        const batch = obsoleteMedia.slice(offset, offset + 200);
        await tx.insert(collaborationMediaCleanup).values(batch.map(({ objectKey }) => ({ objectKey }))).onConflictDoNothing();
        await tx.delete(collaborationMedia).where(inArray(collaborationMedia.id, batch.map(({ id }) => id)));
      }
      await tx.delete(syncMutations).where(eq(syncMutations.userId, userId));
      await tx.delete(syncChanges).where(eq(syncChanges.userId, userId));
      // Account identity/profile is independent of learning reset generations.
      const [profile] = await tx.select().from(userDocuments).where(and(
        eq(userDocuments.userId, userId), eq(userDocuments.documentKey, ACCOUNT_PROFILE_KEY),
      )).limit(1);
      if (profile) await tx.insert(syncChanges).values({ userId, kind: 'document', entityKey: ACCOUNT_PROFILE_KEY,
        payload: { documentKey: ACCOUNT_PROFILE_KEY, document: profile.payload, version: profile.version, updatedAt: profile.updatedAt.toISOString() },
        version: profile.version,
      });
      return { ...account, deletedCount: cards.length + records.length + documents.length };
    });
  }

  private async withPrivacyDeletionReceipt(
    userId: string,
    action: PrivacyAction,
    request: PrivacyActionRequest,
    operation: (
      tx: Parameters<Parameters<typeof this.database.db.transaction>[0]>[0],
    ) => Promise<PrivacyDeletionResponse>,
  ): Promise<PrivacyDeletionResponse> {
    const requestHash = hashPrivacyRequest(action, request);
    return this.database.db.transaction(async (tx) => {
      await timed('sync.lock', () => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`learning:${userId}`}, 0))`));
      const target = and(
        eq(privacyActionReceipts.accountId, userId),
        eq(privacyActionReceipts.action, action),
        eq(privacyActionReceipts.idempotencyKey, request.idempotencyKey),
      );
      const [existing] = await tx.select().from(privacyActionReceipts).where(target).limit(1);
      if (existing) {
        if (existing.requestHash !== requestHash) throw new ConflictException('privacy_idempotency_conflict');
        const result = privacyDeletionResponseSchema.safeParse(existing.result);
        if (!result.success) throw new Error('privacy_idempotency_result_invalid');
        return result.data;
      }
      const result = await operation(tx);
      await tx.insert(privacyActionReceipts).values({
        accountId: userId,
        action,
        idempotencyKey: request.idempotencyKey,
        requestHash,
        result,
      });
      return result;
    });
  }

  private async deleteOperationResult(
    tx: Parameters<Parameters<typeof this.database.db.transaction>[0]>[0],
    userId: string, record: Record<string, unknown>,
  ) {
    const operation = record.aiOperation as { operationId?: unknown; environment?: unknown } | undefined;
    if (!operation || typeof operation.operationId !== 'string' || (operation.environment !== 'production' && operation.environment !== 'sandbox')) return;
    await tx.update(aiPointReservations).set({ resultPayload: null, resultDeletedAt: new Date() }).where(and(
      eq(aiPointReservations.accountId, userId), eq(aiPointReservations.operationId, operation.operationId),
      eq(aiPointReservations.environment, operation.environment),
    ));
  }

  private async writeAiResultTombstone(
    tx: Parameters<Parameters<typeof this.database.db.transaction>[0]>[0],
    userId: string,
    record: typeof learningRecords.$inferSelect,
    aiResultGeneration: number,
  ) {
    await this.deleteOperationResult(tx, userId, record.payload as Record<string, unknown>);
    const version = record.version + 1;
    const updatedAt = new Date();
    const authoritative = {
      recordId: record.clientRecordId,
      deleted: true as const,
      aiResultGeneration,
      occurredAt: record.occurredAt.toISOString(),
      version,
      updatedAt: updatedAt.toISOString(),
    };
    await tx.update(learningRecords).set({
      payload: { deleted: true, recordType: 'ai_result', sessionId: (record.payload as Record<string, unknown>).sessionId },
      version,
      updatedAt,
    }).where(and(
      eq(learningRecords.userId, userId),
      eq(learningRecords.clientRecordId, record.clientRecordId),
    ));
    await this.scrubRecordSyncPayloads(tx, userId, record.clientRecordId, authoritative);
    await tx.insert(syncChanges).values({
      userId,
      kind: 'learning_record',
      entityKey: record.clientRecordId,
      payload: authoritative,
      version,
    });
  }

  private async scrubRecordSyncPayloads(
    tx: Parameters<Parameters<typeof this.database.db.transaction>[0]>[0],
    userId: string, recordId: string, authoritative: NonNullable<SyncPushResult['authoritative']>,
  ) {
    await tx.delete(syncChanges).where(and(
      eq(syncChanges.userId, userId),
      eq(syncChanges.kind, 'learning_record'),
      eq(syncChanges.entityKey, recordId),
    ));
    const historicalMutations = await tx.select({ mutationId: syncMutations.mutationId })
      .from(syncMutations)
      .where(and(
        eq(syncMutations.userId, userId),
        eq(syncMutations.kind, 'learning_record'),
        sql`${syncMutations.result}->'authoritative'->>'recordId' = ${recordId}`,
      ));
    for (const mutation of historicalMutations) {
      await tx.update(syncMutations).set({
        result: {
          mutationId: mutation.mutationId,
          status: 'conflict',
          authoritative,
        } satisfies SyncPushResult,
      }).where(and(
        eq(syncMutations.userId, userId),
        eq(syncMutations.mutationId, mutation.mutationId),
      ));
    }
  }

  private async latestCursor(userId: string) {
    const [latest] = await this.database.db.select({ sequence: syncChanges.sequence }).from(syncChanges)
      .where(eq(syncChanges.userId, userId))
      .orderBy(desc(syncChanges.sequence))
      .limit(1);
    return latest?.sequence ?? 0;
  }
}
