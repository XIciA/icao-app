import {
  Body, Controller, Get, Header, Inject, Param, Post, Req, Res, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { discoveryRoot, revision, sendDiscoveryFile } from '../discovery/discovery-files';
import { RequireAdminAuthGuard } from './admin-auth.guard';
import { AdminRoleGuard, OpsRoles } from './admin-role.guard';
import type { OpsAuthenticatedRequest } from './admin.types';
import { DiscoveryAdminService } from './discovery-admin.service';
import { uploadChunk, uploadSchema } from './discovery-assets';
import { parseRequest, sectionsSchema } from './discovery-schema';

function editor(request: OpsAuthenticatedRequest) {
  if (!request.opsStaff) throw new UnauthorizedException('missing_ops_bearer_token');
  return { requestId: request.id, actor: request.opsStaff.id };
}

@Controller('v1/admin/discovery')
@UseGuards(RequireAdminAuthGuard, AdminRoleGuard)
@OpsRoles('admin')
export class DiscoveryAdminController {
  constructor(@Inject(DiscoveryAdminService) private readonly service: DiscoveryAdminService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(@Req() request: OpsAuthenticatedRequest) {
    return { requestId: request.id, data: await this.service.read() };
  }

  @Get('published')
  @Header('Cache-Control', 'private, no-store')
  async published(@Req() request: OpsAuthenticatedRequest) {
    return { requestId: request.id, data: await this.service.published() };
  }

  @Post('draft')
  async draft(@Req() request: OpsAuthenticatedRequest, @Body() body: unknown) {
    const input = parseRequest(z.strictObject({ baseVersion: revision, sections: sectionsSchema }), body);
    const data = await this.service.change(input.baseVersion, { action: 'draft', sections: input.sections }, editor(request));
    return { requestId: request.id, data };
  }

  @Post('preview')
  async preview(@Req() request: OpsAuthenticatedRequest, @Body() body: unknown) {
    const input = parseRequest(z.strictObject({ sections: sectionsSchema }), body);
    return { requestId: request.id, data: await this.service.preview(input.sections) };
  }

  @Post('publish')
  async publish(@Req() request: OpsAuthenticatedRequest, @Body() body: unknown) {
    const input = parseRequest(z.strictObject({ baseVersion: revision }), body);
    const data = await this.service.change(input.baseVersion, { action: 'publish' }, editor(request));
    return { requestId: request.id, data };
  }

  @Post('restore')
  async restore(@Req() request: OpsAuthenticatedRequest, @Body() body: unknown) {
    const input = parseRequest(z.strictObject({ baseVersion: revision, version: z.uuidv4() }), body);
    const data = await this.service.change(input.baseVersion, { action: 'restore', version: input.version }, editor(request));
    return { requestId: request.id, data };
  }

  @Post('upload')
  async upload(@Req() request: OpsAuthenticatedRequest, @Body() body: unknown) {
    const data = await uploadChunk(discoveryRoot(), editor(request).actor, parseRequest(uploadSchema, body));
    return { requestId: request.id, data };
  }

  @Get('assets/:filename')
  async asset(@Param('filename') filename: string, @Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    return sendDiscoveryFile(discoveryRoot(), filename, request, reply);
  }
}
