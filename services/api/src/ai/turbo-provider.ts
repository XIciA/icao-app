import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { open, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { ObservedAiInputException, ObservedAiServiceException } from './ai-error-observability';
import type { ProviderMeta } from './provider-meta';

export const TURBO_MODEL = 'doubao-seed-2-2-turbo-261215';
export const turboEnabled = () => Boolean(process.env.ARK_API_KEY?.trim());
type Media = { bytes: Buffer; mimeType: string };
type TurboRequest<T> = {
  system: string; prompt: string; audio?: Media; images?: Media[]; maxTokens?: number;
  reviewSchema?: Record<string, unknown>;
  rejectInterference?: boolean; signal?: AbortSignal; timeoutMs?: number; validate(data: unknown): T;
};
const pcmRate = 32000;
const audioLimit = 600 * pcmRate;
let decoding = 0;

/** Decode only bounded, inline recordings. Neither the app nor the provider gets a signed media URL. */
export async function recordingWav({ bytes, mimeType }: Media, signal?: AbortSignal) {
  if (!mimeType.startsWith('audio/') || !bytes.length || bytes.length > 16 * 1024 * 1024) throw new BadRequestException('invalid_audio');
  if (decoding >= 4) throw new ServiceUnavailableException('ai_upstream_limited');
  signal?.throwIfAborted();
  decoding++;
  try {
    // Phone recordings can put the M4A index at the end. Give the decoder a seekable
    // descriptor. Unlink the empty file before writing any audio, including on abort.
    const path = join(tmpdir(), 'icao-audio-' + randomUUID());
    const file = await open(path, 'wx+', 0o600);
    const pcm = await (async () => {
      await unlink(path);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesWritten } = await file.write(bytes, offset, bytes.length - offset, offset);
        if (!bytesWritten) throw new ServiceUnavailableException('ai_upstream_failed');
        offset += bytesWritten;
      }
      signal?.throwIfAborted();
      return new Promise<Buffer>((resolve, reject) => {
        const child = spawn('ffmpeg', ['-hide_banner','-loglevel','error','-nostdin','-xerror','-protocol_whitelist','fd',
          '-format_whitelist','mov,matroska,webm,wav,mp3,aac,ogg,flac','-threads','1','-i','fd:',
          '-map','0:a:0','-vn','-sn','-dn','-ar','16000','-ac','1','-f','s16le','pipe:1'],
        { stdio: [file.fd, 'pipe', 'ignore'], signal, timeout: 15000, killSignal: 'SIGKILL' });
        let size = 0;
        const chunks: Buffer[] = [];
        child.once('error', () => reject(new ServiceUnavailableException(signal?.aborted ? 'ai_cancelled' : 'ai_not_configured')));
        child.stdout!.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > audioLimit) child.kill('SIGKILL');
          else chunks.push(chunk);
        });
        child.once('close', code => {
          if (code !== 0 || size < 1600 || size > audioLimit) reject(new BadRequestException('invalid_audio'));
          else resolve(Buffer.concat(chunks));
        });
      });
    })().finally(() => file.close());
    let audible = false;
    for (let i = 0; i + 1 < pcm.length; i += 2) if (Math.abs(pcm.readInt16LE(i)) > 50) { audible = true; break; }
    if (!audible) throw new ObservedAiInputException('no_speech_detected', 0, {});
    const header = Buffer.from('524946460000000057415645666d74201000000001000100803e0000007d0000020010006461746100000000', 'hex');
    header.writeUInt32LE(pcm.length + 36, 4);
    header.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([header, pcm]);
  } finally { decoding--; }
}

/**
 * Conservative quality check for short readbacks only. Six contiguous 50 ms
 * frames of loud, nearly uncorrelated noise can completely mask a digit.
 * Never infer which word was said or compare a recording with an answer here.
 */
export function hasSustainedInterference(wav: Buffer) {
  const frameSamples = 800;
  const minPower = frameSamples * (0.1 * 32768) ** 2;
  let run = 0;
  for (let i = 44; i + frameSamples * 2 <= wav.length; i += frameSamples * 2) {
    let power = 0, lag1 = 0, lag2 = 0, lag3 = 0;
    let a = 0, b = 0, c = 0;
    for (let j = 0; j < frameSamples; j++) {
      const sample = wav.readInt16LE(i + 2 * j);
      power += sample * sample;
      lag1 += sample * a;
      lag2 += sample * b;
      lag3 += sample * c;
      c = b;
      b = a;
      a = sample;
    }
    const correlation = Math.max(Math.abs(lag1), Math.abs(lag2), Math.abs(lag3));
    run = power >= minPower && correlation < 0.14 * power ? run + 1 : 0;
    if (run >= 6) return true;
  }
  return false;
}

export async function generateTurbo<T>(input: TurboRequest<T>): Promise<{ data: T; meta: ProviderMeta }> {
  const key = process.env.ARK_API_KEY?.trim();
  if (!key) throw new ServiceUnavailableException('ai_not_configured');
  const start = Date.now();
  const timeout = AbortSignal.timeout(input.timeoutMs ?? 65000);
  const signal = input.signal ? AbortSignal.any([timeout, input.signal]) : timeout;
  if (Buffer.byteLength(input.prompt + input.system) > 350000) throw new BadRequestException('ai_material_too_long');
  const audio = input.audio ? await recordingWav(input.audio, signal) : undefined;
  if (audio && input.rejectInterference && hasSustainedInterference(audio))
    throw new ObservedAiInputException('no_speech_detected', 0, {});
  const images = input.images ?? [];
  if (images.reduce((sum, item) => sum + item.bytes.length, 0) > 12 * 1024 * 1024 ||
    images.some(item => !item.bytes.length || !['image/jpeg','image/png','image/webp'].includes(item.mimeType))) {
    throw new BadRequestException('ai_insufficient_material');
  }
  const content = [
    ...(audio ? [{ type: 'input_audio', input_audio: { format: 'wav', data: audio.toString('base64') } }] : []),
    ...images.map(item => ({ type: 'image_url', image_url: { url: 'data:' + item.mimeType + ';base64,' + item.bytes.toString('base64') } })),
    { type: 'text', text: input.prompt },
  ];
  const request = { model: TURBO_MODEL, max_tokens: input.maxTokens ?? 4000, thinking: { type: 'disabled' },
    response_format: input.reviewSchema
      ? { type: 'json_schema', json_schema: { name: 'learning_review', strict: true, schema: input.reviewSchema } }
      : { type: 'json_object' },
    stream: false,
    messages: [{ role: 'system', content: input.system }, { role: 'user', content }] };
  let response: Response;
  try {
    response = await fetch('https://ark.cn-beijing.volces.com/api/v3/chat/completions', {
      method:'POST', redirect:'error', signal, headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
  } catch {
    const code = timeout.aborted ? 'ai_timeout' : signal.aborted ? 'ai_cancelled' : 'ai_upstream_failed';
    throw new ObservedAiServiceException(code, 'unavailable', 1);
  }
  if (!response.ok) {
    void response.body?.cancel().catch(() => undefined);
    const code = response.status === 429 ? 'ai_upstream_limited' : response.status === 402 ? 'ai_upstream_balance_insufficient'
      : [401,403,404].includes(response.status) ? 'ai_upstream_auth_failed' : 'ai_upstream_failed';
    throw new ObservedAiServiceException(code, 'http_' + response.status, 1);
  }
  const meta: ProviderMeta = { attemptCount: 1, audioDurationSeconds: audio ? (audio.length - 44) / pcmRate : undefined };
  try {
    const payload = await response.json() as { usage?: { prompt_tokens: number; completion_tokens: number;
      prompt_tokens_details?: { audio_tokens?: number } }; choices?: { message?: { content?: string }; finish_reason?: string }[] };
    const usage = payload.usage;
    if (usage && [usage.prompt_tokens, usage.completion_tokens].every(v => Number.isSafeInteger(v) && v >= 0)) {
      meta.inputTokens = usage.prompt_tokens;
      meta.outputTokens = usage.completion_tokens;
      meta.audioTokens = audio ? usage.prompt_tokens_details?.audio_tokens : 0;
    }
    meta.timings = { totalMs: Date.now() - start };
    const choice = payload.choices?.[0];
    if (!choice?.message?.content || choice.finish_reason !== 'stop') throw new Error('incomplete');
    return { data: input.validate(JSON.parse(choice.message.content)), meta };
  } catch (error) {
    if (error instanceof ObservedAiInputException) throw new ObservedAiInputException(error.failureCode, 1, meta);
    throw new ObservedAiServiceException(signal.aborted ? 'ai_timeout' : 'ai_invalid_response', 'invalid_response', 1, meta);
  }
}
