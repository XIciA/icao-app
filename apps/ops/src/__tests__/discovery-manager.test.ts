jest.mock('../discovery-manager.css', () => ({}));
jest.mock('../api', () => ({
  opsApi: () => Promise.resolve(undefined),
  opsResponse: () => Promise.resolve(undefined),
}));

import {
  bytesToBase64,
  ChunkUploadError,
  computeDraftDiff,
  DiscoveryManager,
  friendlyDiscoveryError,
  isConflictError,
  moveItem,
  normalizeAssetExt,
  parseLinesJsonImport,
  sanitizeSectionsForApi,
  slugifyDiscoveryId,
  uploadDiscoveryAssetChunked,
  validateCatalogForDraft,
  validateCatalogForPublish,
  validateHttpsUrl,
  type DiscoverySection,
  type DiscoveryUploadResponse,
} from '../DiscoveryManager';

// Ambient Jest global types so `apps/ops` tsc (`types: ["vite/client"]`) and root Jest both pass cleanly.
declare global {
  const jest: {
    mock: (moduleName: string, factory?: () => unknown) => void;
  };
  function describe(name: string, fn: () => void): void;
  function it(name: string, fn: () => void | Promise<void>): void;
  function expect(actual: unknown): {
    toBe: (expected: unknown) => void;
    toEqual: (expected: unknown) => void;
    toMatchObject: (expected: Record<string, unknown>) => void;
    toHaveLength: (len: number) => void;
    toContain: (item: unknown) => void;
    toBeDefined: () => void;
    toBeUndefined: () => void;
    toBeGreaterThan: (n: number) => void;
    not: {
      toHaveProperty: (prop: string) => void;
      toContain: (item: unknown) => void;
    };
    rejects: {
      toMatchObject: (expected: Record<string, unknown>) => Promise<void>;
    };
  };
}

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

describe('DiscoveryManager production contract helpers', () => {
  it('exports DiscoveryManager as a zero-arg function component', () => {
    expect(typeof DiscoveryManager).toBe('function');
    expect(DiscoveryManager.length).toBe(0);
  });

  it('strictly validates external HTTPS URLs for promo targets', () => {
    expect(validateHttpsUrl('https://gift.readyoufife.com/')).toMatchObject({
      valid: true,
      normalized: 'https://gift.readyoufife.com/',
    });
    expect(validateHttpsUrl('  https://readyoufife.com/app-guide/index.html?v=2  ')).toMatchObject({
      valid: true,
      normalized: 'https://readyoufife.com/app-guide/index.html?v=2',
    });

    for (const invalid of [
      '',
      'http://gift.readyoufife.com/',
      '/content/courses',
      'javascript:alert(1)',
      'https://user:pass@readyoufife.com/',
      'https://readyoufife.com/has space',
      'https://readyoufife.com/back\\slash',
      `https://readyoufife.com/${'a'.repeat(2050)}`,
    ]) {
      expect(validateHttpsUrl(invalid).valid).toBe(false);
    }
  });

  it('sanitizes sections to match backend strictObject schemas and validates draft vs publish rules', () => {
    const rawSections: DiscoverySection[] = [
      {
        id: 'promo-top',
        title: '  精选活动  ',
        kind: 'promo',
        source: 'hotspots', // illegal on promo -> must be stripped
        items: [
          {
            id: 'promo-christmas',
            kind: 'video', // mismatched -> forced to section kind
            title: '  圣诞活动  ',
            subtitle: '   ',
            href: 'https://gift.readyoufife.com/',
            cover: `asset:${HASH_A}.jpg`,
            media: `asset:${HASH_B}.mp4`, // illegal on promo -> must be stripped
            body: 'should strip',
          },
        ],
      },
      {
        id: 'atc-listening',
        title: '陆空通话精听',
        kind: 'listen',
        items: [
          {
            id: 'atc-concord',
            kind: 'listen',
            title: '学员飞行时发动机失效',
            subtitle: '康科德 · N117TS',
            source: 'Should Be Stripped For Listen',
            cover: `asset:${HASH_A}.webp`,
            media: `asset:${HASH_B}.m4a`,
            duration: 12.5,
            lines: [
              { en: '  Concord Tower, Cessna 117TS.  ', zh: '  康科德塔台  ', who: '飞行学员', role: 'crew', start: 0, end: 5.5 },
              { en: 'Roger, cleared to land.', zh: '', who: '管制员', role: 'atc', start: 6.0, end: 12.0 },
            ],
          },
        ],
      },
      {
        id: 'draft-hidden-video',
        title: '待完善视频栏目',
        kind: 'video',
        hidden: true,
        items: [
          {
            id: 'video-unfinished',
            kind: 'video',
            title: '未上传成片的草稿视频',
            // missing cover & media is allowed when hidden
          },
        ],
      },
    ];

    const clean = sanitizeSectionsForApi(rawSections);
    expect(clean[0]).not.toHaveProperty('source');
    expect(clean[0]?.items[0]).toMatchObject({
      id: 'promo-christmas',
      kind: 'promo',
      title: '圣诞活动',
      href: 'https://gift.readyoufife.com/',
    });
    expect(clean[0]?.items[0]).not.toHaveProperty('subtitle');
    expect(clean[0]?.items[0]).not.toHaveProperty('media');
    expect(clean[0]?.items[0]).not.toHaveProperty('body');

    expect(clean[1]?.items[0]).not.toHaveProperty('source');
    expect(clean[1]?.items[0]?.lines?.[1]).not.toHaveProperty('zh');

    expect(validateCatalogForDraft(clean)).toHaveLength(0);
    expect(validateCatalogForPublish(clean)).toHaveLength(0);

    // Unhiding incomplete video must block publish
    const exposed = clean.map(s => (s.id === 'draft-hidden-video' ? { ...s, hidden: undefined } : s));
    const publishIssues = validateCatalogForPublish(exposed);
    expect(publishIssues.length).toBeGreaterThan(0);

    // Global duplicate ID (item id === section id) must fail draft validation
    const dupId: DiscoverySection[] = [
      { id: 'shared-id', title: 'A', kind: 'article', items: [{ id: 'shared-id', kind: 'article', title: 'B', body: 'ok' }] },
    ];
    expect(validateCatalogForDraft(dupId).some(i => i.message.includes('重复'))).toBe(true);
  });

  it('imports and strictly validates direct lines JSON, wrapper JSON, and readings blocks JSON', () => {
    // 1. Direct Line[] array
    const validDialogue = parseLinesJsonImport(JSON.stringify([
      { en: 'Mayday, Mayday, Mayday.', zh: '遇险求救。', who: '机组', role: 'crew', start: 0, end: 3.2 },
      { en: 'Roger Mayday, say intentions.', zh: '收到遇险，报告意图。', who: '管制员', role: 'atc', start: 3.5, end: 7.4 },
    ]), 10);
    expect(validDialogue.ok).toBe(true);
    expect(validDialogue.format).toBe('lines-array');
    expect(validDialogue.lines).toHaveLength(2);

    // 2. Wrapper object with metadata
    const wrapper = parseLinesJsonImport(JSON.stringify({
      title: 'A320 燃油监控',
      subtitle: 'Fuel monitoring on A320 Family aircraft',
      source: 'Airbus Safety First',
      duration: 20,
      lines: [
        { en: 'Paragraph one.', zh: '第一段。', group: 1, heading: 'INTRO', start: 0, end: 8.5, image: `asset:${HASH_A}.jpg`, imageAspectRatio: 1.5 },
        { en: 'Paragraph two.', group: 2, start: 8.5, end: 19.8 },
      ],
    }));
    expect(wrapper.ok).toBe(true);
    expect(wrapper.format).toBe('item-wrapper');
    expect(wrapper.metadata).toMatchObject({ title: 'A320 燃油监控', duration: 20 });
    expect(wrapper.lines).toHaveLength(2);

    // 3. Complete aligned readings/*.json blocks structure
    const alignedReadings = parseLinesJsonImport(JSON.stringify({
      titleZh: '预防燃油溢漏',
      summary: '回顾防满溢保护机制',
      authors: 'Airbus Engineering',
      blocks: [
        { line: 10, kind: 'h', en: 'OVERFLOW PROTECTION', zh: '溢流保护' },
        { line: 12, kind: 'image', image: `asset:${HASH_A}.png`, caption: '图 1', imageAspectRatio: 1.6 },
        { line: 14, kind: 'p', en: 'Fuel tanks are designed with vent lines.', zh: '燃油箱配有通气管路。', start: 0, end: 6.2 },
      ],
    }));
    expect(alignedReadings.ok).toBe(true);
    expect(alignedReadings.format).toBe('readings-blocks');
    expect(alignedReadings.metadata).toMatchObject({ title: '预防燃油溢漏', intro: '回顾防满溢保护机制', source: 'Airbus Engineering' });
    expect(alignedReadings.lines[0]).toMatchObject({
      heading: 'OVERFLOW PROTECTION',
      image: `asset:${HASH_A}.png`,
      caption: '图 1',
      imageAspectRatio: 1.6,
    });

    // 4. Translation-only .generated/coordination/readings/*.json -> rejects lines cleanly + surfaces metadata & zh blocks
    const zhOnlyReadings = parseLinesJsonImport(JSON.stringify({
      titleZh: '预防A320系列飞机燃油溢漏',
      summary: '本文回顾防满溢机制。',
      authors: 'Stéphane BERNARD',
      blocks: [
        { line: 21, kind: 'p', zh: '更新日期：2020年3月9日' },
        { line: 23, kind: 'p', zh: '空客收到多起事件报告。' },
      ],
    }));
    expect(zhOnlyReadings.ok).toBe(false);
    expect(zhOnlyReadings.format).toBe('readings-blocks');
    expect(zhOnlyReadings.errors).toHaveLength(2);
    expect(zhOnlyReadings.metadata).toMatchObject({ title: '预防A320系列飞机燃油溢漏' });
    expect(zhOnlyReadings.readingsZhBlocks).toEqual(['更新日期：2020年3月9日', '空客收到多起事件报告。']);

    // 5. Line-level strict errors: unknown key, invalid role, reversed time, relative image path, duration overflow
    const badLines = parseLinesJsonImport(JSON.stringify([
      { en: 'Line 1', start: 5, end: 4, role: 'pilot', extraKey: true, image: 'figures/local.jpg' },
      { en: 'Line 2', start: 2, end: 15 },
    ]), 10);
    expect(badLines.ok).toBe(false);
    expect(badLines.errors.some(e => e.message.includes('extraKey'))).toBe(true);
    expect(badLines.errors.some(e => e.message.includes('role'))).toBe(true);
    expect(badLines.errors.some(e => e.message.includes('结束时间'))).toBe(true);
    expect(badLines.errors.some(e => e.message.includes('本地相对路径'))).toBe(true);
    expect(badLines.errors.some(e => e.message.includes('早于上一句'))).toBe(true);
    expect(badLines.errors.some(e => e.message.includes('超出条目总时长'))).toBe(true);
  });

  it('encodes canonical base64 and performs chunked upload matching POST /v1/admin/discovery/upload', async () => {
    const raw = new Uint8Array(257);
    for (let i = 0; i < raw.length; i += 1) raw[i] = i % 256;
    const encoded = bytesToBase64(raw);
    const decodedBin = atob(encoded);
    const roundTripped = new Uint8Array(decodedBin.length);
    for (let i = 0; i < decodedBin.length; i += 1) roundTripped[i] = decodedBin.charCodeAt(i);
    expect(Array.from(roundTripped)).toEqual(Array.from(raw));
    expect(normalizeAssetExt('Cover.JPEG')).toBe('jpg');
    expect(normalizeAssetExt('lesson.m4a')).toBe('m4a');
    expect(normalizeAssetExt('archive.zip')).toBe(null);

    const payloadBytes = new Uint8Array(2500);
    payloadBytes.fill(0x41);
    const fakeBlob = new Blob([payloadBytes]);
    const calls: Array<{ id?: string; offset: number; final: boolean; data: string; ext: string }> = [];
    const percents: number[] = [];

    const asset = await uploadDiscoveryAssetChunked({
      file: fakeBlob,
      ext: 'jpg',
      chunkSize: 1024,
      onProgress: p => percents.push(Math.round(p.percent)),
      uploader: async (payload): Promise<DiscoveryUploadResponse> => {
        calls.push(payload);
        const decodedLen = atob(payload.data).length;
        const nextOffset = payload.offset + decodedLen;
        return {
          id: payload.id ?? '11111111-2222-4333-8444-555555555555',
          offset: nextOffset,
          asset: payload.final ? `asset:${HASH_A}.jpg` : undefined,
        };
      },
    });

    expect(asset).toBe(`asset:${HASH_A}.jpg`);
    expect(calls).toHaveLength(3);
    expect(calls[0]).not.toHaveProperty('id');
    expect(calls[0]).toMatchObject({ offset: 0, final: false, ext: 'jpg' });
    expect(calls[1]).toMatchObject({ id: '11111111-2222-4333-8444-555555555555', offset: 1024, final: false });
    expect(calls[2]).toMatchObject({ id: '11111111-2222-4333-8444-555555555555', offset: 2048, final: true });
    expect(percents[percents.length - 1]).toBe(100);

    // Auto-restart once on discovery_upload_offset_mismatch during resume
    let attempt = 0;
    const recovered = await uploadDiscoveryAssetChunked({
      file: fakeBlob,
      ext: 'mp3',
      chunkSize: 1500,
      resumeId: 'stale-upload-id',
      resumeOffset: 1500,
      uploader: async (payload): Promise<DiscoveryUploadResponse> => {
        attempt += 1;
        if (attempt === 1) throw new Error('discovery_upload_offset_mismatch');
        const decodedLen = atob(payload.data).length;
        return {
          id: payload.id ?? '22222222-2222-4333-8444-555555555555',
          offset: payload.offset + decodedLen,
          asset: payload.final ? `asset:${HASH_B}.mp3` : undefined,
        };
      },
    });
    expect(recovered).toBe(`asset:${HASH_B}.mp3`);
    expect(attempt).toBe(3);

    // AbortSignal cancellation
    const controller = new AbortController();
    controller.abort();
    await expect(uploadDiscoveryAssetChunked({
      file: fakeBlob,
      ext: 'jpg',
      signal: controller.signal,
      uploader: async () => ({ id: 'x', offset: 0 }),
    })).rejects.toMatchObject({ aborted: true, code: 'upload_aborted' });

    // Reject file < 16 bytes
    await expect(uploadDiscoveryAssetChunked({
      file: new Blob([new Uint8Array(8)]),
      ext: 'jpg',
      uploader: async () => ({ id: 'x', offset: 0 }),
    })).rejects.toMatchObject({ code: 'discovery_invalid_asset_size' });
    expect(new ChunkUploadError('request_failed', 1024, 'u1').offset).toBe(1024);
  });

  it('handles version conflicts, reordering, slugification, and published vs draft diffing', () => {
    expect(isConflictError(new Error('discovery_version_conflict'))).toBe(true);
    expect(isConflictError(new Error('discovery_writer_busy'))).toBe(true);
    expect(isConflictError(new Error('discovery_invalid_timeline'))).toBe(false);
    expect(friendlyDiscoveryError(new Error('discovery_version_conflict'))).toContain('版本冲突');

    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);

    const used = new Set(['scene-900', 'scene-900-2']);
    expect(slugifyDiscoveryId('Scene 900!', 'video', used)).toBe('scene-900-3');

    const published: DiscoverySection[] = [
      { id: 'sec-a', title: '精读', kind: 'read', items: [{ id: 'r1', kind: 'read', title: '原文一' }] },
    ];
    const draft: DiscoverySection[] = [
      {
        id: 'sec-a',
        title: '航空英语精读',
        kind: 'read',
        items: [
          { id: 'r1', kind: 'read', title: '原文一（修订）' },
          { id: 'r2', kind: 'read', title: '新增精读' },
        ],
      },
      { id: 'sec-b', title: '视频', kind: 'video', items: [] },
    ];
    const diff = computeDraftDiff(published, draft);
    expect(diff.addedSections).toEqual(['视频']);
    expect(diff.updatedSections).toEqual(['航空英语精读']);
    expect(diff.addedItems).toHaveLength(1);
    expect(diff.updatedItems).toHaveLength(1);
    expect(diff.totalChanges).toBe(4);
  });
});
