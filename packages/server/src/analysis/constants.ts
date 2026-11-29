// 小说分析**不可配置**的数值常量（口径见 docs/design/80-text-analysis.md §5.1）
//
// 可配置项（词云候选数 / 字号档 / 画布高 / 关键词三门槛 / 专有词豁免 / 自定义两表）的缺省值与范围
// 在 shared `constants/analysis.ts`——**不在本文件**，避免同一数字出现第二处定义。
// 词云的字号 / 种子 / 字体等展示常量仍在 client（`lib/analysis.ts`），不进本包。

/** 词频清单返回上限（`words` 数组长度上限） */
export const ANALYSIS_TABLE_WORDS = 500;

/** 关键词**每组**上限（专有词 / 普通词各一份） */
export const ANALYSIS_KEYWORD_LIMIT = 20;
