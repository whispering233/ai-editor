import { ANNOTATION_QUOTE_MIN_MATCH_CHARS } from "@whispering233/ai-editor-shared";

export interface AnchorTarget {
  id: string;
  quote: string;
}

export function normalizeWithIndex(text: string): { text: string; indexMap: number[] } {
  let out = "";
  const indexMap: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (/\s/.test(char)) continue;
    indexMap.push(i);
    out += char;
  }
  indexMap.push(text.length);
  return { text: out, indexMap };
}

function toOriginalRange(indexMap: number[], from: number, to: number): { from: number; to: number } {
  const start = indexMap[from] ?? 0;
  const end = indexMap[to] ?? indexMap[indexMap.length - 1] ?? start;
  return { from: start, to: Math.max(end, start) };
}

export function findQuoteInBlock(
  text: string,
  quote: string,
): { from: number; to: number; normalized: boolean } | null {
  if (quote.length < ANNOTATION_QUOTE_MIN_MATCH_CHARS) return null;
  const exact = text.indexOf(quote);
  if (exact !== -1) return { from: exact, to: exact + quote.length, normalized: false };

  const normalizedText = normalizeWithIndex(text);
  const normalizedQuote = normalizeWithIndex(quote).text.trim();
  if (normalizedQuote.length < ANNOTATION_QUOTE_MIN_MATCH_CHARS) return null;
  const at = normalizedText.text.indexOf(normalizedQuote);
  if (at === -1) return null;
  const range = toOriginalRange(normalizedText.indexMap, at, at + normalizedQuote.length);
  return { from: range.from, to: range.to, normalized: true };
}

export function quoteExistsInText(text: string, quote: string): boolean {
  if (quote.length < ANNOTATION_QUOTE_MIN_MATCH_CHARS) return false;
  if (text.includes(quote)) return true;
  const normalizedText = normalizeWithIndex(text).text;
  const normalizedQuote = normalizeWithIndex(quote).text;
  if (normalizedQuote.length < ANNOTATION_QUOTE_MIN_MATCH_CHARS) return false;
  return normalizedText.includes(normalizedQuote);
}
