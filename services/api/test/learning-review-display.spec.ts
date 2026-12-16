import { describe, expect, it } from 'vitest';
import { buildLearningDisplay, displayFromAnalysis } from '../src/ai/learning-review-display';

describe('learning feedback blocks', () => {
  it('keeps heard numbers separate from the reference and never labels unclear audio clean', () => {
    const review = buildLearningDisplay('China Southern 5151.', 'audio', {status: 'complete',
      issues: [{kind: 'replace', sourceQuote: '5131', answerQuote: '5151', reasonZh: '第三位应读三。'}]});
    expect(review).toMatchObject({answerText: 'China Southern 5151.', basis: 'audio', status: 'completed',
      blocks: [{kind: 'correction', before: '5151', after: '5131', fallback: '5151 → 5131\n第三位应读三。'}]});
    expect(buildLearningDisplay('', 'audio', {status: 'unclear'})).toMatchObject({status: 'unclear',
      blocks: [{kind: 'note', text: expect.stringContaining('重新录音')}]});
  });

  it('summarizes a missing item, avoids repeating answers or claims about the model', () => {
    const review = displayFromAnalysis('FL310.', { module: 'atc', grammarErrors: [], incorrectInformation: [],
      missingInformation: [{sourceQuote: 'minimum fuel', reasonZh: '漏报最低燃油。'}], extraInformation: [] });
    expect(review.basis).toBe('text');
    expect(review.blocks[0]).toMatchObject({ title: '信息缺失', text: 'minimum fuel\n漏报最低燃油。' });
    expect(JSON.stringify(review.blocks)).not.toMatch(/FL310|模型|证据|参考|DeepSeek/);
  });

  it('shows a grammar fix once and omits unchanged suggestions', () => {
    const review = displayFromAnalysis('He say.', { module: 'opi', offTopic: null,
      grammarErrors: [{ before: 'say', after: 'says', reasonZh: '注意主谓一致。' }], polishedText: 'He say.' });
    expect(review.blocks).toHaveLength(1);
    expect(review.blocks[0]).toMatchObject({ title: '语法错误', before: 'say', after: 'says' });
    const clean = buildLearningDisplay('OK', 'text', { status: 'complete', issues: [] });
    expect(clean.blocks[0]?.text).toContain('未发现');
  });
});
