import { vocabularyTerms } from '@icao/contracts/vocabulary-live';
import { discoveryExtensions, extensionTokens } from '@/features/vocabulary/discovery-extensions';
import { currentVocabularyRelease } from '@/features/vocabulary/live-catalog';
import type { VocabularyWord } from '@/features/vocabulary/types';
import phrases from './data/aviation-phrases.json';
import { findStaticWordLookup, hasStaticWordLookup, getStaticWordLookupEntries, type StaticWordLookupEntry } from './repository';

export type WordContext = { sentence: string; translation?: string; offset?: number };
export type SelectedWord = WordContext & { word: string };
type Definition = Partial<StaticWordLookupEntry> & Pick<StaticWordLookupEntry, 'word' | 'aviationMeaning'>;
type Lexicon = {
  byWord: Map<string, VocabularyWord>;
  phrases: Map<string, Definition>;
  maxWords: number;
};

const key = (word: string) => word.replace(/[’‘]/g, "'").replace(/[‐‑]/g, '-').toLowerCase().trim().replace(/\s+/g, ' ');
const token = /[a-zA-Z0-9]+(?:[’'‐‑-][a-zA-Z0-9]+)*/g;

const phraseTokens = new Set(phrases.flatMap(entry => entry.word.split(' ')));
export function hasContextLookup(word: string) {
  return hasStaticWordLookup(word) || phraseTokens.has(word) || extensionTokens.has(word.toLowerCase());
}

let last: { release: ReturnType<typeof currentVocabularyRelease>; dictionary: StaticWordLookupEntry[]; value: Lexicon } | undefined;

// A short scan on the first lookup after installing a release. Ordinary word
// rendering and audio ticks never traverse the dictionary or the three books.
function lexicon() {
  const release = currentVocabularyRelease();
  const dictionary = getStaticWordLookupEntries();
  if (last && last.release === release && last.dictionary === dictionary) return last.value;
  const byWord = new Map<string, VocabularyWord>();
  const entries = new Map<string, Definition>();
  for (const entry of phrases) entries.set(entry.word, entry);
  for (const word of discoveryExtensions()) {
    byWord.set(key(word.word), word);
    for (const term of vocabularyTerms(word)) {
      const normalized = key(term);
      byWord.set(normalized, word);
      if (normalized.includes(' ') && !entries.has(normalized)) {
        entries.set(normalized, { word: term, aviationMeaning: word.meaning });
      }
    }
  }
  for (const book of release?.dataset.books ?? []) for (const word of book.words) {
    byWord.set(key(word.word), word);
    for (const term of vocabularyTerms(word)) {
      const normalized = key(term);
      byWord.set(normalized, word);
      if (normalized.includes(' ')) entries.set(normalized, { word: term, aviationMeaning: word.meaning });
    }
  }
  for (const entry of dictionary) if (entry.word.includes(' ')) entries.set(key(entry.word), entry);
  const maxWords = [...entries.keys()].reduce((n, term) => Math.max(n, term.split(' ').length), 0);
  const value = { byWord, phrases: entries, maxWords };
  last = { release, dictionary, value };
  return value;
}

export function definitionFor(term: string, preferred?: VocabularyWord) {
  const normalized = key(term);
  const { byWord, phrases } = lexicon();
  const book = preferred ?? byWord.get(normalized);
  const single = findStaticWordLookup(term) ?? findStaticWordLookup(normalized)
    ?? (normalized.endsWith("'s") ? findStaticWordLookup(normalized.slice(0, -2)) : undefined);
  const definition = phrases.get(normalized) ?? single ?? (book && { word: term, aviationMeaning: book.meaning });
  const entry: Definition | undefined = definition && book && /^[A-Z][A-Z0-9-]+$/.test(book.word)
    ? { ...definition, word: book.word } : definition;
  return { entry, book };
}

export function matchContext({ word, sentence, offset }: SelectedWord) {
  const words = Array.from(sentence.matchAll(token), match => ({
    term: key(match[0]), start: match.index, end: match.index + match[0].length,
  }));
  const tapped = key(word);
  const index = words.findIndex(row => row.term === tapped && (offset == null || (offset >= row.start && offset < row.end)));
  if (index < 0) return {};
  const { phrases, maxWords } = lexicon();
  const tokenRange = words[index];
  for (let length = Math.min(maxWords, words.length); length >= 2; length--) {
    const stop = Math.min(index, words.length - length);
    for (let i = Math.max(0, index - length + 1); i <= stop; i++) {
      const start = words[i].start, end = words[i + length - 1].end;
      const text = sentence.slice(start, end);
      // Punctuation, sentence boundaries and separate utterances cannot join phrases.
      if (/[\r\n]/.test(text)) continue;
      const phrase = phrases.get(key(text));
      if (phrase) return { phrase, start, end, tokenRange };
    }
  }
  return { tokenRange };
}

export function contextAt(text: string, at: number, translation?: string): WordContext {
  // Keep offsets in the original string, including repeated words. Do not
  // split at a runway decimal or the decimal point in a radio frequency.
  const boundaries = /[!?;\n]|\.(?=\s|$)/g;
  let first = 0, last = text.length;
  for (const hit of text.matchAll(boundaries)) {
    if (hit.index >= at) { last = hit.index + 1; break; }
    first = hit.index + 1;
  }
  const sentence = text.slice(first, last);
  return { sentence, offset: at - first, translation };
}

export function termOffsetIn(text: string, term: string) {
  const clean = key(term);
  if (!clean || !key(text).includes(clean)) return undefined;
  const words = Array.from(text.matchAll(token));
  const count = clean.split(' ').length;
  return words.find((word, i) => {
    const end = words[i + count - 1];
    return end && key(text.slice(word.index, end.index + end[0].length)) === clean;
  })?.index;
}
