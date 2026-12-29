import { UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import type { TranscribeReviewResult } from '@icao/contracts/commerce-rules';
import { ObservedAiInputException } from './ai-error-observability';
import { buildLearningDisplay } from './learning-review-display';
import { rules, comparisonPrompt, balancedRules, spokenSentence } from './turbo-rules';

const id = z.string().trim().min(1).max(320);
const source = z.object({
  bankId: z.enum(['sentences900','radiotelephony','storytelling','opi']),
  categoryId: id, topicId: id, version: z.number().int().positive(), checksum: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const frozen = z.object({ sessionId: id, itemId: id, recordingId: id }).strict();
export const learningRequest = z.object({
  source, questionId: id, transcript: z.string().max(12000).refine(value => !!value.trim()).optional(), mock: frozen.optional(),
}).strict().refine(value => !value.mock || value.transcript === undefined);
export const freezeRequest = z.object({
  sessionId: id, ruleVersion: id, points: z.number().int().positive().max(2147483647),
  ready: z.array(z.object({ source, questionId: id, itemId: id, recordingId: id, unitPoints: z.number().int().positive() }).strict()).min(1).max(180),
}).strict();
export type LearningRequest = z.infer<typeof learningRequest>;
export type FreezeRequest = z.infer<typeof freezeRequest>;
export type MockIdentity = z.infer<typeof frozen> & Pick<LearningRequest,'source'|'questionId'>;

export { billableReview } from '@icao/contracts/learning-ai';

const infoKinds = ['grammarErrors','missingInformation','incorrectInformation','extraInformation'] as const;
const banks = {
  sentences900: { module:'sentences900', kinds:['missing','extra','replace','order'] },
  radiotelephony: { module:'atc', kinds:infoKinds },
  storytelling: { module:'story', kinds:infoKinds },
  opi: { module:'opi', kinds:['grammarErrors','offTopic','imageMismatch'] },
} as const;
// Keep model examples and the required evidence for each issue in sync.
const evidence = {
  missing: ['sourceQuote'], extra: ['answerQuote'], replace: ['sourceQuote','answerQuote'], order: ['sourceQuote','answerQuote'],
  missingInformation: ['sourceQuote'], incorrectInformation: ['sourceQuote','answerQuote'], extraInformation: ['answerQuote'],
  grammarErrors: ['answerQuote','correction'], offTopic: ['sourceQuote','answerQuote'], imageMismatch: ['answerQuote'],
} as const;
type IssueKind = keyof typeof evidence;

function strictObject<T extends Record<string, unknown>>(properties: T) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

// Constrain generation itself. Local validation still verifies every quotation
// against the actual question, prior ATC turns and learner answer.
function reviewSchema(kinds: readonly IssueKind[], polish: boolean) {
  const text = { type: 'string' };
  const anyOf = kinds.map(kind => strictObject({
    kind: { type: 'string', enum: [kind] },
    ...Object.fromEntries(evidence[kind].map(field => [field, text])),
    reasonZh: text,
  }));
  return strictObject({
    status: { type: 'string', enum: ['complete','unclear'] }, answer: text,
    issues: { type: 'array', items: { anyOf } },
    ...(polish ? { polishedText: text } : {}),
  });
}

const fieldExamples = {
  sourceQuote: '从question连续逐字摘录的英文原文',
  answerQuote: '从answer连续逐字摘录的英文原文',
  correction: '对answerQuote的最小语法修改',
};

function issueInstructions(kinds: readonly IssueKind[]) {
  return [
    'issues 是数组。无问题用 []。以下是允许的每类问题的完整格式，仅输出实际存在的问题。每行所列字段全部必填，不能只给理由或把引文放进理由里。',
    ...kinds.map(kind => JSON.stringify({kind,
      ...Object.fromEntries(evidence[kind].map(field => [field,fieldExamples[field]])), reasonZh:'一句具体中文说明'})),
    '先写 answer 再写 issues。逐项核对引文是对应原文中连续的一段，保留原文的数字、大小写和标点，不要把分散的原文拼接起来。相同问题只写一次。',
  ].join('\n');
}

type Topic = { cards: (Record<string, unknown> & { id: string })[]; practiceKind?: unknown };

export function turboMaterials(input: LearningRequest, topic: Topic) {
  const bank = input.source.bankId;
  const module = banks[bank].module;
  const index = topic.cards.findIndex(card => card.id === input.questionId);
  const card = topic.cards[index];
  if (!card || card.kind === 'image' || typeof card.audioText !== 'string' || !card.audioText.trim())
    throw new UnprocessableEntityException('ai_insufficient_material');
  const question = bank === 'sentences900' ? spokenSentence(card.audioText) : card.audioText;
  const images = bank === 'opi' ? topic.cards.filter(c => c.kind === 'image').map(c => {
    if (typeof c.image !== 'string' || !c.image.startsWith('/question-bank-assets/')) throw new UnprocessableEntityException('ai_insufficient_material');
    return c.image;
  }) : [];
  if (images.length > 8) throw new UnprocessableEntityException('ai_material_too_long');
  const context = module === 'atc' && topic.practiceKind !== 'scoring-points'
    ? topic.cards.slice(0,index).map(c => typeof c.audioText === 'string' ? c.audioText : '').filter(Boolean).join('\n') : '';
  const reference = module === 'atc' && typeof card.referenceText === 'string' ? card.referenceText : '';
  const prompt = JSON.stringify({question, ...(context && {context}), ...(reference && {reference}),
    ...(input.transcript !== undefined && { answer: input.transcript })});
  if (prompt.length > 60000) throw new UnprocessableEntityException('ai_material_too_long');
  const kinds = banks[bank].kinds.filter(kind => kind !== 'imageMismatch' || images.length > 0);
  // The dedicated 900 readback prompt also produces ordered heard/target lists.
  const readback = module === 'sentences900' && !input.transcript;
  const schema = readback ? undefined : reviewSchema(kinds, module === 'opi');
  const system = readback ? [comparisonPrompt(false,true),...balancedRules].join('\n')
    : [...rules.common, ...rules.modules[module],
      '只返回一个 JSON 对象，必须有 status、answer、issues 三个字段。status=complete，听不清关键录音时 status=unclear、issues=[]。answer 为实际回答。已给文字时逐字复制，切勿修饰。',
      issueInstructions(kinds),
      ...(module === 'atc' || module === 'story' ? [
        '每个独立漏项分别给一条 missingInformation。只有原文事实被换成另一事实才用 incorrectInformation，同时给出原事实和回答的对应引文。若原文没有相应事实，不能编造 sourceQuote，确属新增情节时用 extraInformation。',
      ] : []),
      module === 'opi' ? 'offTopic 必须同时给 sourceQuote（本题实际提问）和 answerQuote（实际偏题的回答片段）。顶层必须另给 polishedText。润色不得替换用户的事实，即使与画面不符。无改进时保留原文。'
        : module === 'atc' ? '材料 reference 仅供辅助。仅在本轮应答需要前文的呼号等信息时，允许 sourceQuote 从 context 逐字引用该信息。仅当有效答复之外另有多报内容时才用 extraInformation。如果整句只是与任务无关的短答，只报 missingInformation，禁止再标为 extraInformation 或 incorrectInformation。' : '',
    ].join('\n');
  return { question, original: card.audioText, context, prompt, system, images, schema };
}

// Some responses explicitly leave inapplicable quotes empty. Required quotes
// are still checked by issue type and must come from the original material.
const fragment = z.string().trim().max(2000).nullish().transform(value => value || undefined);
const resultSchema = z.object({
  status: z.enum(['complete','unclear']), answer: z.string().max(12000),
  polishedText: z.string().max(16000).optional(),
  issues: z.array(z.object({
    kind: z.enum([...banks.sentences900.kinds,...infoKinds,'offTopic','imageMismatch']),
    sourceQuote: fragment, answerQuote: fragment, correction: fragment,
    reasonZh: z.string().trim().min(1).max(500).regex(/\p{Script=Han}/u),
  })).max(60),
});
export function parseTurboReview(data: unknown, input: LearningRequest, materials: ReturnType<typeof turboMaterials>): TranscribeReviewResult {
  const value = resultSchema.parse(data);
  if (value.status === 'unclear' || !value.answer.trim() || /\[unclear\]/i.test(value.answer)) {
    throw new ObservedAiInputException('no_speech_detected', 1, {});
  }
  if (input.transcript !== undefined && input.transcript !== value.answer) throw new Error('answer_changed');
  const bank = input.source.bankId;
  const kinds: readonly string[] = banks[bank].kinds;
  const seen = new Set<string>();
  for (const issue of value.issues) {
    const {kind, sourceQuote, answerQuote, reasonZh} = issue;
    if (!kinds.includes(kind) || (kind === 'imageMismatch' && !materials.images.length)
      || evidence[kind].some(field => !issue[field])
      || (sourceQuote && !materials.question.includes(sourceQuote) &&
        !(bank === 'radiotelephony' && ['missingInformation','incorrectInformation'].includes(kind) &&
          materials.context.split('\n').some(line => line.includes(sourceQuote))))
      || (answerQuote && !value.answer.includes(answerQuote))
      || /仅供参考|不代表官方|证据不足|模型版本|DeepSeek|Turbo|腾讯|豆包/i.test(reasonZh)) throw new Error('invalid_issue');
    const key = JSON.stringify([kind,sourceQuote,answerQuote]);
    if (seen.has(key)) throw new Error('duplicate_issue');
    seen.add(key);
    if (bank === 'sentences900' && ['replace','order'].includes(kind)) {
      issue.reasonZh = kind === 'order' ? '语序不同' : '读法与题目不符';
    }
  }
  const polishedText = bank === 'opi' ? value.polishedText?.trim() : undefined;
  if (bank === 'opi' && !polishedText) throw new Error('missing_polish');
  const display = buildLearningDisplay(value.answer, input.transcript === undefined ? 'audio' : 'text',
    { status:'complete', issues: value.issues, polishedText });
  if (bank === 'sentences900' && value.issues.length) {
    const names = { missing:'缺失', extra:'多余', replace:'错词', order:'语序' };
    const text = Object.entries(names).map(([kind, label]) =>
      label + ' ' + value.issues.filter(item => item.kind === kind).length).join(' · ');
    display.blocks.unshift({kind:'quote', title:'原句', text:materials.original, fallback:materials.original},
      {kind:'note', text, fallback:text});
  }
  return { transcript: value.answer, review: {
    promptVersion: 'learning-review:v3', display, ...(polishedText && { polishedText }),
    grammar: { correctedText: value.answer, issues: value.issues.filter(i => i.kind === 'grammarErrors')
      .map(i => ({before:i.answerQuote!,after:i.correction!,reasonZh:i.reasonZh})) },
  } };
}
