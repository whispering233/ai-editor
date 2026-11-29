// 实体词典（精度关键层）：把本书的人物 / 设定 / 地点名做成「最长优先」的整词覆盖。
//
// 为什么需要（口径见 docs/design/80-text-analysis.md §3.2）：`Intl.Segmenter` 的 ICU 词典是通用词典，
// 人名与自造复合词会切成单字或半截（裴初霁 → 裴 / 初 / 霁，骨笛 → 骨 / 笛）；不覆盖词典，
// 词云 / 词频 / 关键词里最该被看见的专有词会碎掉。命中区间直接作为整词词条，其余片段才交给分词器。
//
// 纯函数模块：入参是「实体名 + 可选假名」列表（由调用方从 db 取、已按未软删过滤），不碰数据库。

import { compareCodeUnit } from "./order.js";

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

/** 入典的最小长度：单字实体名不入典（单字候选在清洗 L3 一律丢弃，入典也无法生效） */
const MIN_ENTITY_WORD_LENGTH = 2;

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
