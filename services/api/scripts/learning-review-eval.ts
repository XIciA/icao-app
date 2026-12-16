/** Synthetic learning cases; never read or export learner recordings/answers. */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AiReviewRequest } from '@icao/contracts';
import type { LearningReviewMaterials } from '@icao/contracts/learning-ai';
import { learningReviewPrompt, validateLearningReview } from '../src/ai/learning-review';
import { cases } from './learning-review-cases.mts';
const directory = resolve(process.cwd(), '../../.generated/learning-review-eval');
mkdirSync(directory, { recursive: true });
const inputs = cases.map((item) => {
  const input: AiReviewRequest = { analysisVersion: 2, mode: item.module === 'opi' ? 'opi' : 'grammar', module: item.module, questionId: item.id, transcript: item.answer };
  const materials: LearningReviewMaterials = { questionText: item.question, referenceText: '', contextText: '', hasUnseenImage: 'hasUnseenImage' in item && item.hasUnseenImage };
  return { id: item.id, input, materials, body: { thinking: { type: 'disabled' }, response_format: { type: 'json_object' }, temperature: 0, max_tokens: 6000, stream: false,
    messages: [{ role: 'system', content: learningReviewPrompt(item.module) }, { role: 'user', content: JSON.stringify({ ...materials, answerText: item.answer }) }] } };
});
if (process.argv.includes('--prepare')) {
  writeFileSync(resolve(directory, 'inputs.json'), JSON.stringify(inputs));
  console.log(JSON.stringify({ cases: inputs.length, output: '.generated/learning-review-eval/inputs.json' }));
} else {
  const outputs = JSON.parse(readFileSync(resolve(directory, 'outputs.json'), 'utf8')) as { id: string; payload?: { choices?: { message?: { content?: string } }[] }; error?: string; elapsedMs: number }[];
  const report = inputs.map(({ id, input, materials }, index) => {
    const output = outputs.find((value) => value.id === id);
    try {
      if (!output?.payload) throw new Error(output?.error ?? 'no_output');
      const result = validateLearningReview(JSON.parse(output.payload.choices![0].message!.content!), input, materials);
      const analysis = result.analysis!; const expected = cases[index];
      const issues = analysis.grammarErrors.length + ('missingInformation' in analysis ? analysis.missingInformation.length + analysis.incorrectInformation.length + analysis.extraInformation.length : Number(Boolean(analysis.offTopic)));
      const passed = (!('clean' in expected) || !expected.clean || issues === 0)
        && (!('required' in expected) || expected.required.every((key) => key in analysis && Array.isArray(analysis[key as keyof typeof analysis]) && (analysis[key as keyof typeof analysis] as unknown[]).length > 0))
        && (!('offTopic' in expected) || analysis.module === 'opi' && Boolean(analysis.offTopic))
        && (!('unchanged' in expected) || analysis.module === 'opi' && analysis.polishedText === expected.answer);
      return { id, passed, elapsedMs: output.elapsedMs, result };
    } catch (error) { return { id, passed: false, elapsedMs: output?.elapsedMs, error: error instanceof Error ? error.message : 'unknown' }; }
  });
  writeFileSync(resolve(directory, 'report.json'), JSON.stringify({ generatedAt: new Date().toISOString(), cases: report }, null, 2));
  console.log(JSON.stringify(report.map(({ result: _result, ...summary }) => summary), null, 2));
  if (report.some((item) => !item.passed)) process.exitCode = 1;
}
