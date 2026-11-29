// 小说分析的**数值常量单源**（口径见 docs/design/80-text-analysis.md §5；散文与注释只引用常量名，不复述数字）
//
// 只放服务端用的常量：词云的字号 / 画布 / 种子等展示常量在 client（`lib/analysis.ts`），不进本包。

/** 词频清单返回上限（`words` 数组长度上限） */
export const ANALYSIS_TABLE_WORDS = 500;

/** 关键词**每组**上限（专有词 / 普通词各一份） */
export const ANALYSIS_KEYWORD_LIMIT = 20;

/** 主题词的最小覆盖章数（与比例门槛取大者，再用章数夹逼） */
export const ANALYSIS_TOPIC_MIN_DOC_FREQ = 3;

/** 主题词的最小覆盖率（× 章数，向上取整） */
export const ANALYSIS_TOPIC_MIN_DOC_RATIO = 0.05;

/** 主题词的最小全书出现次数 */
export const ANALYSIS_TOPIC_MIN_COUNT = 8;
