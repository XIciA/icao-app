import { VoiceTurnEnd } from '../voice-turn-end';
it('provider completion prevents duplicate commits, manual submission and the next turn reset independently', () => {
  const end = new VoiceTurnEnd();
  expect(end.commit()).toBe(false);
  end.start(); end.observe(0, 1700); end.complete();
  expect(end.observe(0, 500)).toBe(false);
  end.start(); expect(end.commit()).toBe(true); expect(end.commit()).toBe(false);
  end.start(); expect(end.observe(0.2, 100)).toBe(false); expect(end.observe(0, 1800)).toBe(true);
});
