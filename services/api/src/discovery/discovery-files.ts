import { constants } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { Readable } from 'node:stream';
import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

export const kinds = ['promo', 'opi', 'video', 'listen', 'read', 'article'] as const;
export const isLearning = (kind: string) => ['video', 'listen', 'read'].includes(kind);
export const discoveryId = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const assetName = /^[a-f0-9]{64}\.(jpg|png|webp|mp4|m4a|mp3|zip)$/;
export const assetMime = {
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  mp4: 'video/mp4', m4a: 'audio/mp4', mp3: 'audio/mpeg', zip: 'application/zip',
};
export type Extension = keyof typeof assetMime;
export type DiscoveryItem = {
  id: string; kind: typeof kinds[number]; title: string; subtitle?: string; intro?: string;
  source?: string; cover?: string; duration?: number; href?: string; package?: string;
  body?: string; media?: string; lines?: { image?: string; en: string; start: number; end: number }[];
};
export type DiscoverySection = {
  id: string; title: string; kind: DiscoveryItem['kind']; source?: 'hotspots' | 'resources'; items: DiscoveryItem[];
};

export function discoveryRoot() {
  const path = process.env.DISCOVERY_ROOT || '/app/discovery';
  if (!isAbsolute(path)) throw new ServiceUnavailableException('discovery_root_invalid');
  return path;
}

export const revision = z.uuidv4().or(z.literal('0'));
const stateSchema = z.strictObject({
  version: revision,
  publishedVersion: z.uuidv4().nullable(),
  history: z.array(z.strictObject({ version: z.uuidv4(), publishedAt: z.iso.datetime() })),
});
export type DiscoveryState = z.infer<typeof stateSchema>;

export async function readState(root: string): Promise<DiscoveryState> {
  try {
    return stateSchema.parse(JSON.parse(await readFile(join(root, 'state.json'), 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { version: '0', publishedVersion: null, history: [] };
    }
    throw new ServiceUnavailableException('discovery_state_unavailable');
  }
}

export async function readSnapshot<T>(path: string): Promise<T> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch {
    throw new ServiceUnavailableException('discovery_snapshot_unavailable');
  }
}

export function assetPath(root: string, filename: string) {
  if (!assetName.test(filename)) throw new BadRequestException('invalid_discovery_asset');
  return join(root, 'assets', filename);
}

function byteRange(header: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;
  const from = Number(match[1]);
  const to = Number(match[2]);
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) return null;
  const start = match[1] ? from : Math.max(0, size - to);
  const end = match[1] && match[2] ? Math.min(to, size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}

export async function sendDiscoveryFile(
  root: string, filename: string, request: FastifyRequest, reply: FastifyReply, isPublic = false,
) {
  const path = assetPath(root, filename);
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    .catch(() => { throw new NotFoundException('discovery_file_missing'); });
  let streaming = false;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || !stat.size) throw new NotFoundException('discovery_file_missing');
    const etag = `"${filename}"`;
    reply.header('accept-ranges', 'bytes')
      .header('x-content-type-options', 'nosniff')
      .header('cache-control', isPublic && !filename.endsWith('.zip') ? 'public, max-age=3600' : 'private, no-store')
      .header('etag', etag);
    if (filename.endsWith('.zip')) {
      // Opaque download only. Never extract these bytes under a web root.
      reply.header('content-disposition', `attachment; filename="${filename}"`)
        .header('content-security-policy', "sandbox; default-src 'none'");
    }
    if (request.headers['if-none-match'] === etag) return reply.code(304).send();
    const header = request.headers.range;
    const ifRange = request.headers['if-range'];
    const partial = header !== undefined && (!ifRange || ifRange === etag);
    const range = partial ? byteRange(header, stat.size) : { start: 0, end: stat.size - 1 };
    if (!range) return reply.code(416).header('content-range', `bytes */${stat.size}`).send();
    const { start, end } = range;
    if (partial) reply.code(206).header('content-range', `bytes ${start}-${end}/${stat.size}`);
    reply.type(assetMime[filename.split('.')[1] as Extension]).header('content-length', end - start + 1);
    // Fastify's automatic HEAD route sets length to zero for an undefined payload.
    if (request.method === 'HEAD') return reply.send(Readable.from([]));
    const stream = handle.createReadStream({ start, end });
    streaming = true; // FileHandle.createReadStream closes the fd on completion, errors and client aborts.
    return reply.send(stream);
  } finally {
    if (!streaming) await handle.close();
  }
}
