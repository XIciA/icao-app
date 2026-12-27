import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, mkdir, open, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { z } from 'zod';
import { assetPath, type Extension } from '../discovery/discovery-files';

const MiB = 1024 * 1024;
export const assetLimit = (ext: Extension) => ({ mp4: 512, m4a: 128, mp3: 128, zip: 12, jpg: 12, png: 12, webp: 12 })[ext] * MiB;
const extensions = z.enum(['mp4', 'm4a', 'mp3', 'jpg', 'png', 'webp', 'zip']);
const noFollow = constants.O_NOFOLLOW | constants.O_NONBLOCK;

export const uploadSchema = z.strictObject({
  id: z.uuidv4().optional(), offset: z.number().int().nonnegative(), final: z.boolean(),
  data: z.string().min(4).max(699_052), ext: extensions,
});

function validFormat(header: Buffer, ext: Extension) {
  const tag = (at: number, value: string) => header.toString('latin1', at, at + value.length) === value;
  switch (ext) {
    case 'zip': return tag(0, 'PK\x03\x04');
    case 'png': return tag(0, '\x89PNG\r\n\x1a\n') && tag(12, 'IHDR');
    case 'jpg': return tag(0, '\xff\xd8\xff');
    case 'webp': return tag(0, 'RIFF') && tag(8, 'WEBP') && tag(12, 'VP8');
    case 'mp3': return tag(0, 'ID3') || (header[0] === 255 && ((header[1] ?? 0) & 0xe6) === 0xe2);
    case 'mp4':
    case 'm4a': return tag(4, 'ftyp') && /^(?:isom|iso[2-9]|mp4[12]|M4[AV] |avc1|dash|MSNV)$/.test(header.toString('latin1', 8, 12));
  }
}

/** Read only regular files without following an uploaded link. Full hashing is
 * done when materializing an immutable asset, not on each learner's request. */
export async function inspectAsset(path: string, ext: Extension, hash: boolean) {
  const handle = await open(path, constants.O_RDONLY | noFollow)
    .catch(() => { throw new BadRequestException('discovery_asset_missing'); });
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size < 16 || stat.size > assetLimit(ext)) {
      throw new BadRequestException('discovery_invalid_asset_size');
    }
    const header = Buffer.alloc(16);
    await handle.read(header, 0, 16, 0);
    if (!validFormat(header, ext)) throw new BadRequestException('discovery_invalid_asset_format');
    if (!hash) return;
    const digest = createHash('sha256');
    for await (const bytes of handle.createReadStream({ autoClose: false, start: 0 })) digest.update(bytes);
    return `${digest.digest('hex')}.${ext}`;
  } finally {
    await handle.close();
  }
}

export async function addAsset(root: string, temporary: string, ext: Extension, expected?: string) {
  const filename = (await inspectAsset(temporary, ext, true))!;
  if (expected && filename !== expected) throw new BadRequestException('discovery_asset_hash_mismatch');
  await mkdir(join(root, 'assets'), { recursive: true });
  const target = assetPath(root, filename);
  try {
    await link(temporary, target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    if (await inspectAsset(target, ext, true) !== filename) throw new ConflictException('discovery_asset_corrupt');
  }
  return `asset:${filename}`;
}

export async function uploadChunk(root: string, owner: string, input: z.infer<typeof uploadSchema>) {
  const { data, ext, offset, final } = input;
  const bytes = Buffer.from(data, 'base64');
  if (!bytes.length || bytes.length > MiB / 2 || data !== bytes.toString('base64') ||
      offset + bytes.length > assetLimit(ext) || (!input.id && offset !== 0)) {
    throw new BadRequestException('discovery_invalid_chunk');
  }
  const dir = join(root, 'uploads');
  await mkdir(dir, { recursive: true });
  const id = input.id ?? randomUUID();
  const editor = createHash('sha256').update(owner).digest('hex');
  const partial = join(dir, `${editor}-${id}.${ext}.part`);
  const lock = `${partial}.lock`;
  const reservation = await open(lock, 'wx').catch(error => {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new ConflictException('discovery_upload_busy');
    throw error;
  });
  let remove = false;
  try {
    const handle = await open(partial, constants.O_WRONLY | constants.O_APPEND | noFollow |
      (input.id ? 0 : constants.O_EXCL | constants.O_CREAT), 0o640).catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new ConflictException('discovery_upload_not_found');
      throw error;
    });
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size !== offset) throw new ConflictException('discovery_upload_offset_mismatch');
      await handle.writeFile(bytes);
      if (final) await handle.sync();
    } finally {
      await handle.close();
    }
    remove = final;
    const asset = final ? await addAsset(root, partial, ext) : undefined;
    return { id, offset: offset + bytes.length, asset };
  } finally {
    await reservation.close();
    await unlink(lock);
    if (remove) await unlink(partial);
  }
}
