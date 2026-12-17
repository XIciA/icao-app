import { resolveWordLookupInteraction, showsWordLookupModeToggle } from '../lib/word-lookup-interaction';

describe('word lookup interaction mode', () => {
  it('retains default long press and allows switching to explicit tap lookup on native', () => {
    expect(resolveWordLookupInteraction('ios')).toBe('long-press');
    expect(resolveWordLookupInteraction('android')).toBe('long-press');
    expect(resolveWordLookupInteraction('ios', 'dictionary')).toBe('tap');
    expect(resolveWordLookupInteraction('android', 'dictionary')).toBe('tap');
    expect(showsWordLookupModeToggle('ios')).toBe(true);
  });

  it('requires the explicit web dictionary mode before a tap can look up a word', () => {
    expect(resolveWordLookupInteraction('web')).toBe('long-press');
    expect(resolveWordLookupInteraction('web', 'highlight')).toBe('disabled');
    expect(resolveWordLookupInteraction('web', 'dictionary')).toBe('tap');
    expect(showsWordLookupModeToggle('web')).toBe(true);
  });
});
