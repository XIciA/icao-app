import { isDeepStrictEqual } from 'node:util';
import { COMMERCE_ENVIRONMENT_HEADER, CURRENT_AI_CONSENT_POLICY_VERSION } from '@icao/contracts';
import { contentCommerceEnvironment } from '../content-access/content-access.environment';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import type { Multipart } from '@fastify/multipart';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { RequireAuthGuard } from '../auth/require-auth.guard';
import { VoicePracticeService } from './practice.service';
import { practiceReportSchema } from './practice.schemas';
import { ContentAccessService } from '../content-access/content-access.service';
import { CollaborationMediaService } from '../learning-collaboration/media.service';
// Installed v4 clients submit these POSTs without a body. Never infer the
// requesting client's policy from a grant changed on another device.
const reviewPolicySchema = z.object({
  policyVersion: z.enum(['ai-learning-privacy-v4', CURRENT_AI_CONSENT_POLICY_VERSION]).optional(),
}).strict();
function reviewPolicy(body: unknown) {
  const parsed = reviewPolicySchema.safeParse(body === undefined ? {} : body);
  if (!parsed.success) throw new BadRequestException('invalid_ai_consent');
  return parsed.data.policyVersion ?? 'ai-learning-privacy-v4';
}
const uuid = (id: string) => {
  if (!z.string().uuid().safeParse(id).success) throw new BadRequestException();
  return id;
};
@Controller('v1/voice-practice/reports')
@UseGuards(RequireAuthGuard)
export class VoicePracticeController {
  constructor(
    private readonly service: VoicePracticeService,
    private readonly access: ContentAccessService,
    private readonly media: CollaborationMediaService,
  ) {}
  private async result(r: AuthenticatedRequest, p: Promise<unknown>) {
    return { requestId: r.id, data: await p };
  }
  @Get() @Header('Cache-Control', 'private, no-store') list(
    @Req() r: AuthenticatedRequest,
  ) {
    return this.result(r, this.service.list(r.user!.id));
  }
  @Get(':id') @Header('Cache-Control', 'private, no-store') get(
    @Req() r: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.result(r, this.service.get(r.user!.id, uuid(id)));
  }
  @Put(':id') async save(
    @Req() r: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers(COMMERCE_ENVIRONMENT_HEADER) environment: string | undefined,
  ) {
    const parsed = z
      .object({
        report: practiceReportSchema,
        dataGeneration: z.number().int().nonnegative(),
      })
      .strict()
      .safeParse(body);
    if (!parsed.success || parsed.data.report.id !== uuid(id))
      throw new BadRequestException('invalid_practice_report');
    const report = parsed.data.report;
    // Check every newly introduced source through the same authoritative content permission path.
    const previous = report.revision
      ? await this.service.get(r.user!.id, id)
      : undefined;
    for (const question of report.questions) {
      const old = previous?.questions.find((q) => q.id === question.id);
      if (old) {
        if (
          old.text !== question.text ||
          !isDeepStrictEqual(old.source, question.source) ||
          old.image !== question.image
        )
          throw new BadRequestException('原题不可改写');
        continue;
      }
      if (question.source) {
        const s = question.source;
        const release = await this.access.getTopic(
          'opi',
          s.categoryId,
          s.topicId,
          r.user!.id,
          r.auth!.sessionId,
          contentCommerceEnvironment(environment),
          new Date(),
        );
        const card = release.topic.cards.find((c) => c.id === s.cardId);
        if (
          !card ||
          card.retired ||
          question.text !== (card.audioText || card.taskTitle)
        )
          throw new BadRequestException('原题已更新，请重新选择');
        if (
          question.image &&
          !JSON.stringify(release.topic).includes(
            JSON.stringify(question.image),
          )
        )
          throw new BadRequestException('invalid_practice_image');
      } else if (question.image)
        throw new BadRequestException('invalid_practice_image');
    }
    return this.result(
      r,
      this.service.save(r.user!.id, report, parsed.data.dataGeneration),
    );
  }
  @Delete(':id') remove(
    @Req() r: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.result(r, this.service.remove(r.user!.id, uuid(id)));
  }
  @Post(':id/attempts/:attemptId/analyze') async analyze(
    @Req() r: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('attemptId') aid: string,
    @Headers(COMMERCE_ENVIRONMENT_HEADER) environment: string | undefined,
    @Body() body?: unknown,
  ) {
    const target = contentCommerceEnvironment(environment);
    await this.access.assertEnvironmentAuthorized(r.user!.id, r.auth!.sessionId, target, new Date());
    return this.result(
      r,
      this.service.analyze(
        r.user!.id,
        uuid(id),
        uuid(aid),
        r.id,
        target,
        reviewPolicy(body),
      ),
    );
  }
  @Post(':id/summary/analyze') async summarize(
    @Req() r: AuthenticatedRequest, @Param('id') id: string,
    @Headers(COMMERCE_ENVIRONMENT_HEADER) environment: string | undefined,
    @Body() body?: unknown,
  ) {
    const target = contentCommerceEnvironment(environment);
    await this.access.assertEnvironmentAuthorized(r.user!.id, r.auth!.sessionId, target, new Date());
    return this.result(r, this.service.summarize(r.user!.id, uuid(id), r.id, target, reviewPolicy(body)));
  }
  @Post(':id/audio') async upload(
    @Req()
    r: AuthenticatedRequest & {
      isMultipart(): boolean;
      parts(options: object): AsyncIterableIterator<Multipart>;
    },
    @Param('id') id: string,
  ) {
    uuid(id);
    if (!r.isMultipart()) throw new BadRequestException();
    return this.media.withUploadSlot(async () => {
    let bytes: Buffer | undefined,
      mime = '',
      payload: unknown;
    for await (const part of r.parts({
      limits: {
        files: 1,
        fileSize: 32 * 1024 * 1024,
        fields: 1,
        fieldSize: 4096,
        parts: 2,
      },
    })) {
      if (part.type === 'file' && part.fieldname === 'audio') {
        bytes = await part.toBuffer();
        mime = part.mimetype;
      } else if (
        part.type === 'field' &&
        part.fieldname === 'payload' &&
        typeof part.value === 'string'
      ) {
        try {
          payload = JSON.parse(part.value);
        } catch {
          throw new BadRequestException();
        }
      } else throw new BadRequestException();
    }
    const parsed = z
      .object({
        id: z.string().uuid(),
        durationMillis: z.number().int().min(200).max(3600000),
        dataGeneration: z.number().int().nonnegative(),
      })
      .strict()
      .safeParse(payload);
    if (!bytes || !parsed.success) throw new BadRequestException();
    return this.result(
      r,
      this.service.upload(r.user!.id, id, parsed.data, bytes, mime),
    );
    });
  }
}
