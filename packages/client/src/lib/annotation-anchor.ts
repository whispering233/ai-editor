// 批注锚点匹配（客户端派生，不入库；契约 = `docs/design/95-annotations.md` §4）：
// 批注只存引用的原句（`quote`），位置按当前文档现算——存偏移就是「第二份真相」，改一个字整本书的批注全错位。
// 三级降级且**不做模糊匹配**（§4.2）：精确 → 去掉空白归一 → orphan（不删，单独分组）；短于 shared `ANNOTATION_QUOTE_MIN_MATCH_CHARS` 一律按 orphan（太短的串会在正文里命中多处）。

import { ANNOTATION_QUOTE_MIN_MATCH_CHARS } from "@whispering233/ai-editor-shared";

/** 一条待锚定的批注（只需要 id 与原句） */
export interface AnchorTarget {
  id: string;
  quote: string;
}

/** 去掉全部空白做归一，并给出 `indexMap`（第 i 个字符的原文下标，末位哨兵 = 原文长度）。
 * 用「去掉」而非折叠成空格：正文 `风\n灌` 与引文 `风 灌` 两个方向都会出现，折叠只解决一半。 */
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

/** 这段引文是否还存在于正文里（**只要在，就不算 orphan**）。抽屉的 orphan 分组用它：那里只需要「有没有」，逐块定位是装饰层的活（`findQuoteInBlock`）。 */
export function quoteExistsInText(text: string, quote: string): boolean {
  if (quote.length < ANNOTATION_QUOTE_MIN_MATCH_CHARS) return false;
  // 短引文与归一都比较便宜，但正文可能有几十万字：先试精确子串（绝大多数情况一击命中）
  if (text.includes(quote)) return true;
  const normalizedText = normalizeWithIndex(text).text;
  const normalizedQuote = normalizeWithIndex(quote).text;
  if (normalizedQuote.length < ANNOTATION_QUOTE_MIN_MATCH_CHARS) return false;
  return normalizedText.includes(normalizedQuote);
}
