import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { PracticeReport } from '@icao/contracts/voice-practice';
import { DatabaseService } from '../database/database.service';
import {
  accounts,
  aiPointReservations,
  collaborationMedia,
  collaborationMediaCleanup,
  voicePracticeReports,
} from '../database/schema';
import { CollaborationMediaService } from '../learning-collaboration/media.service';
import { AiService } from '../ai/ai.service';
type StoredReport = PracticeReport & { reviewOperations?: {key:string; id:string}[] };
function publicReport(report: StoredReport): PracticeReport {
  const data = {...report};
  delete data.reviewOperations;
  return data;
}
@Injectable()
export class VoicePracticeService {
  constructor(
    private readonly database: DatabaseService,
    private readonly media: CollaborationMediaService,
    private readonly ai: AiService,
  ) {}
  private visible(uid: string, id: string) {
    return and(
      eq(voicePracticeReports.id, id),
      eq(voicePracticeReports.userId, uid),
      isNull(voicePracticeReports.deletedAt),
    );
  }
  async get(uid: string, id: string): Promise<PracticeReport> {
    const [row] = await this.database.db
      .select()
      .from(voicePracticeReports)
      .where(this.visible(uid, id));
    if (!row) throw new NotFoundException('对练报告不存在');
    return publicReport({ ...(row.data as StoredReport), revision: row.revision });
  }
  async list(uid: string) {
    const rows = await this.database.db
      .select()
      .from(voicePracticeReports)
      .where(
        and(
          eq(voicePracticeReports.userId, uid),
          isNull(voicePracticeReports.deletedAt),
        ),
      )
      .orderBy(desc(voicePracticeReports.updatedAt))
      .limit(200);
    return rows.map((row) => {
      const d = row.data as PracticeReport;
      return {
        id: d.id,
        title: d.title,
        mode: d.mode,
        level: d.level,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
        endedAt: d.endedAt,
        deadline: d.deadline,
        total: d.questions.filter((q) => !q.removed && q.kind === 'practice')
          .length,
        answered: new Set(d.attempts.map((a) => a.questionId)).size,
      };
    });
  }
  async save(uid: string, input: PracticeReport, dataGeneration: number) {
    return this.database.db.transaction(async (tx) => {
      const [owner] = await tx
        .select()
        .from(accounts)
        .where(eq(accounts.id, uid))
        .for('update');
      if (owner?.status !== 'active') throw new ForbiddenException();
      if (owner.learningDataGeneration !== dataGeneration)
        throw new ConflictException('learning_data_generation_changed');
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${input.id}, 3))`,
      );
      const [row] = await tx
        .select()
        .from(voicePracticeReports)
        .where(eq(voicePracticeReports.id, input.id))
        .for('update');
      if (row && (row.userId !== uid || row.deletedAt))
        throw new NotFoundException();
      if ((row?.revision ?? 0) !== input.revision)
        throw new ConflictException('practice_report_changed');
      const old = row?.data as PracticeReport | undefined;
      if (
        old?.endedAt &&
        old.mode !== 'exam' &&
        (input.mode !== old.mode ||
          input.level !== old.level ||
          !isDeepStrictEqual(
            JSON.parse(JSON.stringify(input.questions)),
            old.questions,
          ))
      )
        throw new ConflictException('已结束的练习只能追加回答');
      const now = new Date().toISOString();
      const next: StoredReport = {
        ...input,
        // A resumed session retains its original tags, including after an older client saves it.
        topicCategoryIds: old ? old.topicCategoryIds : input.topicCategoryIds,
        reviewOperations:(old as StoredReport | undefined)?.reviewOperations,
        createdAt: old?.createdAt ?? now,
        updatedAt: now,
        revision: (row?.revision ?? 0) + 1,
      };
      if (!row && input.mode === 'exam') {
        if (
          input.questions.length !== 10 ||
          input.attempts.length ||
          input.questions.some(
            (q) => !q.source || q.removed || q.kind !== 'practice',
          )
        )
          throw new BadRequestException('模考需要十道未作答题');
        next.deadline = new Date(Date.now() + 900000).toISOString();
      } else if (old?.mode === 'exam') {
        if (
          input.mode !== 'exam' ||
          input.level !== old.level ||
          !isDeepStrictEqual(
            JSON.parse(JSON.stringify(input.questions)),
            old.questions,
          )
        )
          throw new BadRequestException('模考不能改变题目或等级');
        next.deadline = old.deadline;
        const newAttempts = input.attempts.filter(
          (a) => !old.attempts.some((previous) => previous.id === a.id),
        );
        if (
          newAttempts.length > 1 ||
          newAttempts.some(
            (a) => a.questionId !== old.questions[old.attempts.length]?.id,
          )
        )
          throw new BadRequestException('模考必须依次作答');
        // Offline recordings retain their device capture time; this is practice, not a certified exam.
        if (
          newAttempts.some(
            (a) =>
              Date.parse(a.createdAt) >
                Math.min(
                  Date.parse(old.deadline!),
                  old.endedAt ? Date.parse(old.endedAt) : Infinity,
                ) ||
              Date.parse(a.createdAt) < Date.parse(old.createdAt) ||
              Date.parse(a.createdAt) > Date.now() + 5000,
          )
        )
          throw new ConflictException('模考时间已结束');
        if (Date.now() >= Date.parse(old.deadline!))
          next.endedAt = old.endedAt ?? now;
        const allowedCurrent = [
          old.currentId,
          old.questions[input.attempts.length]?.id,
        ];
        if (!allowedCurrent.includes(input.currentId))
          throw new BadRequestException('模考不能跳题');
      } else if (input.mode === 'exam' && old)
        throw new BadRequestException('请新建模拟考试');
      else next.deadline = undefined;
      if (
        old &&
        old.attempts.some(
          (a) =>
            !input.attempts.some(
              (b) =>
                b.id === a.id &&
                b.transcript === a.transcript &&
                b.mediaId === a.mediaId &&
                b.questionId === a.questionId,
            ),
        )
      )
        throw new BadRequestException('不能覆盖历次回答');
      // Summary is server-owned and invalidated by additional answers.
      next.overall = old?.overall && isDeepStrictEqual(old.attempts.map(a=>a.id), input.attempts.map(a=>a.id)) ? old.overall : undefined;
      next.attempts = [];
      for (const attempt of input.attempts) {
        const previous = old?.attempts.find((a) => a.id === attempt.id);
        if (previous) {
          next.attempts.push(previous);
          continue;
        }
        const [media] = await tx
          .select()
          .from(collaborationMedia)
          .where(
            and(
              eq(collaborationMedia.id, attempt.mediaId),
              eq(collaborationMedia.userId, uid),
              eq(collaborationMedia.bankId, 'voice-practice'),
              eq(collaborationMedia.cardId, input.id),
            ),
          );
        if (!media) throw new BadRequestException('回答录音尚未保存');
        next.attempts.push({
          id: attempt.id,
          questionId: attempt.questionId,
          transcript: attempt.transcript,
          mediaId: attempt.mediaId,
          createdAt: attempt.createdAt,
        });
      }
      if (next.mode === 'exam' && next.attempts.length === 10)
        next.endedAt = now;
      if (input.endedAt) next.endedAt = old?.endedAt ?? now;
      if (old?.endedAt) next.endedAt = old.endedAt;
      if (row)
        await tx
          .update(voicePracticeReports)
          .set({ revision: next.revision, data: next, updatedAt: new Date() })
          .where(eq(voicePracticeReports.id, input.id));
      else
        await tx
          .insert(voicePracticeReports)
          .values({
            id: input.id,
            userId: uid,
            revision: next.revision,
            data: next,
          });
      return publicReport(next);
    });
  }
  async upload(
    uid: string,
    reportId: string,
    input: { id: string; durationMillis: number; dataGeneration: number },
    bytes: Buffer,
    mime: string,
  ) {
    // Media insertion also locks this report, so deletion cannot race it into resurrection.
    await this.get(uid, reportId);
    return this.media.uploadVoice(
      uid,
      {
        ...input,
        name: '对练回答.wav',
        bankId: 'voice-practice',
        cardId: reportId,
      },
      bytes,
      mime,
    );
  }
  private async reviewOperation(uid:string,id:string,key:string,generation:number) {
    return this.database.db.transaction(async tx=>{
      const [owner]=await tx.select().from(accounts).where(eq(accounts.id,uid)).for('update');
      if(owner?.status!=='active'||owner.aiResultGeneration!==generation)throw new ConflictException('AI 结果已清除');
      const [row]=await tx.select().from(voicePracticeReports).where(this.visible(uid,id)).for('update');
      if(!row)throw new NotFoundException();
      const data=row.data as StoredReport, scopedKey=`v4:${generation}:${key}`;
      const operations=data.reviewOperations ?? [], previous=[...operations].reverse().find(o=>o.key===scopedKey);
      if(previous){
        const [reservation]=await tx.select().from(aiPointReservations).where(and(eq(aiPointReservations.accountId,uid),eq(aiPointReservations.operationId,previous.id)));
        if(!reservation || (reservation.status!=='released'&&!reservation.resultDeletedAt))return previous.id;
      }
      const operationId=randomUUID();
      await tx.update(voicePracticeReports).set({data:{...data,reviewOperations:[...operations,{key:scopedKey,id:operationId}]}}).where(this.visible(uid,id));
      return operationId;
    });
  }
  async analyze(
    uid: string,
    id: string,
    attemptId: string,
    requestId: string,
    environment: 'production' | 'sandbox',
  ) {
    const report = await this.get(uid, id);
    const attempt = report.attempts.find((a) => a.id === attemptId);
    const question = report.questions.find((q) => q.id === attempt?.questionId);
    if (!attempt || !question) throw new NotFoundException();
    if (attempt.analysis?.version === 4) return report;
    if (
      report.mode === 'exam' &&
      !report.endedAt &&
      Date.now() < Date.parse(report.deadline!)
    )
      throw new ConflictException('模考结束后才能查看建议');
    const [owner] = await this.database.db
      .select({ generation: accounts.aiResultGeneration })
      .from(accounts)
      .where(eq(accounts.id, uid));
    const grant = await this.ai.admitOperation(uid, environment);
    const operationId = await this.reviewOperation(uid,id,`attempt:${attempt.id}`,owner!.generation);
    try {
      const analysis = await this.ai.practiceReview(
        uid,
        requestId,
        {
          question: question.text,
          answer: attempt.transcript,
          previousTurns: report.attempts.slice(0, report.attempts.indexOf(attempt)).slice(-8).map(a=>({question:report.questions.find(q=>q.id===a.questionId)?.text ?? '',answer:a.transcript})),
        },
        grant,
        operationId,
      );
      return this.database.db.transaction(async (tx) => {
        const [currentOwner] = await tx
          .select()
          .from(accounts)
          .where(eq(accounts.id, uid))
          .for('update');
        if (
          !currentOwner ||
          currentOwner.status !== 'active' ||
          currentOwner.aiResultGeneration !== owner?.generation
        )
          throw new ConflictException('AI 结果已清除');
        const [row] = await tx
          .select()
          .from(voicePracticeReports)
          .where(this.visible(uid, id))
          .for('update');
        if (!row) throw new NotFoundException();
        const next = {
          ...(row.data as PracticeReport),
          revision: row.revision,
          updatedAt: new Date().toISOString(),
        };
        next.overall = undefined;
        next.attempts = next.attempts.map((a) =>
          a.id === attemptId ? { ...a, analysis } : a,
        );
        await tx
          .update(voicePracticeReports)
          .set({ data: next, revision: next.revision, updatedAt: new Date() })
          .where(this.visible(uid, id));
        return publicReport(next);
      });
    } finally {
      const [current] = await this.database.db
        .select({ deletedAt: voicePracticeReports.deletedAt })
        .from(voicePracticeReports)
        .where(
          and(
            eq(voicePracticeReports.id, id),
            eq(voicePracticeReports.userId, uid),
          ),
        );
      if (!current || current.deletedAt)
        await this.database.db
          .update(aiPointReservations)
          .set({ resultPayload: null, resultDeletedAt: new Date() })
          .where(
            and(
              eq(aiPointReservations.accountId, uid),
              eq(aiPointReservations.operationId, operationId),
            ),
          );
    }
  }
  async summarize(uid: string, id: string, requestId: string, environment: 'production' | 'sandbox') {
    const report = await this.get(uid, id);
    if (!report.endedAt) throw new ConflictException('本轮结束后才能生成总评');
    if (report.overall?.version === 4) return report;
    if (!report.attempts.length || report.attempts.some(a=>!a.analysis)) throw new ConflictException('请先完成各题点评');
    const fingerprint = (r: PracticeReport) => createHash('sha256').update(JSON.stringify(r.attempts.map(a=>({id:a.id,analysis:a.analysis})))).digest('hex');
    const source = fingerprint(report);
    const [owner] = await this.database.db.select({generation:accounts.aiResultGeneration}).from(accounts).where(eq(accounts.id,uid));
    const grant = await this.ai.admitOperation(uid, environment);
    const operationId = await this.reviewOperation(uid,id,`summary:${source}`,owner!.generation);
    try {
    const generated = await this.ai.practiceOverall(uid, requestId, report, grant, operationId);
    const overall = {version:4 as const,overview:generated.overview,dimensions:generated.dimensions,attemptIds:generated.attemptIds};
    return await this.database.db.transaction(async tx=>{
      const [currentOwner] = await tx.select().from(accounts).where(eq(accounts.id,uid)).for('update');
      if (currentOwner?.status !== 'active' || currentOwner.aiResultGeneration !== owner?.generation) throw new ConflictException('AI 结果已清除');
      const [row] = await tx.select().from(voicePracticeReports).where(this.visible(uid,id)).for('update');
      if (!row) throw new NotFoundException();
      const current = row.data as PracticeReport;
      if (fingerprint(current) !== source) throw new ConflictException('回答已更新，请重新整理总评');
      const next = {...current, revision:row.revision, overall};
      await tx.update(voicePracticeReports).set({data:next}).where(this.visible(uid,id));
      return publicReport(next);
    });
    } finally {
      const [current] = await this.database.db.select({deletedAt:voicePracticeReports.deletedAt}).from(voicePracticeReports).where(and(eq(voicePracticeReports.id,id),eq(voicePracticeReports.userId,uid)));
      if(!current || current.deletedAt) await this.database.db.update(aiPointReservations).set({resultPayload:null,resultDeletedAt:new Date()})
        .where(and(eq(aiPointReservations.accountId,uid),eq(aiPointReservations.operationId,operationId)));
    }
  }
  async remove(uid: string, id: string) {
    return this.database.db.transaction(async (tx) => {
      const [owner] = await tx
        .select()
        .from(accounts)
        .where(eq(accounts.id, uid))
        .for('update');
      if (owner?.status !== 'active') throw new ForbiddenException();
      const [row] = await tx
        .select()
        .from(voicePracticeReports)
        .where(this.visible(uid, id))
        .for('update');
      if (!row) return { deleted: true };
      const stored = row.data as StoredReport;
      const attempts = [...stored.attempts.map(a=>a.id),...(stored.reviewOperations ?? []).map(o=>o.id)];
      if (attempts.length)
        await tx
          .update(aiPointReservations)
          .set({ resultPayload: null, resultDeletedAt: new Date() })
          .where(
            and(
              eq(aiPointReservations.accountId, uid),
              inArray(aiPointReservations.operationId, attempts),
            ),
          );
      const media = await tx
        .select()
        .from(collaborationMedia)
        .where(
          and(
            eq(collaborationMedia.userId, uid),
            eq(collaborationMedia.bankId, 'voice-practice'),
            eq(collaborationMedia.cardId, id),
          ),
        );
      for (const m of media) {
        await tx
          .insert(collaborationMediaCleanup)
          .values({ objectKey: m.objectKey })
          .onConflictDoNothing();
        await tx
          .delete(collaborationMedia)
          .where(eq(collaborationMedia.id, m.id));
      }
      await tx
        .update(voicePracticeReports)
        .set({ deletedAt: new Date(), data: {}, revision: row.revision + 1 })
        .where(eq(voicePracticeReports.id, id));
      return { deleted: true };
    });
  }
}
