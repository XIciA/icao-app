import 'reflect-metadata';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { packDiscovery } from '../scripts/discovery-seed';
import { RequireAdminAuthGuard } from '../src/admin/admin-auth.guard';
import type { AdminAuthService } from '../src/admin/admin-auth.service';
import { AdminRoleGuard } from '../src/admin/admin-role.guard';
import { DiscoveryAdminController } from '../src/admin/discovery-admin.controller';
import { DiscoveryAdminService } from '../src/admin/discovery-admin.service';
import { runDiscoveryCli } from '../src/admin/discovery-cli';
import { OptionalAuthGuard, type RequireAuthGuard } from '../src/auth/require-auth.guard';
import { API_CONFIG } from '../src/config';
import { DiscoveryController } from '../src/discovery/discovery.controller';
import { HttpErrorFilter } from '../src/http-error.filter';

const rootPath = '/v1/discovery';
const admin = '/v1/admin/discovery';
const picture = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');
const audio = Buffer.from('ID3 audio fixture for range testing');
const zip = Buffer.from('UEsDBBQAAAAAAMq5m13QKwo7DQAAAA0AAAAKAAAAaW5kZXguaHRtbDxwPlNhbXBsZTwvcD5QSwECFAMUAAAAAADKuZtd0CsKOw0AAAANAAAACgAAAAAAAAAAAAAAgAEAAAAAaW5kZXguaHRtbFBLBQYAAAAAAQABADgAAAA1AAAAAAA=', 'base64');
const perms = (identity: string) => ({ authorization: `Bearer ${identity}` });
const getAuth = (context: ExecutionContext) => {
  const req = context.switchToHttp().getRequest();
  if (req.headers.authorization !== 'Bearer learner') throw new UnauthorizedException();
  req.user = { id: 'free' };
  return true;
};

async function testApp() {
  const moduleRef = await Test.createTestingModule({
    controllers: [DiscoveryAdminController, DiscoveryController],
    providers: [DiscoveryAdminService, {
      provide: API_CONFIG, useValue: { accountIdentityHashSecret: 'test-only-discovery-fixture' },
    }],
  })
    .overrideGuard(RequireAdminAuthGuard).useValue(new RequireAdminAuthGuard({
      authenticate: async (token: string) => ({ id: token, role: token.startsWith('admin') ? 'admin' : 'editor' }),
    } as unknown as AdminAuthService))
    .overrideGuard(AdminRoleGuard).useValue(new AdminRoleGuard(new Reflector()))
    .overrideGuard(OptionalAuthGuard).useValue(new OptionalAuthGuard({
      canActivate: getAuth,
    } as unknown as RequireAuthGuard))
    .compile();
  const adapter = new FastifyAdapter({ logger: false });
  const app = moduleRef.createNestApplication(adapter);
  app.useGlobalFilters(new HttpErrorFilter());
  await app.init();
  const server = adapter.getInstance();
  await server.ready();
  return {
    close: () => app.close(),
    get: (url: string, headers = {}, method: 'GET' | 'HEAD' = 'GET') =>
      server.inject({ method, url, headers }),
    post: (action: string, payload: object, identity = 'admin') =>
      server.inject({ method: 'POST', url: `${admin}/${action}`, payload, headers: perms(identity) }),
  };
}

let dir: string;
let api: Awaited<ReturnType<typeof testApp>>;

beforeEach(async () => {
  dir = await mkdtemp(join(process.cwd(), '.discovery-test-'));
  vi.stubEnv('DISCOVERY_ROOT', join(dir, 'data'));
  api = await testApp();
});

afterEach(async () => {
  await api?.close();
  vi.unstubAllEnvs();
  await rm(dir, { force: true, recursive: true });
});

const upload = async (bytes: Buffer, ext: string) => {
  const response = await api.post('upload', { data: bytes.toString('base64'), ext, offset: 0, final: true });
  expect(response.statusCode).toBe(201);
  return response.json().data.asset as string;
};

describe('discovery publication', () => {
  it('starts empty, keeps drafts, stale edits and hidden metadata out of the public directory', async () => {
    expect((await api.get(rootPath)).json().data).toEqual({ version: '0', sections: [] });
    expect((await api.get(admin)).statusCode).toBe(401);
    expect((await api.get(admin, perms('editor'))).statusCode).toBe(403);
    expect((await api.post('publish', { baseVersion: '0' }, 'editor')).statusCode).toBe(403);
    const cover = await upload(picture, 'jpg');
    const media = await upload(audio, 'mp3');
    const hidden = await upload(Buffer.concat([picture, Buffer.from('secret')]), 'jpg');
    const visible = {
      kind: 'listen', id: 'lesson', title: 'Test', cover, media, source: 'omit author',
      lines: [{ en: 'Private lesson', start: 0, end: 1 }],
    };
    const sections = [
      { id: 'atc', title: 'ATC', kind: 'listen', items: [visible, { ...visible, id: 'secret', cover: hidden, hidden: true }] },
      { id: 'hidden', title: 'Hidden', kind: 'article', hidden: true, items: [] },
      { id: 'books', title: 'Public', kind: 'article', items: [{ id: 'article', title: 'Book', kind: 'article', body: 'Text' }] },
    ];
    const draft = (await api.post('draft', { baseVersion: '0', sections })).json().data;
    expect(draft.sections).toEqual(sections);
    const filename = cover.slice(6);
    expect((await api.get(`${rootPath}/assets/${filename}`)).statusCode).toBe(404);
    expect((await api.get(`${admin}/assets/${filename}`, perms('admin'))).rawPayload).toEqual(picture);
    const preview = (await api.post('preview', { sections })).json().data;
    expect(preview.sections).toHaveLength(2);
    expect((await api.get(rootPath)).json().data.sections).toEqual([]);
    expect((await api.post('publish', { baseVersion: '0' })).statusCode).toBe(409);
    const pub = (await api.post('publish', { baseVersion: draft.version })).json().data;
    expect(pub.publishedVersion).toBe(pub.version);
    expect((await api.get(`${admin}/published`, perms('admin'))).json().data.sections).toEqual(preview.sections);
    const list = (await api.get(rootPath)).json().data;
    expect(list.sections[0].items).toEqual([{
      kind: 'listen', id: 'lesson', title: 'Test', cover: `${rootPath}/assets/${filename}`,
    }]);
    expect(list.sections[1].items[0].body).toBeUndefined();
    expect((await api.get(`${rootPath}/items/article`)).json().data.body).toBe('Text');
    expect((await api.get(`${rootPath}/items/article`, perms('invalid'))).statusCode).toBe(401);
    expect((await api.get(`${rootPath}/items/secret`, perms('learner'))).statusCode).toBe(404);
    expect((await api.get(`${rootPath}/assets/${hidden.slice(6)}`)).statusCode).toBe(404);
    expect((await api.get(list.sections[0].items[0].cover)).rawPayload).toEqual(picture);
    const badDraft = (await api.post('draft', {
      baseVersion: pub.version, sections: [{ ...sections[0], items: [{ ...visible, media: undefined }] }],
    })).json().data;
    expect((await api.post('publish', { baseVersion: badDraft.version })).statusCode).toBe(400);
    expect((await api.get(rootPath)).json().data).toEqual(list);
    const restored = (await api.post('restore', { baseVersion: badDraft.version, version: pub.version })).json().data;
    expect(restored.sections).toEqual(sections);
    expect(restored.version).not.toBe(pub.version);
    expect(restored.publishedVersion).toBe(pub.version);
  });

  it('issues signed media only to logged-in users, supports seeking and revokes removed assets', async () => {
    const cover = await upload(picture, 'jpg');
    const media = await upload(audio, 'mp3');
    const image = await upload(Buffer.concat([picture, Buffer.from('photo')]), 'jpg');
    const sections = [{
      id: 'reading', title: 'Aviation', kind: 'read', items: [{
        id: 'book', kind: 'read', title: 'Example', media, cover,
        lines: [{ en: 'Text', start: 0, end: 1, image }],
      }],
    }];
    const draft = (await api.post('draft', { baseVersion: '0', sections })).json().data;
    const live = (await api.post('publish', { baseVersion: draft.version })).json().data;
    const url = `${rootPath}/items/book`;
    expect((await api.get(url)).statusCode).toBe(401);
    const data = (await api.get(url, perms('learner'))).json().data;
    const path = data.media.split('?')[0];
    expect((await api.get(path)).statusCode).toBe(403);
    expect((await api.get(data.media.replace(/\d{10}&/, '1000000000&'))).statusCode).toBe(403);
    expect((await api.get(data.media.replace(media.slice(6), image.slice(6)))).statusCode).toBe(403);
    expect((await api.get(data.lines[0].image)).statusCode).toBe(200);
    expect((await api.get(data.media)).rawPayload).toEqual(audio);
    const head = await api.get(data.media, {}, 'HEAD');
    expect(head.statusCode).toBe(200);
    expect(head.headers['content-length']).toBe(String(audio.length));
    expect(head.rawPayload.length).toBe(0);
    for (const [range, start, end] of [['bytes=0-1', 0, 2], ['bytes=2-', 2, audio.length], ['bytes=-4', audio.length - 4, audio.length]] as const) {
      const result = await api.get(data.media, { range });
      expect(result.statusCode).toBe(206);
      expect(result.headers['content-range']).toBe(`bytes ${start}-${end - 1}/${audio.length}`);
      expect(result.rawPayload).toEqual(audio.subarray(start, end));
    }
    for (const range of ['bytes=-0', 'bytes=150-', 'bytes=2-0', 'bytes=0-1,3-4', 'bytes=-']) {
      const invalid = await api.get(data.media, { range });
      expect(invalid.statusCode).toBe(416);
      expect(invalid.headers['content-range']).toBe(`bytes */${audio.length}`);
    }
    await runDiscoveryCli(['disable', live.version]);
    expect((await api.get(data.media)).statusCode).toBe(404);
    expect((await api.get(rootPath)).json().data.sections).toEqual([]);
  });

  it('validates links, kinds, timelines, asset paths, content types, data and editor ownership', async () => {
    const promo = (href: string) => [{ id: 'promo', title: 'P', kind: 'promo', items: [{ id: 'link', kind: 'promo', title: 'L', href }] }];
    for (const href of ['https://gift.readyoufife.com/', '/content/courses']) {
      expect((await api.post('preview', { sections: promo(href) })).statusCode).toBe(201);
    }
    for (const href of ['//bad', '/internal', 'http://host/', 'javascript:alert()', 'https://user@host/']) {
      expect((await api.post('preview', { sections: promo(href) })).statusCode).toBe(400);
    }
    const base = { id: 'book', kind: 'read', title: 'Book', cover: 'https://valid.test/cover.jpg',
      media: `asset:${'0'.repeat(64)}.mp3`, lines: [{ en: 'Text', start: 2, end: 1 }] };
    for (const override of [{}, { id: '../path' }, { id: 'read' }, { kind: 'video' }, { media: 'asset:../../oops.mp3' }]) {
      expect((await api.post('preview', {
        sections: [{ id: 'read', kind: 'read', title: 'R', items: [{ ...base, ...override }] }],
      })).statusCode).toBe(400);
    }
    const raw = { data: audio.toString('base64'), ext: 'mp3', offset: 0, final: false };
    expect((await api.post('upload', { ...raw, ext: 'jpg', final: true })).statusCode).toBe(400);
    expect((await api.post('upload', { ...raw, data: 'abc!' })).statusCode).toBe(400);
    const { id, offset } = (await api.post('upload', raw)).json().data;
    expect((await api.post('upload', { ...raw, id })).statusCode).toBe(409);
    expect((await api.post('upload', { ...raw, id, offset }, 'admin2')).statusCode).toBe(409);
    const uploaded = (await api.post('upload', { ...raw, id, offset, final: true })).json().data;
    expect(uploaded.offset).toBe(audio.length * 2);
    expect((await api.get(`${admin}/assets/${uploaded.asset.slice(6)}`, perms('admin'))).rawPayload)
      .toEqual(Buffer.concat([audio, audio]));
    expect((await api.get(`${admin}/assets/not-a-file`, perms('admin'))).statusCode).toBe(400);
  });

  it('delivers published promo packages as opaque attachments without exposing drafts or serving HTML', async () => {
    const invalid = Buffer.from('<html>plain text</html>').toString('base64');
    expect((await api.post('upload', { ext: 'html', data: invalid, final: true, offset: 0 })).statusCode).toBe(400);
    expect((await api.post('upload', { ext: 'zip', data: invalid, final: true, offset: 0 })).statusCode).toBe(400);
    const pkg = await upload(zip, 'zip');
    const filename = pkg.slice(6);
    const path = `${rootPath}/assets/${filename}`;
    const sections = (extra = {}, kind = 'promo') => [{
      id: 'campaigns', title: '活动', kind, items: [{ id: 'holiday', kind, title: '圣诞活动', package: pkg, ...extra }],
    }];
    for (const extra of [{ href: 'https://example.org' }, { cover: pkg }, { media: pkg }, { package: 'https://example.org/page.zip' }]) {
      expect((await api.post('draft', { baseVersion: '0', sections: sections(extra) })).statusCode).toBe(400);
    }
    expect((await api.post('draft', { baseVersion: '0', sections: sections({}, 'article') })).statusCode).toBe(400);
    const draft = (await api.post('draft', { baseVersion: '0', sections: sections() })).json().data;
    expect((await api.get(path)).statusCode).toBe(404);
    const preview = await api.get(`${admin}/assets/${filename}`, perms('admin'));
    expect(preview.headers['content-disposition']).toContain('attachment');
    expect(preview.rawPayload).toEqual(zip);
    expect((await api.post('publish', { baseVersion: draft.version })).statusCode).toBe(201);
    expect((await api.get(rootPath)).json().data.sections[0].items[0].package).toBe(path);
    expect((await api.get(`${rootPath}/items/holiday`)).json().data.package).toBe(path);
    const response = await api.get(path);
    expect(response.headers['content-disposition']).toBe(`attachment; filename="${filename}"`);
    expect(response.headers['content-type']).toBe('application/zip');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-security-policy']).toContain('sandbox');
    expect(response.rawPayload).toEqual(zip);
    expect((await api.get(`${path}/index.html`)).statusCode).toBe(404);
    expect((await api.get(path.replace('.zip', '.html'))).statusCode).toBe(404);
  });

  it('packages symlinks by value and imports, previews and publishes through the same storage with conflict checks', async () => {
    const seed = join(dir, 'seed');
    const pkg = join(dir, 'out');
    await mkdir(seed);
    await writeFile(join(dir, 'sound.mp3'), audio);
    await symlink(join(dir, 'sound.mp3'), join(seed, 'clip.mp3'));
    await writeFile(join(seed, 'cover.jpeg'), picture);
    await writeFile(join(seed, 'campaign.zip'), zip);
    const sections = [{ id: 'atc', title: 'A', kind: 'listen', items: [{
      id: 'one', title: 'One', kind: 'listen', cover: 'cover.jpeg', media: 'clip.mp3',
      lines: [{ en: 'Example', start: 0, end: 1 }],
    }] }, { id: 'events', title: 'Events', kind: 'promo', items: [
      { id: 'event', title: 'Event', kind: 'promo', package: 'campaign.zip' },
    ] }];
    const file = join(seed, 'seed.json');
    await writeFile(file, JSON.stringify({ sections }));
    expect((await packDiscovery(file, pkg)).files).toBe(3);
    const encoded = await readFile(join(pkg, 'draft.json'), 'utf8');
    expect(encoded).not.toContain(dir);
    expect(encoded).not.toContain('clip.mp3');
    const filename = JSON.parse(encoded).sections[0].items[0].media.slice(6);
    await writeFile(join(pkg, 'assets', filename), Buffer.concat([audio, picture]));
    await expect(runDiscoveryCli(['import', '0', pkg])).rejects.toThrow('discovery_asset_hash_mismatch');
    await writeFile(join(pkg, 'assets', filename), audio);
    await runDiscoveryCli(['import', '0', pkg]);
    const draft = (await runDiscoveryCli(['draft'])) as { version: string };
    expect((await api.get(rootPath)).json().data.sections).toEqual([]);
    const attempts = await Promise.allSettled([runDiscoveryCli(['publish', draft.version]), runDiscoveryCli(['publish', draft.version])]);
    expect(attempts.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    const live = await runDiscoveryCli(['published']);
    expect(live).toMatchObject(await runDiscoveryCli(['preview']));
    expect(live).toMatchObject(JSON.parse(encoded));
    expect((await api.get(rootPath)).json().data.sections).toHaveLength(2);
  });
});
