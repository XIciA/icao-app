import { COMMERCE_ENVIRONMENT_HEADER } from '@icao/contracts';
import { contentCommerceEnvironment } from '../content-access/content-access.environment';
import { BadRequestException, Body, Controller, Headers, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { RequireAuthGuard } from '../auth/require-auth.guard';
import { AUTH_VERIFIER, type AuthenticatedRequest, type AuthVerifier } from '../auth/auth.types';
import { SessionSecurityService } from '../auth/session-security.service';
import { AiService } from '../ai/ai.service';
import { VoiceStudyService } from './voice-study.service';
import { voiceRequestSchema } from './voice-protocol';

@Controller('v1/voice-study')
@UseGuards(RequireAuthGuard)
export class VoiceStudyController {
  constructor(private readonly voice: VoiceStudyService, private readonly ai: AiService, private readonly sessions: SessionSecurityService, @Inject(AUTH_VERIFIER) private readonly verifier: AuthVerifier) {}
  @Post('session')
  async create(@Body() body: unknown, @Req() request: AuthenticatedRequest,@Headers(COMMERCE_ENVIRONMENT_HEADER) environment:string|undefined) {
    const input = voiceRequestSchema.safeParse(body);
    if (!input.success) throw new BadRequestException('invalid_voice_session');
    let grant = await this.ai.admitOperation(request.user!.id,contentCommerceEnvironment(environment));
    const auth = request.auth!;
    const reauthorize = async () => {
      const current = await this.verifier.verify(auth.accessToken);
      if (current.sessionId !== auth.sessionId || current.authUserId !== auth.authUserId) throw new Error('voice_identity_changed');
      await this.sessions.assertActive(current);
      grant = await this.ai.renewOperationGrant(request.user!.id, grant);
    };
    return { requestId: request.id, data: this.voice.issue(request.user!.id, input.data, reauthorize) };
  }
}
