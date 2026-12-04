// 行内补全的输出规则（**两端共用**：服务端用来判断「该中止了」，客户端用来决定「显示什么」）
//
// 为什么放 shared：同一条「不跨段 + 字面上限」的判定若两端各写一遍，迟早一边改一边忘，
// 表现为「服务端还在生成、客户端已经截断」或反过来的鬼影。见 docs/design/90-inline-completion.md §4。
//
// 这里只做**纯文本**处理：不涉及编辑器、不涉及流。调用点负责把结果贴到 decoration / 写进正文。
import { MAX_INLINE_SUGGESTION_CHARS } from "../constants/inline-suggestion.js";

/** 段落边界：模型输出里出现换行即已越界（「不跨段」的红线边界） */
const PARAGRAPH_BREAK = /\r?\n/;

/** 句末标点（中英文）：字面上限内优先在这里收尾，而不是把句子砍半 */
const SENTENCE_END = /[。！？…；!?;]/;

/** 成对包裹的引号：模型常把整段话包在引号里，那层引号不是正文的一部分 */
const WRAPPING_QUOTES: ReadonlyArray<readonly [string, string]> = [
  ['"', '"'],
  ["“", "”"],
  ["「", "」"],
  ["『", "』"],
];

/** 剥掉「整段被一对引号包住」的那层引号（内部引号不动） */
function stripWrappingQuotes(text: string): string {
  for (const [open, close] of WRAPPING_QUOTES) {
    if (text.length > open.length + close.length && text.startsWith(open) && text.endsWith(close)) {
      return text.slice(open.length, text.length - close.length);
    }
  }
  return text;
}

/** `limit` 以内最后一次句末标点之后的位置；没有则返回 `limit`（硬截） */
function cutAtSentenceEnd(text: string, limit: number): number {
  for (let index = limit - 1; index >= 0; index -= 1) {
    const char = text[index];
    if (char !== undefined && SENTENCE_END.test(char)) return index + 1;
  }
  return limit;
}

/**
 * 把模型输出整理成**可显示的提议**：不跨段、不超字面上限、不带包裹引号、不留尾随空白。
 *
 * 空串 / 纯空白 → 空串（调用方据此判定「没有可用提议」，不要显示一个空气泡）。
 */
export function trimCompletionText(raw: string): string {
  const paragraph = raw.split(PARAGRAPH_BREAK, 1)[0] ?? "";
  const unwrapped = stripWrappingQuotes(paragraph.trim());
  if (unwrapped.length <= MAX_INLINE_SUGGESTION_CHARS) return unwrapped.trimEnd();
  const clipped = unwrapped.slice(0, MAX_INLINE_SUGGESTION_CHARS);
  return clipped.slice(0, cutAtSentenceEnd(clipped, clipped.length)).trimEnd();
}

/**
 * 已收到的文本是否已经越过边界（该停止生成了）。
 *
 * 服务端在流中用它决定 `abort()`（止损的是 token，不是显示）；客户端在收到增量时用它决定丢弃后续。
 * **不含**去重 / 格式清洗：那些要等文本到齐（见 `trimCompletionText`）。
 */
export function isCompletionOverflow(text: string): boolean {
  return PARAGRAPH_BREAK.test(text) || text.length >= MAX_INLINE_SUGGESTION_CHARS;
}
