/** Version 2 is opt-in; clients without this capability retain the v1 review. */
export type LearningReviewSource = {
  bankId: 'sentences900' | 'radiotelephony' | 'storytelling' | 'opi';
  categoryId: string;
  topicId: string;
  version: number;
  checksum: string;
};

/** Existing wallet keys remain stable for historical prices and operation recovery. */
export const recordingReviewCosts = {
  sentences900: 'transcription', radiotelephony: 'transcription_grammar',
  storytelling: 'transcription_grammar', opi: 'transcription_opi',
} as const;

export function billableReview(bank: LearningReviewSource['bankId'], audio: boolean) {
  if (audio || bank === 'sentences900') return recordingReviewCosts[bank];
  return bank === 'opi' ? 'opi_refinement' : 'grammar_correction';
}

export type LearningReviewMaterials = {
  questionText: string;
  contextText: string;
  referenceText: string;
  /** Text-only review cannot verify an unseen picture. */
  hasUnseenImage: boolean;
};

type GrammarError = { before: string; after: string; reasonZh: string };
export type LearningAnalysis =
  | { module: 'atc' | 'story'; grammarErrors: GrammarError[];
      missingInformation: { sourceQuote: string; reasonZh: string }[];
      incorrectInformation: { sourceQuote: string; answerQuote: string; reasonZh: string }[];
      extraInformation: { answerQuote: string; reasonZh: string }[] }
  | { module: 'opi'; offTopic: null | { questionQuote: string; answerQuote: string; reasonZh: string };
      grammarErrors: GrammarError[]; polishedText: string };

/** Ordered, plain-text only. The fallback keeps unfamiliar block types readable. */
export type LearningReviewBlock = {
  kind: 'text' | 'quote' | 'correction' | 'list' | 'note';
  title?: string;
  text?: string;
  before?: string;
  after?: string;
  items?: string[];
  fallback: string;
};

export type LearningReview = {
  version: 1;
  basis: 'audio' | 'text';
  status: 'completed' | 'unclear';
  answerText: string;
  blocks: LearningReviewBlock[];
};
