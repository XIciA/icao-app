import { useEffect, useState } from 'react';
import {
  acceptAiConsent, getLearningReviewPricing, hasAiConsent,
} from '@/features/ai/ai-client.native';
import { quoteMockReport, selectMockReportModules, type ReportModule, type ReportPricing } from './ai-report';
import { buildMockExamSession } from './build-session.native';
import type { MockExamConfig, MockExamSession } from './types.native';

type Prepared = { scope: string; paper: MockExamSession; pricing: ReportPricing };

export function useReportSetup(config: MockExamConfig) {
  const [selection, setSelection] = useState<ReportModule[]>([]);
  const [prepared, setPrepared] = useState<Prepared>();
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState('');
  const [consent, setConsent] = useState(false);
  const selected = selectMockReportModules(config, selection);
  const allowed = selectMockReportModules(config, true);
  const active = selected.length > 0;
  const scope = JSON.stringify(config);
  useEffect(() => {
    const next = JSON.parse(scope) as MockExamConfig;
    setSelection((previous) => selectMockReportModules(next, previous));
    setPrepared(undefined);
    setError('');
    setConsent(false);
    if (!active) return;
    const controller = new AbortController();
    void Promise.all([buildMockExamSession(next, undefined, controller.signal), getLearningReviewPricing(controller.signal), hasAiConsent()])
      .then(([paper, pricing, accepted]) => {
        if (controller.signal.aborted) return;
        const all = quoteMockReport(paper, selectMockReportModules(next, true), pricing);
        if (all.questions.some((row) => row.release?.bankId !== row.moduleId)) {
          setError('评分需要加载当前版本的题目，请联网重试或关闭报告。');
          return;
        }
        setPrepared({ scope, paper, pricing });
        setConsent(!accepted);
      }).catch(() => {
        if (controller.signal.aborted) return;
        controller.abort();
        setError('暂时无法计算点数，请重试或关闭报告后继续。');
      });
    return () => controller.abort();
  }, [scope, active, retry]);

  function switchReport(on: boolean) { setSelection(on ? allowed : []); }
  function toggle(id: ReportModule) {
    setSelection((previous) => previous.includes(id) ? previous.filter((key) => key !== id) : [...previous, id]);
  }
  async function chooseConsent(accepted: boolean) {
    if (!accepted) { switchReport(false); setConsent(false); return; }
    try { await acceptAiConsent(); }
    catch { setPrepared(undefined); setError('授权未完成，请重试或关闭报告后继续。'); }
    finally { setConsent(false); }
  }
  const ready = active && prepared?.scope === scope ? prepared : undefined;
  const all = ready && quoteMockReport(ready.paper, allowed, ready.pricing);
  const quote = ready && quoteMockReport(ready.paper, selected, ready.pricing);
  return {
    allowed, active, selected, switchReport, toggle, all, quote, paper: ready?.paper, consent, chooseConsent, error,
    blocked: active && (consent || !quote?.affordable || !quote.questions.length),
    retry: () => { setError(''); setPrepared(undefined); setRetry((n) => n + 1); },
  };
}
