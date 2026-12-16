import type { LearningAnalysis, LearningReview, LearningReviewBlock } from '@icao/contracts/learning-ai';

type Issue = {
  kind: 'missing' | 'extra' | 'replace' | 'order' | 'grammarErrors' | 'missingInformation'
    | 'incorrectInformation' | 'extraInformation' | 'offTopic' | 'imageMismatch';
  reasonZh: string;
  answerQuote?: string;
  sourceQuote?: string;
  correction?: string;
};

const labels: Record<Issue['kind'], string> = {
  missing: '缺失', extra: '多余', replace: '错词', order: '语序', grammarErrors: '语法错误',
  missingInformation: '信息缺失', incorrectInformation: '信息错误', extraInformation: '信息多余',
  offTopic: '偏离题目要求', imageMismatch: '与画面不符',
};

type Feedback = { status: 'complete'; issues: Issue[]; polishedText?: string } | { status: 'unclear' };

/** Presentation only. Input must be a validated result for this answer. */
export function buildLearningDisplay(answerText: string, basis: LearningReview['basis'], result: Feedback): LearningReview {
  if (result.status === 'unclear') {
    const text = '这次没听清，请重新录音。';
    return { version: 1, basis, answerText, status: 'unclear', blocks: [{ kind: 'note', text, fallback: text }] };
  }
  const blocks: LearningReviewBlock[] = [];
  const groups = new Map<Issue['kind'], Issue[]>();
  for (const issue of result.issues) {
    const group = groups.get(issue.kind) ?? [];
    group.push(issue);
    groups.set(issue.kind, group);
  }
  for (const [kind, group] of groups) {
    const title = labels[kind] + (group.length > 1 ? ' ' + group.length + ' 处' : '');
    for (const [i, issue] of group.entries()) {
      const heading = i ? {} : { title };
      const text = issue.reasonZh.trim();
      const before = issue.answerQuote?.trim();
      const after = kind === 'grammarErrors' ? issue.correction?.trim()
        : kind === 'replace' || kind === 'order' || kind === 'incorrectInformation' ? issue.sourceQuote?.trim() : undefined;
      if (before && after && before !== after && answerText.includes(before)) {
        blocks.push({ ...heading, kind: 'correction', before, after, text, fallback: [before + ' → ' + after, text].join('\n') });
      } else {
        const quote = kind === 'missing' || kind === 'missingInformation' ? issue.sourceQuote
          : kind === 'extra' || kind === 'extraInformation' ? before : undefined;
        const body = (quote && !text.includes(quote) ? quote + '\n' + text : text).trim()
          || after || before || issue.sourceQuote?.trim() || title;
        blocks.push({ ...heading, kind: 'text', text: body, fallback: body });
      }
    }
  }
  const polished = result.polishedText?.trim();
  if (polished && polished !== answerText.trim()) {
    blocks.push({ kind: 'quote', title: '表达润色', text: polished, fallback: polished });
  }
  if (!blocks.length) {
    const text = '本次未发现明显问题。';
    blocks.push({ kind: 'text', text, fallback: text });
  }
  return { version: 1, basis, status: 'completed', answerText, blocks };
}

/** Existing V2 results evaluated text, including the audio-to-text combination. */
export function displayFromAnalysis(answer: string, analysis: LearningAnalysis): LearningReview {
  const issues: Issue[] = [];
  if (analysis.module === 'opi') {
    if (analysis.offTopic) issues.push({ ...analysis.offTopic, kind: 'offTopic' });
  } else {
    for (const kind of ['missingInformation', 'incorrectInformation', 'extraInformation'] as const) {
      for (const issue of analysis[kind]) issues.push({ ...issue, kind });
    }
  }
  for (const { before, after, reasonZh } of analysis.grammarErrors) {
    issues.push({ kind: 'grammarErrors', answerQuote: before, correction: after, reasonZh });
  }
  return buildLearningDisplay(answer, 'text', { status: 'complete', issues,
    polishedText: analysis.module === 'opi' ? analysis.polishedText : undefined });
}
