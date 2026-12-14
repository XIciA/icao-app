import type { AiReviewRequest, AiReviewResult, GrammarReviewResult, PolishResult, TranscribeResult } from './index';

/** Public allowance display, and the separate administrator-only rule contract. */
export type AiAllowanceMode = 'weekly' | 'trial' | 'expired' | 'unavailable';

export type AiAllowanceSummary = {
  bonus?: { available: number; expiresAt: string | null };
  mode: AiAllowanceMode;
  /** Present only when persisted eligibility evidence explains an unavailable trial. */
  reason?: 'trial_already_claimed';
  remainingPercent: number;
  resetAt: string | null;
  membershipExpiresAt: string | null;
  ruleVersion: string;
};

export type AiRuleCosts = {
  /** Points per connected minute; legacy rule rows default to 20. */
  voice_realtime?: number;
  transcription: number;
  grammar_correction: number;
  opi_refinement: number;
  transcription_grammar: number;
  transcription_opi: number;
};

export type AiUsageRuleValues = {
  weeklyAllowance: number;
  trialAllowance: number;
  costs: AiRuleCosts;
};

export type AiUsageRuleVersion = AiUsageRuleValues & {
  id: string;
  effectiveAt: string;
  createdAt: string;
  actorId: string | null;
  previousVersionId: string | null;
};

export type AiRuleChangeImpact = {
  field: string;
  before: number;
  after: number;
  audience: 'eligible_new_accounts' | 'new_purchases' | 'all_members' | 'all_users';
};

export type AiRulePublishRequest = AiUsageRuleValues & {
  expectedVersionId: string;
  effectiveAt: string;
  idempotencyKey: string;
};

export type AiRulePreview = {
  current: AiUsageRuleVersion;
  proposed: AiUsageRuleValues;
  effectiveAt: string;
  changes: AiRuleChangeImpact[];
};

export type AiRuleCatalog = {
  current: AiUsageRuleVersion;
  latestVersionId: string;
  versions: AiUsageRuleVersion[];
};

export type AiAllowanceResponse = {
  environment: 'production' | 'sandbox';
  serverTime: string;
  allowance: AiAllowanceSummary;
};

export type AiUsageOperationSummary = {
  operationId: string;
  ruleVersion: string;
  estimated: number;
  charged: number;
  remaining: number;
};
type WithUsage<T> = Omit<T, 'aiPoints'> & { aiPoints?: AiUsageOperationSummary };
export type MeteredAiReviewResult = WithUsage<AiReviewResult>;
export type MeteredTranscribeResult = WithUsage<TranscribeResult>;
export type MeteredGrammarReviewResult = WithUsage<GrammarReviewResult>;
export type MeteredPolishResult = WithUsage<PolishResult>;

export type TranscribeReviewRequest = Omit<AiReviewRequest, 'transcript'>;
export type TranscribeReviewResult = {
  transcript: string;
  rawTranscript?: string;
  review: Omit<AiReviewResult, 'aiPoints'>;
  aiPoints?: AiUsageOperationSummary;
};

export type PartialAiTranscription = {
  transcript: string;
  rawTranscript: string;
  input: TranscribeReviewRequest;
};

/** Recovery reads an existing operation and never starts new provider work. */
export type AiOperationLookup =
  | { state: 'missing' | 'pending' | 'released'; partialTranscription?: PartialAiTranscription }
  | { state: 'completed'; capability: keyof AiRuleCosts;
      result: MeteredTranscribeResult | MeteredAiReviewResult | TranscribeReviewResult };

/** Local admin extends the existing audited grant contract without changing the Web contract entry. */
export type LocalOpsGrantRequest = import('./index').OpsEntitlementGrantRequest & { aiMode?: 'gift' | 'refill' };
export type LocalOpsGrantPreview = { frozenMsAfter?: number } & Omit<import('./index').OpsEntitlementGrantPreview, 'change'> & { change: Omit<LocalOpsGrantRequest, 'reason'> };

/** Admin only. Existing clients continue to read projected access windows. */
export type OpsMembershipStatus = {
  sources: string[];
  revision: string;
  serverTime: string;
  active: boolean;
  expiresAt: string | null;
  pausedAt: string | null;
  remainingMs: number;
  reason: string | null;
};
export type OpsMembershipChange = {
  action: 'pause' | 'resume';
  environment: 'production' | 'sandbox';
  revision: string;
  reason: string;
  confirmation: '确认暂停' | '确认恢复';
};
