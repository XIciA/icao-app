import { ResourceService } from '../resource/resource.service';
import { learningRequest, freezeRequest, turboMaterials } from './turbo-review';
import { BadRequestException, Body, Controller, Delete, Get, HttpException, Optional, Param, Post, Req, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { COMMERCE_ENVIRONMENT_HEADER } from '@icao/contracts';
import { isTencentAsrModel, type AiReviewRequest, type ApiSuccessEnvelope, type AiConsent, type AiConsentChallenge, type AiConsentStatus, type GrammarReviewRequest, type PolishRequest } from '@icao/contracts';
import type { AiOperationLookup, MeteredAiReviewResult as AiReviewResult, MeteredGrammarReviewResult as GrammarReviewResult, MeteredPolishResult as PolishResult, MeteredTranscribeResult as TranscribeResult, TranscribeReviewResult } from '@icao/contracts/commerce-rules';
import type { MultipartFile, Multipart } from '@fastify/multipart';

import type { AuthenticatedRequest } from '../auth/auth.types';
import { RequireAuthGuard } from '../auth/require-auth.guard';
import { AiService } from './ai.service';
import { ContentAccessService } from '../content-access/content-access.service';
import { contentCommerceEnvironment } from '../content-access/content-access.environment';
import { consentChallengeSchema, consentSchema, grammarSchema, polishSchema, reviewSchema, transcribeReviewSchema } from './ai.schemas';
import { learningReviewMaterials } from './learning-review';

type AiRequest = AuthenticatedRequest & { raw: { once(event: 'aborted', listener: () => void): void } };
type MultipartRequest = AiRequest & {
  file(options?: object): Promise<MultipartFile | undefined>;
  parts(options?: object): AsyncIterable<Multipart>;
};

function cancellationSignal(request: AiRequest) {
  const controller = new AbortController();
  request.raw.once('aborted', () => controller.abort());
  return controller.signal;
}

function multipartModel(file: MultipartFile) {
  const field = file.fields.model;
  const part = Array.isArray(field) ? field[0] : field;
  const value = part?.type === 'field' ? part.value : undefined;
  if (!isTencentAsrModel(value)) throw new BadRequestException('invalid_asr_model');
  return value;
}

function operationId(request: AuthenticatedRequest) {
  const raw = request.headers?.['x-ai-operation-id'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)) {
    throw new BadRequestException('invalid_ai_operation_id');
  }
  // Compatibility for pre-1.0.0 development builds. The formal client always
  // supplies the stable header so an uncertain network retry can be replayed.
  return value ?? request.id;
}

@Controller('v1/ai')
@UseGuards(RequireAuthGuard)
export class AiController {
  constructor(private readonly ai: AiService, @Optional() private readonly contentAccess?: ContentAccessService,
    @Optional() private readonly resources?: ResourceService) {}

  private async environment(request: AuthenticatedRequest) {
    const header = request.headers?.[COMMERCE_ENVIRONMENT_HEADER];
    if (Array.isArray(header)) throw new BadRequestException('invalid_commerce_environment');
    const environment = contentCommerceEnvironment(header);
    if (environment === 'production') return environment;
    if (!this.contentAccess || !request.auth?.sessionId) throw new ServiceUnavailableException('commerce_environment_unavailable');
    await this.contentAccess.assertEnvironmentAuthorized(request.user!.id, request.auth.sessionId, environment, new Date());
    return environment;
  }

  private async admit(request: AuthenticatedRequest) {
    const environment = await this.environment(request);
    return environment === 'production' ? this.ai.admitOperation(request.user!.id) : this.ai.admitOperation(request.user!.id, environment);
  }

  private async admitLegacy(request: AuthenticatedRequest) {
    const grant = await this.admit(request);
    if (grant.policyVersion !== 'ai-learning-privacy-v4') throw new HttpException('ai_consent_required', 428);
    return grant;
  }

  private async materials(request: AuthenticatedRequest, input: Omit<AiReviewRequest, 'transcript'>, environment: 'production' | 'sandbox') {
    if (input.analysisVersion !== 2) return undefined;
    if (!input.source || !this.contentAccess || !request.auth?.sessionId) throw new BadRequestException('ai_insufficient_material');
    const source = input.source;
    const release = await this.contentAccess.getTopic(source.bankId, source.categoryId, source.topicId,
      request.user!.id, request.auth.sessionId, environment, new Date(), source);
    return learningReviewMaterials(input, release.topic);
  }

  @Get('operations/:operationId')
  async operation(@Param('operationId') id: string, @Req() request: AuthenticatedRequest): Promise<ApiSuccessEnvelope<AiOperationLookup>> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(id)) {
      throw new BadRequestException('invalid_ai_operation_id');
    }
    const environment = await this.environment(request);
    return { requestId: request.id, data: await this.ai.operationResult(request.user!.id, environment, id) };
  }

  @Get('consent')
  async consentStatus(@Req() request: AuthenticatedRequest): Promise<ApiSuccessEnvelope<AiConsentStatus>> {
    return { requestId: request.id, data: await this.ai.consentStatus(request.user!.id) };
  }

  @Post('consent/challenge')
  async consentChallenge(@Body() body: unknown, @Req() request: AuthenticatedRequest): Promise<ApiSuccessEnvelope<AiConsentChallenge>> {
    const parsed = consentChallengeSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_ai_consent_challenge');
    return { requestId: request.id, data: await this.ai.issueConsentChallenge(request.user!.id,parsed.data.policyVersion) };
  }

  @Post('consent')
  async consent(@Body() body: unknown, @Req() request: AuthenticatedRequest): Promise<ApiSuccessEnvelope<AiConsent>> {
    const parsed = consentSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_ai_consent');
    return { requestId: request.id, data: await this.ai.acceptConsent(request.user!.id, parsed.data) };
  }

  @Delete('consent')
  async revoke(@Req() request: AuthenticatedRequest): Promise<ApiSuccessEnvelope<{ revoked: true }>> {
    return { requestId: request.id, data: await this.ai.revokeConsent(request.user!.id) };
  }

  @Get('pricing')
  async pricing(@Req() request: AiRequest) {
    return {requestId:request.id, data:await this.ai.pricing(request.user!.id,await this.environment(request))};
  }

  @Post('mock-reports')
  async freeze(@Body() body: unknown, @Req() request: AiRequest) {
    const parsed = freezeRequest.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_mock_report');
    return {requestId:request.id, data:await this.ai.freezeMockReport(request.user!.id,await this.admit(request),parsed.data)};
  }

  @Post('learning-review')
  async learning(@Body() body: unknown, @Req() request: MultipartRequest): Promise<ApiSuccessEnvelope<TranscribeReviewResult>> {
    if (!request.headers?.['x-ai-operation-id']) throw new BadRequestException('invalid_ai_operation_id');
    const op = operationId(request);
    const grant = await this.admit(request);
    const signal = cancellationSignal(request);
    let raw = body;
    let audio: {bytes:Buffer;mimeType:string}|undefined;
    if (String(request.headers['content-type']).startsWith('multipart/form-data')) {
      // A file may finish before the next form field arrives over the network.
      // Consume all parts before validating. Reject duplicates instead of silently overwriting.
      const fields: Record<string,unknown> = {};
      const limits = {fileSize:8*1024*1024,files:1,fields:3,fieldSize:16384};
      for await (const part of request.parts({limits})) {
        const name = part.fieldname;
        if (part.type === 'file') {
          if (audio || name !== 'audio' || !part.mimetype.startsWith('audio/')) throw new BadRequestException('invalid_audio');
          audio = {bytes:await part.toBuffer(),mimeType:part.mimetype};
          if (!audio.bytes.length || part.file.truncated) throw new BadRequestException('invalid_audio');
          continue;
        }
        if (part.valueTruncated || !['questionId','source','mock'].includes(name) || name in fields)
          throw new BadRequestException('invalid_ai_review');
        try { fields[name] = name === 'questionId' ? part.value : JSON.parse(String(part.value)); }
        catch { throw new BadRequestException('invalid_ai_review'); }
      }
      if (!audio) throw new BadRequestException('invalid_audio');
      raw = fields;
    }
    const parsed = learningRequest.safeParse(raw);
    if (!parsed.success || Boolean(audio) === Boolean(parsed.data.transcript)) throw new BadRequestException('invalid_ai_review');
    const input = parsed.data;
    const accountId = request.user!.id;
    const sessionId = request.auth?.sessionId;
    if (!sessionId || !this.contentAccess) throw new BadRequestException('ai_insufficient_material');
    const env = grant.environment ?? 'production';
    const {bankId,categoryId,topicId} = input.source;
    const release = await this.contentAccess.getTopic(bankId,categoryId,topicId,accountId,sessionId,env,new Date(),input.source);
    const materials = turboMaterials(input,release.topic);
    const load = async () => {
      if (materials.images.length && !this.resources) throw new BadRequestException('ai_insufficient_material');
      return Promise.all(materials.images.map(path => this.resources!.reviewImage(path,accountId,sessionId,env)));
    };
    return {requestId:request.id, data:await this.ai.learningReview(accountId,request.id,op,grant,input,materials,audio,load,signal)};
  }

  @Post('practice-transcribe')
  async practiceTranscribe(@Req() request: MultipartRequest): Promise<ApiSuccessEnvelope<TranscribeResult>> {
    if (!request.headers?.['x-ai-operation-id']) throw new BadRequestException('invalid_ai_operation_id');
    const stableOperationId = operationId(request);
    const grant = await this.admit(request);
    const file = await request.file({ limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 0 } });
    if (!file || file.fieldname !== 'audio' || !file.mimetype.startsWith('audio/'))
      throw new BadRequestException('invalid_audio');
    const audio = await file.toBuffer();
    if (file.file.truncated) throw new BadRequestException('invalid_audio');
    return { requestId: request.id, data: await this.ai.practiceTranscribe(
      request.user!.id, request.id, audio, file.mimetype, grant, cancellationSignal(request), stableOperationId,
    ) };
  }

  @Post('transcribe')
  async transcribe(@Req() request: MultipartRequest): Promise<ApiSuccessEnvelope<TranscribeResult>> {
    const stableOperationId = operationId(request);
    const grant = await this.admitLegacy(request);
    const file = await request.file({ limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 8 } });
    if (!file || !file.mimetype.startsWith('audio/')) throw new BadRequestException('invalid_audio');
    const audio = await file.toBuffer();
    return { requestId: request.id, data: await this.ai.transcribe(request.user!.id, request.id, audio, file.mimetype, multipartModel(file), grant, cancellationSignal(request), stableOperationId) };
  }

  @Post('transcribe-review')
  async transcribeReview(@Req() request: MultipartRequest): Promise<ApiSuccessEnvelope<TranscribeReviewResult>> {
    const stableOperationId = operationId(request);
    const grant = await this.admitLegacy(request);
    const file = await request.file({ limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 8 } });
    if (!file || !file.mimetype.startsWith('audio/')) throw new BadRequestException('invalid_audio');
    const audio = await file.toBuffer();
    const fields = Object.fromEntries(['mode', 'module', 'questionId', 'analysisVersion', 'source'].map((key) => {
      const field = file.fields[key];
      const part = Array.isArray(field) ? undefined : field;
      const raw = part?.type === 'field' ? part.value : undefined;
      if (raw !== undefined && (key === 'source' || key === 'analysisVersion')) {
        try { return [key, JSON.parse(String(raw))]; } catch { throw new BadRequestException('invalid_transcribe_review'); }
      }
      return [key, raw];
    }));
    const parsed = transcribeReviewSchema.safeParse(fields);
    if (!parsed.success) throw new BadRequestException('invalid_transcribe_review');
    return { requestId: request.id, data: await this.ai.transcribeReview(
      request.user!.id, request.id, audio, file.mimetype, multipartModel(file), parsed.data,
      grant, cancellationSignal(request), stableOperationId, await this.materials(request, parsed.data, grant.environment ?? 'production'),
    ) };
  }

  @Post('grammar-review')
  async grammar(@Body() body: GrammarReviewRequest, @Req() request: AiRequest): Promise<ApiSuccessEnvelope<GrammarReviewResult>> {
    // Fastify parses bounded JSON before Nest invokes this method. The grant is
    // therefore acquired before validation/business work and is rechecked under
    // the consent lock immediately before the provider is called.
    const stableOperationId = operationId(request);
    const grant = await this.admitLegacy(request);
    const parsed = grammarSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_grammar_review');
    return { requestId: request.id, data: await this.ai.grammarReview(request.user!.id, request.id, parsed.data, grant, cancellationSignal(request), stableOperationId) };
  }

  @Post('polish')
  async polish(@Body() body: PolishRequest, @Req() request: AiRequest): Promise<ApiSuccessEnvelope<PolishResult>> {
    const stableOperationId = operationId(request);
    const grant = await this.admitLegacy(request);
    const parsed = polishSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_polish');
    return { requestId: request.id, data: await this.ai.polish(request.user!.id, request.id, parsed.data, grant, cancellationSignal(request), stableOperationId) };
  }

  @Post('review')
  async review(@Body() body: AiReviewRequest, @Req() request: AiRequest): Promise<ApiSuccessEnvelope<AiReviewResult>> {
    const stableOperationId = operationId(request);
    const grant = await this.admitLegacy(request);
    const parsed = reviewSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_ai_review');
    return { requestId: request.id, data: await this.ai.review(request.user!.id, request.id, parsed.data, grant, cancellationSignal(request), stableOperationId,
      await this.materials(request, parsed.data, grant.environment ?? 'production')) };
  }
}
