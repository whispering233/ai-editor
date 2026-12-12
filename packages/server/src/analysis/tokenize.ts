import type { EntityDictionary } from "@whispering233/ai-editor-shared";
import { isKeepWord, isStopword } from "./stopwords.js";

export type AnalysisWordKind = "entity" | "plain";

export interface AnalysisToken {
  word: string;
  kind: AnalysisWordKind;
}

export interface AnalysisTokenOptions {
  stopwords?: ReadonlySet<string>;
  keepWords?: ReadonlySet<string>;
  entityExempt?: boolean;
}

function userListDecision(word: string, options: AnalysisTokenOptions): "keep" | "drop" | null {
  if (options.keepWords?.has(word) === true) return "keep";
  if (options.stopwords?.has(word) === true) return "drop";
  return null;
}

const SEGMENTER = new Intl.Segmenter("zh-CN", { granularity: "word" });

const FRAGMENT_EDGE_CHARS: ReadonlySet<string> = new Set([..."的了着过地得"]);

const NUMERAL_CHARS: ReadonlySet<string> = new Set([..."零一二三四五六七八九十百千万亿两几半"]);

const ASCII_ONLY = /^[\x00-\x7F]+$/;

function isFragmentEdgeWord(word: string): boolean {
  return FRAGMENT_EDGE_CHARS.has(word[0] ?? "") || FRAGMENT_EDGE_CHARS.has(word.at(-1) ?? "");
}

function isAllFunctionChars(word: string): boolean {
  return [...word].every((ch) => FRAGMENT_EDGE_CHARS.has(ch) || NUMERAL_CHARS.has(ch));
}

export function isDroppedPlainWord(word: string, options: AnalysisTokenOptions = {}): boolean {
  const decision = userListDecision(word, options);
  if (decision === "keep") return false;
  if (decision === "drop") return true;
  if (isKeepWord(word)) return false;
  if (word.length < 2) return true;
  if (ASCII_ONLY.test(word)) return true;
  if (isStopword(word)) return true;
  if (isFragmentEdgeWord(word)) return true;
  return isAllFunctionChars(word);
}

export function tokenizeText(
  text: string,
  dictionary: EntityDictionary,
  options: AnalysisTokenOptions = {},
): AnalysisToken[] {
  const entityExempt = options.entityExempt !== false;
  const tokens: AnalysisToken[] = [];
  const accept = (token: AnalysisToken): boolean => {
    const decision = userListDecision(token.word, options);
    if (decision === "drop") return false;
    if (decision === "keep") return true;
    if (token.kind === "entity" && entityExempt) return true;
    return !isDroppedPlainWord(token.word, options);
  };
  const pushPlainChunk = (chunk: string): void => {
    if (chunk === "") return;
    for (const segment of SEGMENTER.segment(chunk)) {
      if (!segment.isWordLike) continue;
      const token: AnalysisToken = { word: segment.segment, kind: "plain" };
      if (accept(token)) tokens.push(token);
    }
  };

  const matcher = dictionary.matcher;
  if (matcher === null) {
    pushPlainChunk(text);
    return tokens;
  }

  let cursor = 0;
  for (const match of text.matchAll(matcher)) {
    const start = match.index ?? 0;
    if (start > cursor) pushPlainChunk(text.slice(cursor, start));
    const token: AnalysisToken = { word: match[0], kind: "entity" };
    if (accept(token)) tokens.push(token);
    cursor = start + match[0].length;
  }
  if (cursor < text.length) pushPlainChunk(text.slice(cursor));
  return tokens;
}
