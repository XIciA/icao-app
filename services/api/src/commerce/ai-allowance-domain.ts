import { VOICE_BILLING_POLICY } from '@icao/contracts/voice-practice';
import type { AiRuleChangeImpact, AiUsageRuleValues } from '@icao/contracts/commerce-rules';

export const WEEK_MS = 7 * 24 * 60 * 60 * 1_000;
export const INITIAL_AI_RULE_ID = '00000000-0000-4000-8000-000000000500';
export const INITIAL_AI_RULE: AiUsageRuleValues = {
  weeklyAllowance: 500,
  trialAllowance: 100,
  costs: {
    transcription: 5,
    grammar_correction: 3,
    opi_refinement: 5,
    transcription_grammar: 8,
    transcription_opi: 10,
  },
};

export function allowancePeriod(anchor: Date, now: Date) {
  const ordinal = Math.max(0, Math.floor((now.getTime() - anchor.getTime()) / WEEK_MS));
  const startsAt = new Date(anchor.getTime() + ordinal * WEEK_MS);
  return { ordinal, startsAt, endsAt: new Date(startsAt.getTime() + WEEK_MS) };
}

export function ruleChangeImpact(before: AiUsageRuleValues, after: AiUsageRuleValues): AiRuleChangeImpact[] {
  const changes: AiRuleChangeImpact[] = [];
  if (before.weeklyAllowance !== after.weeklyAllowance) changes.push({
    field: 'weeklyAllowance', before: before.weeklyAllowance, after: after.weeklyAllowance,
    audience: 'all_users',
  });
  if (before.trialAllowance !== after.trialAllowance) changes.push({
    field: 'trialAllowance', before: before.trialAllowance, after: after.trialAllowance,
    audience: 'all_users',
  });
  for (const key of new Set([...Object.keys(before.costs), ...Object.keys(after.costs)]) as Set<keyof AiUsageRuleValues['costs']>) {
    const oldCost = before.costs[key] ?? VOICE_BILLING_POLICY.pointsPerMinute;
    const newCost = after.costs[key] ?? VOICE_BILLING_POLICY.pointsPerMinute;
    if (oldCost !== newCost) changes.push({
      field: `costs.${key}`, before: oldCost, after: newCost,
      audience: key === 'voice_realtime' ? 'all_members' : 'all_users',
    });
  }
  return changes;
}

export function remainingPercent(available: number, total: number) {
  return total > 0 ? Math.max(0, Math.min(100, available / total * 100)) : 0;
}
