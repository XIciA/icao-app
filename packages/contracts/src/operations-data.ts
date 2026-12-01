/** Read-only, Beijing-day operations reporting. Amounts use currency milliunits. */
export type OperationsChannel = 'apple' | 'android' | 'wechat_web' | 'voucher' | 'other';
export type OperationsOrder = {
  id: string; accountId: string; displayName: string | null; reference: string;
  channel: OperationsChannel; product: string; paidAt: string; status: string;
  amount: number | null; currency: string | null; refundedAmount: number | null;
  reason: string | null; basis: string; review: boolean;
};
export type OperationsSummary = {
  orders: number; payers: number; pending: number;
  amounts: Array<{ currency: string; paid: number; refunded: number }>;
};
export type OperationsData = {
  updatedAt: string; from: string; to: string;
  users: { total: number; activeAccounts: number; todayNew: number; todayActive: number | null };
  activitySince: string | null;
  today: OperationsSummary;
  summary: OperationsSummary;
  channels: Array<{ channel: OperationsChannel; summary: OperationsSummary }>;
  daily: Array<{ date: string; newUsers: number; activeUsers: number | null; payment: OperationsSummary }>;
  orders: OperationsOrder[];
};
