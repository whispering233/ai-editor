import { MIN_ENTITY_WORD_LENGTH } from "../constants/mentions.js";
import { compareCodeUnit } from "./compare.js";

export interface EntityNameEntry {
  name: string;
  alias?: string;
}

export interface EntityDictionary {
  readonly words: readonly string[];
  readonly matcher: RegExp | null;
  readonly wordSet: ReadonlySet<string>;
}

export interface EntityMatch {
  word: string;
  from: number;
  to: number;
}

export function escapeRegExpLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function buildEntityDictionary(entries: readonly EntityNameEntry[]): EntityDictionary {
  const words = new Set<string>();
  for (const entry of entries) {
    for (const candidate of [entry.name, entry.alias]) {
      const word = candidate?.trim();
      if (word !== undefined && word.length >= MIN_ENTITY_WORD_LENGTH) words.add(word);
    }
  }
  const sorted = [...words].sort((a, b) => b.length - a.length || compareCodeUnit(a, b));
  const matcher =
    sorted.length === 0 ? null : new RegExp(sorted.map(escapeRegExpLiteral).join("|"), "g");
  return { words: sorted, matcher, wordSet: new Set(sorted) };
}

function isAsciiAlnumWord(word: string): boolean {
  return /^[A-Za-z0-9]+$/.test(word);
}

function isAsciiAlnum(char: string): boolean {
  return /^[A-Za-z0-9]$/.test(char);
}

function hasAsciiWordBoundary(text: string, start: number, end: number, word: string): boolean {
  if (!isAsciiAlnumWord(word)) return true;
  const before = start > 0 ? text.charAt(start - 1) : "";
  const after = end < text.length ? text.charAt(end) : "";
  return !isAsciiAlnum(before) && !isAsciiAlnum(after);
}

export function findEntityMatches(text: string, dictionary: EntityDictionary): EntityMatch[] {
  const matcher = dictionary.matcher;
  if (matcher === null) return [];
  matcher.lastIndex = 0;
  const matches: EntityMatch[] = [];
  for (const match of text.matchAll(matcher)) {
    const word = match[0];
    const from = match.index ?? 0;
    const to = from + word.length;
    if (!hasAsciiWordBoundary(text, from, to, word)) continue;
    matches.push({ word, from, to });
  }
  matcher.lastIndex = 0;
  return matches;
}
