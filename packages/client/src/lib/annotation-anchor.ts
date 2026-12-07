// 批注锚点匹配（客户端派生，不入库）
//
// 契约 = `docs/design/95-annotations.md` §4：批注只存**引用的原句**（`quote`），位置在渲染时按当前
// 文档现算——一旦把偏移存下来，改一个字整本书的批注就全错位，且那份偏移是「第二份真相」。
//
// 三级降级（**不做模糊匹配**，理由见 §4.2：把批注挂到作者没写过的近义段落上，比挂不上更糟）：
// 1. 精确匹配：块文本里直接 `indexOf(quote)`
// 2. 归一匹配：折叠连续空白（含全角空格 / 换行）后再找一次——正文里常有排版换行，引文里没有
// 3. 都对不上 → orphan（列表末尾单独分组、正文不画高亮，**不删**：意见本身可能仍有价值）
//
// `quote` 短于 shared `ANNOTATION_QUOTE_MIN_MATCH_CHARS` 一律按 orphan：太短的串（如一个「他」）
// 会在正文里命中多处，高亮到错误段落比不高亮更糟。

import { ANNOTATION_QUOTE_MIN_MATCH_CHARS } from "@whispering233/ai-editor-shared";

/** 一条待锚定的批注（只需要 id 与原句） */
export interface AnchorTarget {
  id: string;
  quote: string;
}

/**
 * 把一段文本的**空白全部去掉**做归一，并给出归一后每个索引对应的原文本索引。
 * 返回值里 `text` 用于查找，`indexMap[i]` = 归一文本第 i 个字符在原文的下标；末尾多一个哨兵 = 原文长度。
 *
 * 为什么去掉而不是折叠成一个空格：正文里的排版换行与引文里的空格**两个方向都会出现**
 * （正文 `风\n灌` 而引文 `风灌`；正文 `落款是三个月前` 而引文 `落款是\n三个月前`）。折叠成空格只解决
 * 前一半，另一半仍然对不上。去掉空白两边都对齐，且中文正文里空白本来就不承载语义。
 *
 * 为什么要索引映射：归一后命中的区间不能直接当原文本偏移用（去掉多少空白就错多少位）。
 */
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

/** 归一文本区间 [from,to) → 原文本区间（末尾用下一个字符的起点，保证覆盖到最后一个字符） */
function toOriginalRange(indexMap: number[], from: number, to: number): { from: number; to: number } {
  const start = indexMap[from] ?? 0;
  const end = indexMap[to] ?? indexMap[indexMap.length - 1] ?? start;
  return { from: start, to: Math.max(end, start) };
}

/** 在单个块里找一段引文（精确 → 去空白归一）；找不到 → null */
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

/**
 * 这段引文是否还存在于正文里（**只要在，就不算 orphan**）。
 * 抽屉的 orphan 分组用它：那里只需要「有没有」，逐块定位是装饰层的活（`findQuoteInBlock`）。
 */
export function quoteExistsInText(text: string, quote: string): boolean {
  if (quote.length < ANNOTATION_QUOTE_MIN_MATCH_CHARS) return false;
  // 短引文与归一都比较便宜，但正文可能有几十万字：先试精确子串（绝大多数情况一击命中）
  if (text.includes(quote)) return true;
  const normalizedText = normalizeWithIndex(text).text;
  const normalizedQuote = normalizeWithIndex(quote).text;
  if (normalizedQuote.length < ANNOTATION_QUOTE_MIN_MATCH_CHARS) return false;
  return normalizedText.includes(normalizedQuote);
}
