/** Preserve prefix search (e.g. "takeo") but never start inside a Latin word.
 * Chinese text uses substring match, including mixed headings like 空中相撞TCAS. */
export function searchMatcher(input: string) {
  const query = input.trim().normalize('NFKC').toLowerCase();
  const latin = /^[a-z]/.test(query);
  function find(value?: string) {
    if (!query || !value) return -1;
    const text = value.normalize('NFKC').toLowerCase();
    let offset = text.indexOf(query);
    while (latin && offset > 0 && /[a-z]/.test(text[offset - 1]!)) {
      offset = text.indexOf(query, offset + 1);
    }
    return offset;
  }
  return { find, matches: (value?: string) => find(value) >= 0 };
}
