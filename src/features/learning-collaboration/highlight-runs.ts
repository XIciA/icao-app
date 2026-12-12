import {
  contentFingerprint,
  tokenizeStudyText,
} from '@/features/question-bank/annotations/text';
import type { CollaborationQuestion } from '@icao/contracts/learning-collaboration';
export type SharedHighlight = CollaborationQuestion['highlights'][number] & {
  count?: number;
};
/** Preserve original whitespace; only bridge a gap when both adjacent words share a visible color. */
export function sharedHighlightRuns(
  text: string,
  blockId: string,
  highlights: SharedHighlight[],
) {
  const fingerprint = contentFingerprint(text);
  const tokens = tokenizeStudyText(text);
  const byWord = new Map<number, SharedHighlight[]>();
  for (const mark of highlights) {
    if (mark.blockId !== blockId || (mark.contentFingerprint && mark.contentFingerprint !== fingerprint)) continue;
    const list = byWord.get(mark.wordIndex) ?? [];
    list.push(mark); byWord.set(mark.wordIndex, list);
  }
  const marks = tokens.map(token => token.wordIndex === undefined ? [] : (byWord.get(token.wordIndex) ?? [])
    .filter(mark => !mark.quote || mark.quote === token.text)
    .sort((a, b) => (b.count ?? 1) - (a.count ?? 1) || a.color.localeCompare(b.color)));
  const runs: {
    text: string;
    marks: SharedHighlight[];
    color?: string;
    key: string;
  }[] = [];
  tokens.forEach((token, index) => {
    const selected = marks[index];
    const color = token.whitespace
      ? !/[\r\n]/.test(token.text) && marks[index - 1]?.[0]?.color === marks[index + 1]?.[0]?.color
        ? marks[index - 1]?.[0]?.color
        : undefined
      : selected[0]?.color;
    const key = selected
      .map((mark) => `${mark.color}:${mark.count ?? 1}`)
      .join('|');
    const previous = runs[runs.length - 1];
    // Keep words independently inspectable, but paint a connecting space inside
    // the preceding word. A separate inline whitespace Text is shorter than a
    // pressable Text on Web and cuts a notch into the highlight.
    if (previous && token.whitespace && color && previous.color === color)
      previous.text += token.text;
    else if (previous && !color && !previous.color && previous.key === key)
      previous.text += token.text;
    else runs.push({ text: token.text, marks: selected, color, key });
  });
  return runs;
}
