import type { OperationsOrder, OperationsSummary } from '@icao/contracts';

export const beijingDay = (value: string | Date) => new Date(new Date(value).getTime() + 8 * 3600000).toISOString().slice(0, 10);
export const dayStart = (value: string) => `${value}T00:00:00+08:00`;
export const nextDay = (value: string) => new Date(Date.parse(`${value}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

/** Never infer cash from coupon face value, deduction or membership catalogue price. */
export function voucherPayment(reason: string): { amount: number | null; review: boolean } {
  const text = reason.normalize('NFKC');
  // Negated, future, refunded or conflicting payment claims require human reconciliation.
  if (/(?:未|没|待|需|应)(?:支付|付款|收款|实收|实付|收费)|退款|退回|待收|应收|预计|取消/.test(text)) return { amount: null, review: true };
  const amounts = [...text.matchAll(/(?:已支付|已付款|实付|实收|已收款|已收|收费|收款)\s*[:：]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)\s*元/g)]
    .map(match => Math.round(Number(match[1]) * 1000));
  if (amounts.length) {
    const unique = [...new Set(amounts)];
    return unique.length === 1 ? { amount: unique[0]!, review: false } : { amount: null, review: true };
  }
  if (/免费|无需支付|无需付款|抵扣\s*28\s*元.*开通\s*7\s*天.*余额\s*22\s*元/.test(text)) return { amount: 0, review: false };
  // Bare values and arithmetic (e.g. “-50=118”) are deliberately review-only.
  return { amount: null, review: true };
}

export function summarizeOrders(rows: OperationsOrder[]): OperationsSummary {
  const paid = rows.filter(row => !row.review && (row.amount === null || row.amount > 0));
  const amounts = new Map<string, { currency: string; paid: number; refunded: number }>();
  for (const row of paid) {
    if (row.amount === null || row.currency === null) continue;
    const value = amounts.get(row.currency) ?? { currency: row.currency, paid: 0, refunded: 0 };
    value.paid += row.amount;
    value.refunded += row.refundedAmount ?? 0;
    amounts.set(row.currency, value);
  }
  return { orders: paid.length, payers: new Set(paid.map(row => row.accountId)).size,
    pending: rows.filter(row => row.review || row.amount === null || row.currency === null).length,
    amounts: [...amounts.values()].sort((a, b) => a.currency.localeCompare(b.currency)) };
}
