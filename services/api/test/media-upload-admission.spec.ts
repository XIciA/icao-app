import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CollaborationMediaService } from '../src/learning-collaboration/media.service';
import { CollaborationController } from '../src/learning-collaboration/collaboration.controller';
import { VoicePracticeController } from '../src/voice-study/practice.controller';

const storage = vi.hoisted(() => ({ createClient: vi.fn<(...args: unknown[]) => object>(() => ({})) }));
vi.mock('@supabase/supabase-js', () => ({ createClient: storage.createClient }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function fixture() {
  const media = new CollaborationMediaService({} as never, {} as never, {
    supabaseUrl: 'https://storage.invalid', supabaseSecretKey: 'synthetic',
  } as never);
  const upload = vi.spyOn(media, 'upload').mockResolvedValue({ id: 'stored' } as never);
  const practiceUpload = vi.fn(async () => ({ id: 'stored' }));
  return {
    media, upload, practiceUpload,
    collaboration: new CollaborationController({} as never, {} as never, media),
    practice: new VoicePracticeController({ upload: practiceUpload } as never, {} as never, media),
  };
}

function request(practice: boolean, bytes: Promise<Buffer> = Promise.resolve(Buffer.alloc(128))) {
  const toBuffer = vi.fn(() => bytes);
  const parts = vi.fn(async function* () {
    yield { type: 'file', fieldname: 'audio', mimetype: 'audio/wav', toBuffer };
    yield { type: 'field', fieldname: 'payload', value: JSON.stringify({
      id: randomUUID(), durationMillis: 1000, dataGeneration: 0,
      ...(practice ? {} : { name: 'Test recording' }),
    }) };
  });
  const value = { id: randomUUID(), user: { id: randomUUID() }, isMultipart: () => true, parts };
  return { toBuffer, parts, value: value as unknown as Parameters<CollaborationController['upload']>[0] };
}

describe('shared media upload admission before request buffering', () => {
  it('bounds 100 overlapping uploads across both routes and rejects overflow before parsing', async () => {
    const f = fixture();
    let finish!: (bytes: Buffer) => void;
    const pending = new Promise<Buffer>(resolve => { finish = resolve; });
    const first = request(false, pending), second = request(true, pending);
    const admitted = [f.collaboration.upload(first.value), f.practice.upload(second.value, randomUUID())];
    const overflow = Array.from({ length: 98 }, (_, index) => ({ index, req: request(index % 2 === 0) }));
    const rejected = await Promise.allSettled(overflow.map(({ index, req }) => index % 2 === 0
      ? f.practice.upload(req.value, randomUUID()) : f.collaboration.upload(req.value)));
    expect(rejected.every(result => result.status === 'rejected' && result.reason.getStatus() === 503
      && result.reason.message === 'media_upload_busy')).toBe(true);
    for (const { req } of overflow) { expect(req.parts).not.toHaveBeenCalled(); expect(req.toBuffer).not.toHaveBeenCalled(); }
    finish(Buffer.alloc(128));
    await Promise.all(admitted);
    expect(f.upload).toHaveBeenCalledTimes(1);
    expect(f.practiceUpload).toHaveBeenCalledTimes(1);
    await expect(f.collaboration.upload(request(false).value)).resolves.toMatchObject({ data: { id: 'stored' } });
  });

  it('releases admission on aborted multipart reads and storage failures', async () => {
    const f = fixture();
    const aborted = request(true, Promise.reject(new DOMException('Upload aborted', 'AbortError')));
    await expect(f.practice.upload(aborted.value, randomUUID())).rejects.toMatchObject({ name: 'AbortError' });
    f.upload.mockRejectedValueOnce(new Error('storage_failed'));
    await expect(f.collaboration.upload(request(false).value)).rejects.toThrow('storage_failed');
    await expect(Promise.all([
      f.practice.upload(request(true).value, randomUUID()),
      f.collaboration.upload(request(false).value),
    ])).resolves.toHaveLength(2);
  });

  it('allows 100 short interleaved uploads to reuse the two slots without artificial cooldown', async () => {
    const f = fixture();
    for (let wave = 0; wave < 50; wave++) {
      const results = await Promise.all([
        f.practice.upload(request(true).value, randomUUID()),
        f.collaboration.upload(request(false).value),
      ]);
      for (const result of results) expect(result).toMatchObject({ data: { id: 'stored' } });
    }
    expect(f.upload).toHaveBeenCalledTimes(50);
    expect(f.practiceUpload).toHaveBeenCalledTimes(50);
  });

  it('bounds the existing storage client fetch and retains caller cancellation', async () => {
    fixture();
    const options = storage.createClient.mock.calls.at(-1)?.[2] as unknown as { global: { fetch: typeof fetch } };
    const timeout = new AbortController();
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
    const underlying = vi.fn<typeof fetch>(async (_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    }));
    vi.stubGlobal('fetch', underlying);
    const expires = options.global.fetch('https://storage.invalid/object');
    const expired = expect(expires).rejects.toMatchObject({ name: 'TimeoutError' });
    timeout.abort(new DOMException('Timed out', 'TimeoutError'));
    await expired;
    expect(timeoutSpy).toHaveBeenCalledWith(10_000);
    const nextTimeout = new AbortController();
    timeoutSpy.mockReturnValue(nextTimeout.signal);
    const caller = new AbortController();
    const cancelled = options.global.fetch('https://storage.invalid/object', { signal: caller.signal });
    const cancelledResult = expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    caller.abort();
    await cancelledResult;
  });
});
