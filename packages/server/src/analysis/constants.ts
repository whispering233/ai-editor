// 小说分析**不可配置**的数值常量（口径见 docs/design/80-text-analysis.md §5.1）
// 可配置项的缺省值与范围**唯一出处** = shared `constants/analysis.ts`（不在本文件）；词云字号 / 种子 / 字体等在 client `lib/analysis.ts`，不进本包。

/** 词频清单返回上限（`words` 数组长度上限） */
export const ANALYSIS_TABLE_WORDS = 500;

/** 关键词**每组**上限（专有词 / 普通词各一份） */
export const ANALYSIS_KEYWORD_LIMIT = 20;
