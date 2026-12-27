import { createHmac, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import {
  Controller, ForbiddenException, Get, Header, Inject, NotFoundException, Param, Query, Req,
  Res, ServiceUnavailableException, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { OptionalAuthGuard } from '../auth/require-auth.guard';
import { API_CONFIG, type ApiConfig } from '../config';
import {
  assetName, discoveryId, discoveryRoot, isLearning, readSnapshot, readState, sendDiscoveryFile,
  type DiscoveryItem, type DiscoverySection,
} from './discovery-files';

type PublishedIndex = { sections: DiscoverySection[]; protectedFiles: string[] };

function prepareIndex(version: string, index: PublishedIndex) {
  const summaries = new Map<string, DiscoveryItem['kind']>();
  const publicFiles = new Set<string>();
  for (const section of index.sections) {
    for (const item of section.items) {
      summaries.set(item.id, item.kind);
      for (const field of ['cover', 'package'] as const) {
        const ref = item[field];
        if (!ref?.startsWith('asset:')) continue;
        const filename = ref.slice(6);
        publicFiles.add(filename);
        item[field] = `/v1/discovery/assets/${filename}`;
      }
    }
  }
  return {
    catalog: { version, sections: index.sections }, summaries, publicFiles,
    protectedFiles: new Set(index.protectedFiles),
  };
}

const empty = prepareIndex('0', { sections: [], protectedFiles: [] });
const lifetime = 90 * 60;

@Controller('v1/discovery')
export class DiscoveryController {
  private get root() { return discoveryRoot(); }
  private readonly key: Buffer;
  private cache?: { version: string; index: Promise<ReturnType<typeof prepareIndex>> };

  constructor(@Inject(API_CONFIG) config: ApiConfig) {
    this.key = createHmac('sha256', config.contentCredentialSigningSecret || config.accountIdentityHashSecret)
      .update('icao.discovery.media.v1').digest();
  }

  // Only the small pointer is reread per request. A release is immutable and contains
  // no drafts. Concurrent first requests share one read of the public index.
  private async current() {
    const { publishedVersion: version } = await readState(this.root);
    if (!version) return empty;
    if (this.cache?.version === version) return this.cache.index;
    const index = readSnapshot<PublishedIndex>(join(this.root, 'releases', version, 'index.json'))
      .then(data => prepareIndex(version, data));
    this.cache = { version, index };
    try {
      return await index;
    } catch (error) {
      if (this.cache?.index === index) this.cache = undefined;
      throw error;
    }
  }

  @Get()
  @Header('Cache-Control', 'no-cache')
  async catalog(@Req() request: AuthenticatedRequest) {
    return { requestId: request.id, data: (await this.current()).catalog };
  }

  @Get('items/:id')
  @UseGuards(OptionalAuthGuard)
  @Header('Cache-Control', 'private, no-store')
  async item(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    const current = await this.current();
    const kind = current.summaries.get(id);
    if (!kind || !discoveryId.test(id)) throw new NotFoundException('discovery_item_not_found');
    if (isLearning(kind) && !request.user) throw new UnauthorizedException('missing_bearer_token');
    const data = await readSnapshot<DiscoveryItem>(
      join(this.root, 'releases', current.catalog.version, 'items', `${id}.json`),
    );
    if (data.id !== id || data.kind !== kind) throw new ServiceUnavailableException('discovery_item_unavailable');
    const expires = String(Math.floor(Date.now() / 1000) + lifetime);
    const url = (value: string) => {
      if (!value.startsWith('asset:')) return value;
      const filename = value.slice(6);
      const path = `/v1/discovery/assets/${filename}`;
      if (current.publicFiles.has(filename)) return path;
      return `${path}?expires=${expires}&signature=${this.signature(filename, expires)}`;
    };
    if (data.cover) data.cover = url(data.cover);
    if (data.package) data.package = url(data.package);
    if (data.media) data.media = url(data.media);
    for (const line of data.lines ?? []) {
      if (line.image) line.image = url(line.image);
    }
    return { requestId: request.id, data };
  }

  private signature(filename: string, expires: string) {
    return createHmac('sha256', this.key).update(`${filename}\n${expires}`).digest('base64url');
  }

  @Get('assets/:filename')
  async asset(
    @Param('filename') filename: string, @Query('expires') expires: unknown,
    @Query('signature') signature: unknown, @Req() request: FastifyRequest, @Res() reply: FastifyReply,
  ) {
    const { publicFiles, protectedFiles } = await this.current();
    if (!assetName.test(filename) || (!publicFiles.has(filename) && !protectedFiles.has(filename))) {
      throw new NotFoundException('discovery_file_missing');
    }
    if (!publicFiles.has(filename)) {
      const now = Math.floor(Date.now() / 1000);
      if (typeof expires !== 'string' || !/^\d{10}$/.test(expires) ||
          Number(expires) <= now || Number(expires) > now + lifetime ||
          typeof signature !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(signature) ||
          !timingSafeEqual(Buffer.from(signature), Buffer.from(this.signature(filename, expires)))) {
        throw new ForbiddenException('discovery_link_invalid');
      }
    }
    return sendDiscoveryFile(this.root, filename, request, reply, publicFiles.has(filename));
  }
}
