import { BadRequestException, Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { RequireAuthGuard } from './auth/require-auth.guard';
import type { AuthenticatedRequest } from './auth/auth.types';
import { DatabaseService } from './database/database.service';
import { productClickEvents } from './database/schema';

export const PRODUCT_CLICK_EVENTS = [
  'bank_open',
  'feature_open',
  'audio_play',
  'record',
  'highlight',
  'tag',
  'dictionary',
  'transcription',
  'analysis',
  'membership_open',
  'purchase',
] as const;

export type ProductClickEventName = (typeof PRODUCT_CLICK_EVENTS)[number];
export type ClickChannelName = 'ios' | 'android' | 'web' | 'legacy';

export const NEW_FEATURE_OPEN_CONTEXTS = [
  'tools',
  'discover',
  'global-search',
  'atc-listen',
  'close-reading',
  'scenes900',
  'app-guide',
  'christmas',
  'resources',
  'hotspot',
  'radio',
  'vocab',
] as const;

export const LEGACY_FEATURE_OPEN_CONTEXTS = [
  'voice-study',
  'mock-exam',
  'courses',
  'app-download',
  'training',
  'teaching',
  'ai-report',
  'vocabulary',
  'hotspots',
  'audio',
  'mock',
  'study',
] as const;

export const FEATURE_OPEN_CONTEXT_ALLOWLIST: ReadonlySet<string> = new Set([
  ...NEW_FEATURE_OPEN_CONTEXTS,
  ...LEGACY_FEATURE_OPEN_CONTEXTS,
]);

const CHANNEL_PREFIX_PATTERN = /^(ios|android|web)\/(.+)$/i;
const FEATURE_SLUG_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const SAFE_LEGACY_CONTEXT_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}(?:\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,31})?$/;
const NUMERIC_PII_PATTERN = /^\d{7,}$/;

export function parseClickEventContext(rawContext: string): {
  channel: ClickChannelName;
  baseContext: string;
} {
  const prefixed = CHANNEL_PREFIX_PATTERN.exec(rawContext);
  if (prefixed && prefixed[1] && prefixed[2] !== undefined) {
    return {
      channel: prefixed[1].toLowerCase() as Exclude<ClickChannelName, 'legacy'>,
      baseContext: prefixed[2],
    };
  }
  return { channel: 'legacy', baseContext: rawContext };
}

export function normalizeClickEventContext(
  event: ProductClickEventName,
  rawContext: string,
): string | null {
  if (typeof rawContext !== 'string' || rawContext.length > 100) return null;
  if (!/^[a-zA-Z0-9_/-]*$/.test(rawContext)) return null;

  const { channel, baseContext } = parseClickEventContext(rawContext);

  if (event === 'feature_open') {
    if (!FEATURE_SLUG_PATTERN.test(baseContext)) return null;
    const normalizedBase = baseContext.toLowerCase();
    if (!FEATURE_OPEN_CONTEXT_ALLOWLIST.has(normalizedBase)) return null;
    const normalized = channel === 'legacy' ? normalizedBase : `${channel}/${normalizedBase}`;
    return normalized.length <= 100 ? normalized : null;
  }

  if (baseContext === '') {
    return channel === 'legacy' ? '' : null;
  }

  if (!SAFE_LEGACY_CONTEXT_PATTERN.test(baseContext) || NUMERIC_PII_PATTERN.test(baseContext)) {
    return null;
  }

  const normalized = channel === 'legacy' ? baseContext : `${channel}/${baseContext}`;
  return normalized.length <= 100 ? normalized : null;
}

const eventSchema = z
  .object({
    id: z.uuid(),
    event: z.enum(PRODUCT_CLICK_EVENTS),
    context: z.string().max(100),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (normalizeClickEventContext(value.event, value.context) === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['context'],
        message: 'invalid_click_context',
      });
    }
  })
  .transform((value) => ({
    ...value,
    context: normalizeClickEventContext(value.event, value.context)!,
  }));

const category = (event: ProductClickEventName) =>
  event === 'bank_open'
    ? '题库入口'
    : event === 'feature_open'
      ? '附加功能'
      : ['transcription', 'analysis'].includes(event)
        ? 'AI功能'
        : ['membership_open', 'purchase'].includes(event)
          ? '会员'
          : '学习工具';

@Controller('v1/product-clicks')
@UseGuards(RequireAuthGuard)
export class ProductClicksController {
  constructor(private readonly database: DatabaseService) {}

  @Post()
  async capture(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    const parsed = z.array(eventSchema).min(1).max(30).safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_click_events');
    await this.database.db
      .insert(productClickEvents)
      .values(
        parsed.data.map((event) => ({
          ...event,
          accountId: request.user!.id,
          category: category(event.event),
        })),
      )
      .onConflictDoNothing();
    return { requestId: request.id, data: { received: parsed.data.length } };
  }
}
