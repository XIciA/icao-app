export const campaigns = {
  christmas: { open: '2026-12-24T16:44:00+08:00', freeze: '2027-01-01T00:00:00+08:00', days: 10 },
  newyear: { open: '2027-01-01T00:00:00+08:00', freeze: '2027-01-08T00:00:00+08:00', days: 7 },
} as const;
export type Campaign = keyof typeof campaigns;
export const end = Date.parse('2028-01-01T00:00:00+08:00');
export function phaseAt(now: number, campaign: Campaign = 'christmas') {
  const { open, freeze } = campaigns[campaign];
  return now < Date.parse(open)
    ? 'soon'
    : now < Date.parse(freeze)
      ? 'claim'
      : now < end
        ? 'redeem'
        : 'ended';
}
