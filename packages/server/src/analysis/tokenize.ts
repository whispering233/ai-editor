// 分词 + 清洗管线（口径见 docs/design/80-text-analysis.md §3.3，顺序不可交换）
//
// L1 只要 isWordLike 片段 → L2.1 自定义保留词保留 → L2.2 自定义停用词丢弃 → L2.3 实体命中
//（专有词豁免开则保留、关则按普通词继续）→ L2.4 内置保留词白名单保留 → L3 单字丢
// → L4 纯数字 / 纯 ASCII 丢 → L5 停用词整词丢 → L6 首尾功能字（的了着过地得）丢
// → L7 全部字符 ∈ 功能字 ∪ 数词 丢。
//
// **用户两表（L2.1 / L2.2）压过一切内置规则**：显式加进停用表的词会被丢——包括本可走实体豁免的名字；
// 两张表同词冲突时**保留词赢**（宁可多留，不静默丢用户要的词）。
//
// **不做字符级替换**：从 token 里剔「了 / 的 / 着」会毁掉「了解 / 目的 / 着火 / 过道 / 地牢 / 得手」，
// 判据只允许落在整词上（保留词白名单 L2.4 是这条纪律的兜底）。

import type { EntityDictionary } from "@whispering233/ai-editor-shared";
import { isKeepWord, isStopword } from "./stopwords.js";

/** 词条类型：命中本书实体词典 = `entity`，其余 = `plain` */
export type AnalysisWordKind = "entity" | "plain";

/** 单个词条（已清洗） */
export interface AnalysisToken {
  word: string;
  kind: AnalysisWordKind;
}

/** 用户自定义两表 + 专有词豁免开关（缺省全空 / 开；由端点 body 解析后一次性传入内核） */
export interface AnalysisTokenOptions {
  /** 自定义停用词：命中即丢（压过内置白名单与实体豁免） */
  stopwords?: ReadonlySet<string>;
  /** 自定义保留词：命中即留（压过一切丢弃规则；与停用词同词冲突时保留词赢） */
  keepWords?: ReadonlySet<string>;
  /** 专有词豁免（缺省 `true`）：实体 token 免于停用词 / 首尾功能字等普通词规则 */
  entityExempt?: boolean;
}

/** 用户两表判定：保留词优先于停用词（同词冲突时宁可多留，不静默丢） */
function userListDecision(word: string, options: AnalysisTokenOptions): "keep" | "drop" | null {
  if (options.keepWords?.has(word) === true) return "keep";
  if (options.stopwords?.has(word) === true) return "drop";
  return null;
}

/** 中文词边界（ICU 词典法）；模块级单例，创建一次即可，无副作用 */
const SEGMENTER = new Intl.Segmenter("zh-CN", { granularity: "word" });

/** 首 / 尾出现即视为「ICU 拼接碎片」的功能字（`了三` / `下了` / `快得`） */
const FRAGMENT_EDGE_CHARS: ReadonlySet<string> = new Set([..."的了着过地得"]);

/** 数词字符（`两一` / `了三` 这类纯功能串的第二类字符） */
const NUMERAL_CHARS: ReadonlySet<string> = new Set([..."零一二三四五六七八九十百千万亿两几半"]);

/** 纯 ASCII（英文 / 数字 / 符号混排）——中文小说正文里不进词频榜 */
const ASCII_ONLY = /^[\x00-\x7F]+$/;

/** 首 / 尾是功能字 → ICU 拼接碎片 */
function isFragmentEdgeWord(word: string): boolean {
  return FRAGMENT_EDGE_CHARS.has(word[0] ?? "") || FRAGMENT_EDGE_CHARS.has(word.at(-1) ?? "");
}

/** 全部字符都是功能字 / 数词（`了他` / `两一`） */
function isAllFunctionChars(word: string): boolean {
  return [...word].every((ch) => FRAGMENT_EDGE_CHARS.has(ch) || NUMERAL_CHARS.has(ch));
}

/**
 * 普通词是否丢弃（L3–L7；**实体词不走本函数**）。
 * 导出供单测用构造词断言规则本身——不要拿 ICU 当前切出的某个具体碎片当锚点（词典随运行时升级会变）。
 */
export function isDroppedPlainWord(word: string, options: AnalysisTokenOptions = {}): boolean {
  const decision = userListDecision(word, options); // L2.1 / L2.2：用户显式名单压过内置规则
  if (decision === "keep") return false;
  if (decision === "drop") return true;
  if (isKeepWord(word)) return false; // L2.4：白名单优先于 L5 / L6
  if (word.length < 2) return true; // L3
  if (ASCII_ONLY.test(word)) return true; // L4
  if (isStopword(word)) return true; // L5
  if (isFragmentEdgeWord(word)) return true; // L6
  return isAllFunctionChars(word); // L7
}

/**
 * 分词 + 清洗：实体词典命中区间整词出（`entity`），区间之间交 `Intl.Segmenter`（`plain`）后逐词清洗。
 * 空文本 / 空词典都能正确退化为「纯分词」或「空结果」。
 */
export function tokenizeText(
  text: string,
  dictionary: EntityDictionary,
  options: AnalysisTokenOptions = {},
): AnalysisToken[] {
  const entityExempt = options.entityExempt !== false;
  const tokens: AnalysisToken[] = [];
  /** L2.1–L2.4 的唯一判定：用户两表 → 实体豁免 → 普通词清洗 */
  const accept = (token: AnalysisToken): boolean => {
    const decision = userListDecision(token.word, options);
    if (decision === "drop") return false;
    if (decision === "keep") return true;
    if (token.kind === "entity" && entityExempt) return true;
    return !isDroppedPlainWord(token.word, options); // 豁免关闭时实体按普通词走同一套规则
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
    if (accept(token)) tokens.push(token); // L2.3：豁免开则整词保留，关则按普通词过一遍规则
    cursor = start + match[0].length;
  }
  if (cursor < text.length) pushPlainChunk(text.slice(cursor));
  return tokens;
}
