import { MAX_INLINE_SUGGESTION_CHARS } from "../constants/inline-suggestion.js";

const PARAGRAPH_BREAK = /\r?\n/;

const SENTENCE_END = /[。！？…；!?;]/;

const WRAPPING_QUOTES: ReadonlyArray<readonly [string, string]> = [
  ['"', '"'],
  ["“", "”"],
  ["「", "」"],
  ["『", "』"],
];

function stripWrappingQuotes(text: string): string {
  for (const [open, close] of WRAPPING_QUOTES) {
    if (text.length > open.length + close.length && text.startsWith(open) && text.endsWith(close)) {
      return text.slice(open.length, text.length - close.length);
    }
  }
  return text;
}

function cutAtSentenceEnd(text: string, limit: number): number {
  for (let index = limit - 1; index >= 0; index -= 1) {
    const char = text[index];
    if (char !== undefined && SENTENCE_END.test(char)) return index + 1;
  }
  return limit;
}

export function trimCompletionText(raw: string): string {
  const paragraph = raw.split(PARAGRAPH_BREAK, 1)[0] ?? "";
  const unwrapped = stripWrappingQuotes(paragraph.trim());
  if (unwrapped.length <= MAX_INLINE_SUGGESTION_CHARS) return unwrapped.trimEnd();
  const clipped = unwrapped.slice(0, MAX_INLINE_SUGGESTION_CHARS);
  return clipped.slice(0, cutAtSentenceEnd(clipped, clipped.length)).trimEnd();
}

export function isCompletionOverflow(text: string): boolean {
  return PARAGRAPH_BREAK.test(text) || text.length >= MAX_INLINE_SUGGESTION_CHARS;
}
