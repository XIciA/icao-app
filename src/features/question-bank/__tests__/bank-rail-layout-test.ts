import { bankRailLayout } from '../lib/bank-rail-layout';

it('only removes horizontal scrolling when the entire row fits after zoom or rotation', () => {
  expect(bankRailLayout(587, 587, 4)).toEqual({ cardWidth: 198, fits: false });
  expect(bankRailLayout(1053, 927, 4)).toEqual({ cardWidth: 212, fits: true });
  expect(bankRailLayout(1053, 927, 5).fits).toBe(false);
  expect(bankRailLayout(1024, 901, 4).fits).toBe(false);
  expect(bankRailLayout(587, 587, 2).fits).toBe(true);
});

it('includes both margins and every gap in the fit threshold', () => {
  expect(bankRailLayout(587, 443, 2).fits).toBe(false);
  expect(bankRailLayout(587, 444, 2).fits).toBe(true);
});
