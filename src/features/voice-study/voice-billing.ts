import { useCallback, useEffect, useState } from 'react';
import { COMMERCE_ENVIRONMENT_HEADER } from '@icao/contracts';
import { VOICE_BILLING_POLICY } from '@icao/contracts/voice-practice';
import { DATA_ENVIRONMENT } from '@/config/data-environment';
import { apiRequest } from '@/platform/api-client';
import { classifyRequestError } from '@/platform/request-error';
import { getNativeCommerceEnvironmentState } from '@/features/native-commercial-testflight/commerce-environment.native';

export type VoiceBillingQuote = { metered: boolean; pointsPerMinute: number; version: string; ruleVersion: string };
const testingQuote: VoiceBillingQuote = { metered: false, pointsPerMinute: 0, version: VOICE_BILLING_POLICY.version, ruleVersion: 'testing' };

export function useVoiceBillingQuote(visible: boolean) {
  const [quote, setQuote] = useState<VoiceBillingQuote | undefined>(DATA_ENVIRONMENT === 'testing' ? testingQuote : undefined);
  const [error, setError] = useState('');
  const [errorCause, setErrorCause] = useState<unknown>(undefined);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setAttempt((current) => current + 1);
  }, []);
  useEffect(() => {
    if (!visible || DATA_ENVIRONMENT === 'testing') return;
    let active = true;
    setQuote(undefined); setError(''); setErrorCause(undefined);
    const owner = getNativeCommerceEnvironmentState();
    if (owner.status !== 'active') {
      const authError = Object.assign(new Error('unauthorized'), { status: 401, code: 'unauthorized' });
      setError('请先登录后再开启对练。');
      setErrorCause(authError);
      return;
    }
    void apiRequest<VoiceBillingQuote>('/v1/voice-study/policy', { headers: { [COMMERCE_ENVIRONMENT_HEADER]: owner.environment } }).then(value => {
      if (!active) return;
      if (value.version !== VOICE_BILLING_POLICY.version || !value.metered || !Number.isInteger(value.pointsPerMinute) || value.pointsPerMinute < 1 || value.pointsPerMinute > 120) throw new Error('invalid_quote');
      setQuote(value);
      setErrorCause(undefined);
    }).catch((err: unknown) => {
      if (!active) return;
      setErrorCause(err);
      const { category } = classifyRequestError(err);
      switch (category) {
        case 'auth-expired':
          setError('登录状态已失效，请重新登录后再开启对练。');
          break;
        case 'membership-required':
          setError('实时对练仅限有效会员，请先开通或续费会员。');
          break;
        case 'permission-denied':
          setError('当前账号暂无法开启实时对练。');
          break;
        case 'rate-limited':
          setError('请求过于频繁，请稍后重试。');
          break;
        case 'service':
          setError('对练服务暂时繁忙，请稍后重试。');
          break;
        case 'network':
          setError('网络异常，暂时无法读取对练费率，请检查网络后重试。');
          break;
        default:
          setError('暂时无法读取对练费率，请关闭后重试。');
          break;
      }
    });
    return () => { active = false; };
  }, [visible, attempt]);
  const message = error || (!quote ? '正在读取对练费率…' : !quote.metered ? '测试环境的实时对练暂不扣点；转写和点评按原规则计算。' :
    `会员专享。实时对练 ${quote.pointsPerMinute} 点／分钟，每 ${(60 / quote.pointsPerMinute).toFixed(2)} 秒计 1 点，不足一段按一段计。连接成功后开始计时，静音仍计时，结束即停止；连接失败不扣点。转写和点评另按原规则计算。`);
  return { quote, message, ready: Boolean(quote), errorCause, retry };
}
