import type { LearningReview, LearningReviewBlock } from '@icao/contracts/learning-ai';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { AiGeneratedContentLabel } from '@/features/ai/AiGeneratedContentLabel';
import { colors, spacing } from '@/theme';
import type { LearningRecord } from '../types';

export type FeedbackReview = Pick<NonNullable<LearningRecord['aiResult']>, 'grammar' | 'polishedText' | 'analysis' | 'display'>;

export function hasReview(result?: FeedbackReview) {
  return Boolean(result?.display || result?.analysis || result?.grammar || result?.polishedText);
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

/** Compatibility for saved reports. Do not re-evaluate or invent new findings. */
function previousBlocks({ analysis, grammar, polishedText }: FeedbackReview, answer: string) {
  const blocks: LearningReviewBlock[] = [];
  let lastTitle = '';
  function add(title: string, body: string, reason?: string) {
    // A historical quote can contain the entire answer already shown above.
    const quote = reason && body.trim() === answer.trim() ? '' : body;
    const content = quote || reason;
    if (!content) return;
    blocks.push({ title: title === lastTitle ? undefined : title, kind: 'quote', text: content, fallback: content });
    if (reason && content !== reason) blocks.push({ kind: 'note', text: reason, fallback: reason });
    lastTitle = title;
  }
  function corrections(errors: NonNullable<FeedbackReview['grammar']>['issues']) {
    for (const issue of errors) {
      if (typeof issue === 'string') add('语法错误', issue);
      else add('语法错误', `${issue.before} → ${issue.after}`, issue.reasonZh);
    }
  }
  if (analysis) {
    if (analysis.module === 'opi' && analysis.offTopic) {
      add('偏离题目要求', analysis.offTopic.answerQuote, analysis.offTopic.reasonZh);
    }
    corrections(analysis.grammarErrors);
    if (analysis.module !== 'opi') {
      for (const issue of analysis.missingInformation) add('信息缺失', issue.sourceQuote, issue.reasonZh);
      for (const issue of analysis.incorrectInformation) add('信息错误', `${issue.answerQuote} → ${issue.sourceQuote}`, issue.reasonZh);
      for (const issue of analysis.extraInformation) add('信息多余', issue.answerQuote, issue.reasonZh);
    }
  } else if (grammar) {
    corrections(grammar.issues);
    if (grammar.correctedText.trim() !== answer.trim()) add('正确句子', grammar.correctedText);
  }
  const polished = analysis?.module === 'opi' ? analysis.polishedText : polishedText;
  if (!blocks.length && (analysis || grammar)) blocks.push({ kind: 'text', text: '未发现明显问题。', fallback: '未发现明显问题。' });
  if (polished && polished.trim() !== answer.trim() && (analysis || polished !== grammar?.correctedText)) add('表达润色', polished);
  return blocks;
}

function blockLines(block: LearningReviewBlock, supported: boolean) {
  const fallback = [text(block.fallback)].filter(Boolean);
  if (!supported) return fallback;
  const body = text(block.text);
  switch (block.kind) {
    case 'correction':
      return text(block.before) && text(block.after)
        ? [`${text(block.before)} → ${text(block.after)}`, body].filter(Boolean) : fallback;
    case 'list': {
      const items = Array.isArray(block.items) ? block.items.map(text).filter(Boolean) : [];
      return items.length ? [...items.map(item => `• ${item}`), body].filter(Boolean) : fallback;
    }
    case 'quote':
    case 'text':
    case 'note':
      return body ? [body] : fallback;
    default:
      return fallback;
  }
}

/** Only render known primitives. Never interpret markup, links, styles or actions from a review. */
export function LearningReviewView({ display }: { display: LearningReview }) {
  const supported = display.version === 1;
  const blocks = Array.isArray(display.blocks) ? display.blocks : [];
  const unclear = display.status === 'unclear';
  const entries = blocks.flatMap(block => {
    if (!block || (unclear && block.kind !== 'note' && block.kind !== 'text')) return [];
    const lines = blockLines(block, supported);
    return lines.length ? [{ title: supported ? text(block.title) : '', lines, kind: block.kind }] : [];
  });
  return <View style={styles.feedback} testID="learning-analysis-result">
    <View style={styles.header}>
      <AiGeneratedContentLabel />
      {display.basis === 'text' ? <AppText variant="caption" color={colors.mutedForeground}>基于文字</AppText> : null}
    </View>
    {entries.map(({ title, lines, kind }, index) => (
      <View key={index} style={styles.block}>
        {title ? <AppText variant="button">{title}</AppText> : null}
        {lines.map((line, i) => kind === 'note' || (kind === 'correction' && i > 0)
          ? <AppText key={i} variant="caption" color={colors.mutedForeground}>{line}</AppText>
          : <AppText key={i} style={styles.body}>{line}</AppText>)}
      </View>
    ))}
    {!entries.length ? <AppText>{unclear ? '没听清这次回答，请重新录音。'
      : supported && display.status === 'completed' && Array.isArray(display.blocks) && !display.blocks.length
        ? '未发现明显问题。' : '暂时无法显示点评。'}</AppText> : null}
  </View>;
}

export function FeedbackReviewContent({ result, answer }: { result: FeedbackReview; answer: string }) {
  const display: LearningReview = result.display ?? {
    version: 1, basis: 'text', status: 'completed', answerText: answer, blocks: previousBlocks(result, answer),
  };
  return <LearningReviewView display={display} />;
}

const styles = StyleSheet.create({
  feedback: { gap: spacing[2] },
  header: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing[2] },
  block: { gap: spacing[1] },
  body: { fontSize: 15, lineHeight: 22 },
});
