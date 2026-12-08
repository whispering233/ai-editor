// 实体词典（精度关键层）：把本书的人物 / 设定 / 地点名做成「最长优先」的整词覆盖。
//
// 为什么需要（口径见 docs/design/80-text-analysis.md §3.2）：`Intl.Segmenter` 的 ICU 词典是通用词典，
// 人名与自造复合词会切成单字或半截（裴初霁 → 裴 / 初 / 霁，骨笛 → 骨 / 笛）；不覆盖词典，
// 词云 / 词频 / 关键词里最该被看见的专有词会碎掉。命中区间直接作为整词词条，其余片段才交给分词器。
//
// 纯函数模块（shared = 客户端打包安全，不碰数据库 / Node 内置）：入参是「实体名 + 可选假名」列表
// （由调用方从 db 取、已按未软删过滤）与待扫描文本。小说分析、人物正文提及、行内补全与写作页
// 内联实体高亮共用这一份词典构建与匹配，禁止另写第二套正则。

import { MIN_ENTITY_WORD_LENGTH } from "../constants/mentions.js";
import { compareCodeUnit } from "./compare.js";

/** 词典条目（调用方只传未软删的 character / setting / location；`alias` 为人物假名，单值） */
export interface EntityNameEntry {
  name: string;
  alias?: string;
}

/** 构建好的词典：词条表 + 最长优先匹配器 */
export interface EntityDictionary {
  /** 去重后的词条（长度降序，同长码元序） */
  readonly words: readonly string[];
  /** 单次扫描匹配（最长优先、不重叠）；空词典为 `null` */
  readonly matcher: RegExp | null;
  /** 词条集合（O(1) 判定） */
  readonly wordSet: ReadonlySet<string>;
}

/** 一次命中的词条与原文区间（UTF-16 下标，`to` 不含） */
export interface EntityMatch {
  word: string;
  from: number;
  to: number;
}

/** 转义正则元字符（实体名按字面匹配；`A.B` / `x(y)` 这类名字不得被当成模式） */
export function escapeRegExpLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 构建实体词典：
 * - 收 `name` 与 `alias`（去空白），长度 ≥ `MIN_ENTITY_WORD_LENGTH`，去重
 * - 排序 = 长度降序 + 同长码元序 → 正则交替集的**最长优先**由顺序保证
 * - 空词典 → `matcher = null`（调用方直接走分词器，不做空正则匹配）
 */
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

/** 纯 ASCII 字母 / 数字组成的词才做单词边界（中文名与含符号的名字按整词） */
function isAsciiAlnumWord(word: string): boolean {
  return /^[A-Za-z0-9]+$/.test(word);
}

function isAsciiAlnum(char: string): boolean {
  return /^[A-Za-z0-9]$/.test(char);
}

/**
 * 英文名首尾边界：`Ann` 不命中 `Anna` / `xAnn`。
 * 只在纯 ASCII 字母数字词上做；中文 / 含符号词直接放行（中文没有空格分词边界）。
 */
function hasAsciiWordBoundary(text: string, start: number, end: number, word: string): boolean {
  if (!isAsciiAlnumWord(word)) return true;
  const before = start > 0 ? text.charAt(start - 1) : "";
  const after = end < text.length ? text.charAt(end) : "";
  return !isAsciiAlnum(before) && !isAsciiAlnum(after);
}

/**
 * 在文本里扫描词典命中（最长优先、不重叠、ASCII 边界）。
 *
 * **只吃整本词典**：目标词过滤（例如「人物正文提及」只看某一个人的名字）留在调用方，
 * 否则短名会在更长名字里命中（`顾明` 命中 `顾明远`），语义就变了。
 *
 * **禁止 `exec` 循环**：`matcher` 是词典对象上复用的同一个 `RegExp`，`exec` 会推进 `lastIndex`
 * 并泄漏到下一次提及 / 分词 / 补全扫描（静默少命中）。这里用 `matchAll`（克隆正则）并在调用前后
 * 归零 `lastIndex`，让每次调用都从文本开头开始。
 */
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
