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
  const system = module === 'sentences900' && !input.transcript ? [comparisonPrompt(false,true),...balancedRules].join('\n')
    : [...rules.common, ...rules.modules[module],
      '只返回一个 JSON 对象，必须有 status、answer、issues 三个字段。status=complete，听不清关键录音时 status=unclear、issues=[]。answer 为实际回答。已给文字时逐字复制，切勿修饰。',
      'issues 为数组，无问题返回空数组。每个问题包含 kind 和 reasonZh（一句简短中文改法）。kind 限 ' + banks[bank].kinds.join(','),
      '缺失、替换、语序、信息错误、偏题须从 question 中逐字引用 sourceQuote。除缺失外，均从 answer 中逐字引用 answerQuote。语法错误另给 correction 最小修改。',
      ...(module === 'atc' || module === 'story' ? [
        '每个独立漏项分别给一条，必须按 {"kind":"missingInformation","sourceQuote":"题目中遗漏的英文原文","reasonZh":"具体遗漏内容"} 填写。禁止只返回中文理由。信息错误还要给 answerQuote。',
      ] : []),
      module === 'opi' ? '必须另给 polishedText。润色不得替换用户的事实，即使与画面不符。无改进时保留原文。'
        : module === 'atc' ? '材料 reference 仅供辅助。仅在本轮应答需要前文的呼号等信息时，允许 sourceQuote 从 context 逐字引用该信息。仅当有效答复之外另有多报内容时才用 extraInformation。如果整句只是与任务无关的短答，只报 missingInformation，禁止再标为 extraInformation 或 incorrectInformation。' : '',
    ].join('\n');
  return { question, original: card.audioText, context, prompt, system, images };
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
    const {kind, sourceQuote, answerQuote, correction, reasonZh} = issue;
    if (!kinds.includes(kind) || (kind === 'imageMismatch' && !materials.images.length)
      || (['missing','replace','order','missingInformation','incorrectInformation','offTopic'].includes(kind) && !sourceQuote)
      || (!['missing','missingInformation'].includes(kind) && !answerQuote)
      || (kind === 'grammarErrors' && !correction)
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
