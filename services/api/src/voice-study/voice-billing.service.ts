import { ForbiddenException, HttpException, Injectable } from '@nestjs/common';
import { VOICE_BILLING_POLICY } from '@icao/contracts/voice-practice';
import { DatabaseService } from '../database/database.service';
import { AiAllowanceService } from '../commerce/ai-allowance.service';
import { PersistentCommerceBenefitsService } from '../commerce/persistent-commerce-benefits.service';
import type { CommerceEnvironment } from '../commerce/product-catalog';
import { sql } from 'drizzle-orm';
import { aiUsageLogs } from '../database/schema';

@Injectable()
export class VoiceBillingService {
  constructor(private readonly database: DatabaseService, private readonly allowance: AiAllowanceService,
    private readonly benefits: PersistentCommerceBenefitsService) {}

  async quote(accountId: string, environment: CommerceEnvironment) {
    if (process.env.ICAO_DATA_ENVIRONMENT === 'testing') return { metered: false, pointsPerMinute: 0, version: VOICE_BILLING_POLICY.version, ruleVersion: 'testing' };
    const context = await this.database.db.transaction(tx => this.allowance.summary(tx, accountId, environment));
    return { metered: true, pointsPerMinute: context.rule.costs.voice_realtime ?? VOICE_BILLING_POLICY.pointsPerMinute, version: VOICE_BILLING_POLICY.version, ruleVersion: context.ruleVersion };
  }

  async authorize(accountId: string, environment: CommerceEnvironment, consent?: string, agreedRate?: number) {
    const quote = await this.quote(accountId, environment);
    if (!quote.metered) return quote;
    if (consent !== VOICE_BILLING_POLICY.version || agreedRate !== quote.pointsPerMinute) throw new HttpException('voice_billing_consent_required', 428);
    const context = await this.database.db.transaction(tx => this.allowance.summary(tx, accountId, environment));
    if (context.summary.mode !== 'weekly') throw new ForbiddenException('voice_membership_required');
    if (Math.max(context.available + context.bonusAvailable, context.legacyAvailable) < VOICE_BILLING_POLICY.pointsPerInterval) {
      throw new HttpException('insufficient_ai_points', 402);
    }
    return quote;
  }

  async recordSession(accountId: string, requestId: string, usage: VoiceSessionUsage) {
    await this.database.db.insert(aiUsageLogs).values({ userId: accountId, requestId,
      capability: 'voice_realtime', status: usage.failed ? 'failed' : 'success',
      model: 'doubao-realtime-1.2.6.1', promptVersion: VOICE_BILLING_POLICY.version,
      latencyMs: Math.round(usage.connectMs), quotaUnits: usage.points,
      audioDurationSeconds: Math.floor(usage.durationMs / 1000),
    }).onConflictDoNothing();
  }

  /** One idempotent debit per server-clock interval; no separate wallet or client-supplied duration. */
  async charge(accountId: string, environment: CommerceEnvironment, operationId: string, stillOpen: () => boolean, pointsPerMinute: number, ruleVersion: string) {
    return this.database.db.transaction(async tx => {
      await tx.execute(sql`set local statement_timeout = '4s'`);
      await tx.execute(sql`set local lock_timeout = '3s'`);
      if (!stillOpen()) throw new Error('voice_session_closed');
      const reservation = await this.benefits.reserveAiPoints(tx, {
        accountId, environment, operationId, capability: 'voice_realtime',
        requestDigest: `${VOICE_BILLING_POLICY.version}:${ruleVersion}:${pointsPerMinute}`, reservedAt: new Date(),
      });
      if (reservation.state === 'wait') throw new Error('ai_operation_in_progress');
      if (reservation.state === 'replay') return;
      if (!stillOpen()) throw new Error('voice_session_closed');
      await this.benefits.settleAiPoints(tx, { accountId, environment, operationId,
        result: { durationMs: 60000 / pointsPerMinute, pointsPerMinute, pricingRuleVersion: ruleVersion, billingVersion: VOICE_BILLING_POLICY.version }, settledAt: new Date() });
      if (!stillOpen()) throw new Error('voice_session_closed');
    });
  }
}

export type VoiceSessionUsage = { failed: boolean; connectMs: number; durationMs: number; points: number };
