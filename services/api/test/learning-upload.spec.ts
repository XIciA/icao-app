import multipart from '@fastify/multipart';
import { COMMERCE_ENVIRONMENT_HEADER, CURRENT_AI_CONSENT_POLICY_VERSION } from '@icao/contracts';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Readable } from 'node:stream';
import { setImmediate } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { AiController } from '../src/ai/ai.controller';
import type { AiOperationGrant, AiService } from '../src/ai/ai.service';
import type { ContentAccessService } from '../src/content-access/content-access.service';
import type { ResourceService } from '../src/resource/resource.service';

const operationId = '81000000-0000-4000-8000-000000000005';
const source = { bankId: 'opi', categoryId: 'other', topicId: 'weather', version: 17, checksum: 'a'.repeat(64) };
const mock = { sessionId: 'exam-1', itemId: 'item-2', recordingId: 'rec-3' };
const imagePath = '/question-bank-assets/opi/weather.png';
const audioBytes = Buffer.alloc(75_000, 0x21);

it.each([
  { audioFirst: true, split: false },
  { audioFirst: true, split: true },
  { audioFirst: false, split: true },
])('Fastify preserves all metadata and audio when audioFirst=$audioFirst and split=$split', async ({ audioFirst, split }) => {
  const adapter = new FastifyAdapter({ bodyLimit: 16 * 1024 * 1024, logger: false });
  adapter.registerParserMiddleware(undefined, true);
  const app = adapter.getInstance();
  await app.register(multipart, { limits: { fileSize: 8 * 1024 * 1024, files: 3, fields: 8, parts: 12 } });
  const grant: AiOperationGrant = {
    userId: 'student', environment: 'sandbox', policyVersion: CURRENT_AI_CONSENT_POLICY_VERSION,
    consentRevision: 5, nonce: 'test-grant', expiresAt: Date.now() + 30_000,
  };
  const admitOperation = vi.fn(async () => grant);
  const reviewImage = vi.fn(async () => ({ bytes: Buffer.from('mock-image'), mimeType: 'image/png' }));
  const learningReview = vi.fn(async (...args: Parameters<AiService['learningReview']>) => {
    await args[7]();
    return { transcript: 'Clear skies.' };
  });
  const getTopic = vi.fn(async () => ({ topic: { cards: [
    { id: 'scene', kind: 'image', image: imagePath }, { id: 'q-1', audioText: 'What do you see?' },
  ] } }));
  const controller = new AiController({ admitOperation, learningReview } as unknown as AiService,
    { getTopic, assertEnvironmentAuthorized: vi.fn() } as unknown as ContentAccessService,
    { reviewImage } as unknown as ResourceService);
  app.post('/v1/ai/learning-review', request => controller.learning(request.body, Object.assign(request, {
    auth: { sessionId: 'login' }, user: { id: 'student' },
  }) as unknown as Parameters<AiController['learning']>[1]));
  try {
    const form = new FormData();
    const addAudio = () => form.append('audio', new Blob([audioBytes], { type: 'audio/mp4' }), 'answer.m4a');
    if (audioFirst) addAudio();
    form.append('source', JSON.stringify(source));
    form.append('questionId', 'q-1');
    form.append('mock', JSON.stringify(mock));
    if (!audioFirst) addAudio();
    const multipartBody = new Response(form);
    const body = Buffer.from(await multipartBody.arrayBuffer());
    const boundary = audioFirst ? body.indexOf('name="source"') : body.indexOf('name="audio"');
    expect(boundary).toBeGreaterThan(audioFirst ? audioBytes.length : 0);
    async function* chunks() {
      yield body.subarray(0, boundary);
      await setImmediate();
      yield body.subarray(boundary);
    }
    const response = await app.inject({
      method: 'POST', url: '/v1/ai/learning-review', payload: split ? Readable.from(chunks()) : body,
      headers: {
        'content-type': multipartBody.headers.get('content-type')!, 'x-ai-operation-id': operationId,
        [COMMERCE_ENVIRONMENT_HEADER]: 'sandbox',
      },
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(admitOperation).toHaveBeenCalledWith('student', 'sandbox');
    expect(getTopic).toHaveBeenCalledWith('opi', 'other', 'weather', 'student', 'login', 'sandbox', expect.any(Date), source);
    expect(reviewImage).toHaveBeenCalledWith(imagePath, 'student', 'login', 'sandbox');
    expect(learningReview).toHaveBeenCalledTimes(1);
    const args = learningReview.mock.calls[0]!;
    expect(args.slice(2, 5)).toEqual([operationId, grant, { source, questionId: 'q-1', mock }]);
    expect(args[6]?.mimeType).toBe('audio/mp4');
    expect(args[6]?.bytes.equals(audioBytes)).toBe(true);
  } finally {
    await app.close();
  }
});
