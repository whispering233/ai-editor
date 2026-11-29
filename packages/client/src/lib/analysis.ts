// 小说分析的客户端纯函数（口径见 docs/design/80-text-analysis.md §4；常量 §5）
//
// 这里只做**展示层派生**：筛选、覆盖率格式化、词云字号映射。排序口径在服务端（词频按次数、
// 主题词按覆盖率），客户端不重排——两处各排一次必然漂移。

import type { TextAnalysisRes } from "@whispering233/ai-editor-shared";

/** 词频条目（= 响应 `words` 的元素） */
export type AnalysisWord = TextAnalysisRes["words"][number];

/** 词频筛选的类型轴（`all` = 不筛） */
export type WordKindFilter = "all" | "entity" | "plain";

/** `Segmented` 选项（顺序 = 渲染顺序；取值单源） */
export const WORD_KIND_FILTER_OPTIONS: ReadonlyArray<{ value: WordKindFilter; label: string }> = [
  { value: "all", label: "全部" },
  { value: "entity", label: "专有词" },
  { value: "plain", label: "普通词" },
];

/** 搜索 + 类型筛选（搜索只覆盖响应里的词表——上限见服务端 `ANALYSIS_TABLE_WORDS`） */
export function filterAnalysisWords(
  words: readonly AnalysisWord[],
  query: string,
  kind: WordKindFilter,
): AnalysisWord[] {
  const keyword = query.trim();
  return words.filter((word) => {
    if (kind !== "all" && word.kind !== kind) return false;
    return keyword === "" || word.word.includes(keyword);
  });
}

/**
 * 覆盖率文案：`chapters / totalChapters` 的百分比取整。
 * `totalChapters <= 0` 一律回 `—`——空书 / 未加载时不得出现 `NaN` 或 `0/0`。
 */
export function formatCoverage(chapters: number, totalChapters: number): string {
  if (totalChapters <= 0) return "—";
  return `${Math.round((chapters / totalChapters) * 100)}%`;
}

/** 覆盖率详情（行 `title`）：`出现在 N / M 章`；`totalChapters <= 0` 时不假装有分母 */
export function coverageDetail(chapters: number, totalChapters: number): string {
  if (totalChapters <= 0) return "—";
  return `出现在 ${chapters} / ${totalChapters} 章`;
}
