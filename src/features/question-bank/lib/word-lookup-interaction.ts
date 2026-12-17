export type WordLookupInteraction = 'disabled' | 'long-press' | 'tap';

export function resolveWordLookupInteraction(platform: string, toolMode?: string): WordLookupInteraction {
  if (toolMode === 'dictionary') return 'tap';
  if (platform === 'web' && toolMode === 'highlight') return 'disabled';
  return 'long-press';
}

export function showsWordLookupModeToggle(platform: string) {
  return platform === 'web' || platform === 'ios' || platform === 'android';
}
