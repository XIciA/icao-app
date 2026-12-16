import { COMMERCE_ENVIRONMENT_HEADER } from '@icao/contracts';
import { contentCommerceEnvironment } from '../content-access/content-access.environment';
import { BadRequestException, Body, Controller, Get, Headers, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { RequireAuthGuard } from '../auth/require-auth.guard';
import { AUTH_VERIFIER, type AuthenticatedRequest, type AuthVerifier } from '../auth/auth.types';
import { SessionSecurityService } from '../auth/session-security.service';
import { AiService } from '../ai/ai.service';
import { VoiceStudyService } from './voice-study.service';
import { VoicePracticeService } from './practice.service';
import { VoiceBillingService } from './voice-billing.service';
import { ContentAccessService } from '../content-access/content-access.service';
import { randomUUID } from 'node:crypto';
import { voiceRequestSchema } from './voice-protocol';

@Controller('v1/voice-study')
@UseGuards(RequireAuthGuard)
export class VoiceStudyController {
  constructor(private readonly billing: VoiceBillingService, private readonly contentAccess: ContentAccessService, private readonly voice: VoiceStudyService, private readonly ai: AiService, private readonly sessions: SessionSecurityService, @Inject(AUTH_VERIFIER) private readonly verifier: AuthVerifier, private readonly practice: VoicePracticeService) {}
  @Get('policy')
  async policy(@Req() request: AuthenticatedRequest, @Headers(COMMERCE_ENVIRONMENT_HEADER) header: string | undefined) {
    const environment = contentCommerceEnvironment(header);
    await this.contentAccess.assertEnvironmentAuthorized(request.user!.id, request.auth!.sessionId, environment, new Date());
    return { requestId: request.id, data: await this.billing.quote(request.user!.id, environment) };
  }

  @Post('session')
  async create(@Body() body: unknown, @Req() request: AuthenticatedRequest,@Headers(COMMERCE_ENVIRONMENT_HEADER) environment:string|undefined) {
    const input = voiceRequestSchema.safeParse(body);
    if (!input.success) throw new BadRequestException('invalid_voice_session');
    const { practiceReportId, ...session } = input.data;
    if (practiceReportId) await this.practice.assertOpen(request.user!.id, practiceReportId);
    const commerceEnvironment = contentCommerceEnvironment(environment);
    await this.contentAccess.assertEnvironmentAuthorized(request.user!.id, request.auth!.sessionId, commerceEnvironment, new Date());
    const pricing = await this.billing.authorize(request.user!.id, commerceEnvironment, input.data.billingConsent, input.data.billingPointsPerMinute);
    const billingSession = randomUUID();
    let grant = await this.ai.admitOperation(request.user!.id, commerceEnvironment);
    const auth = request.auth!;
    const reauthorize = async () => {
      const current = await this.verifier.verify(auth.accessToken);
      if (current.sessionId !== auth.sessionId || current.authUserId !== auth.authUserId) throw new Error('voice_identity_changed');
      await this.sessions.assertActive(current);
      await this.contentAccess.assertEnvironmentAuthorized(request.user!.id, auth.sessionId, commerceEnvironment, new Date());
      // Membership is rechecked atomically with every metered wallet debit; the agreed rate stays fixed.
      grant = await this.ai.renewOperationGrant(request.user!.id, grant);
    };
    return { requestId: request.id, data: this.voice.issue(request.user!.id, session, reauthorize, process.env.ICAO_DATA_ENVIRONMENT === 'testing' ? undefined : (sequence, open) => this.billing.charge(request.user!.id, commerceEnvironment, `voice:${billingSession}:${sequence}`, open, pricing.pointsPerMinute, pricing.ruleVersion), pricing.metered ? 60000 / pricing.pointsPerMinute : undefined, async usage => {
      await Promise.all([
        this.billing.recordSession(request.user!.id, billingSession, usage),
        practiceReportId && this.practice.recordDuration(request.user!.id, practiceReportId, usage.durationMs),
      ]);
    }) };
  }
}
