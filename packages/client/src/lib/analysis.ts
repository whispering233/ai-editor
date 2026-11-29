// 小说分析的客户端纯函数（口径见 docs/design/80-text-analysis.md §4；常量 §5）
//
// 这里只做**展示层派生**：筛选、覆盖率格式化、词云字号映射。排序口径在服务端（词频按次数、
// 主题词按覆盖率），客户端不重排——两处各排一次必然漂移。

import { ANALYSIS_DEFAULTS, type TextAnalysisRes } from "@whispering233/ai-editor-shared";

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

// ============ 词云（DESIGN.md `text-analysis-page`「词云」；参数见设计文档 §5.2） ============

/** 画布高度下限（窄屏不至于挤成一条；**不可配**——配置只暴露上限） */
export const WORD_CLOUD_MIN_BOX_PX = 240;
/** 词间最小间距（像素掩码的外扩；不可配） */
export const WORD_CLOUD_PADDING_PX = 2;
/** 布局随机种子（固定 ⇒ 同一份数据布局可复现；不可配） */
export const WORD_CLOUD_SEED = 42;
/**
 * 精灵图与渲染**共用的字体串**（不可配）：两处不一致会出现压字（d3-cloud 用 canvas 掩码做碰撞）。
 * 取全站 `--font-sans` 的 CJK 段（macOS PingFang / Windows 雅黑优先）。
 */
export const WORD_CLOUD_FONT_FAMILY = '"PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

/**
 * 词云的可配置参数（缺省 = shared `ANALYSIS_DEFAULTS.display`，范围 = `ANALYSIS_LIMITS`）。
 * 页面从配置页读出来直接透传，本模块只负责「按参数算」——不再持有自己的候选数 / 字号档常量。
 */
export interface WordCloudOptions {
  /** 候选条数（取响应 `words` 的前 N 条） */
  words: number;
  /** 字号档两端（sqrt 归一映射） */
  minFont: number;
  maxFont: number;
  /** 画布高度上限（clamp 的上界） */
  maxBox: number;
}

/** 取词云候选（响应已按次数降序，直接切片） */
export function selectCloudWords(
  words: readonly AnalysisWord[],
  limit: number = ANALYSIS_DEFAULTS.display.words,
): AnalysisWord[] {
  return words.slice(0, limit);
}

/** 画布高度 = `clamp(MIN, 容器宽, 画布高度上限)`（CSS `clamp(min, preferred, max)` 序） */
export function wordCloudBoxHeight(width: number, maxBox: number = ANALYSIS_DEFAULTS.display.maxBox): number {
  return Math.min(Math.max(width, WORD_CLOUD_MIN_BOX_PX), maxBox);
}

/** 字号映射入参（5 个量收成一个对象，避免位置参数继续膨胀） */
export interface FontSizeInput {
  count: number;
  minCount: number;
  maxCount: number;
  /** 字号下限（缺省 = 配置缺省值） */
  minFont?: number;
  /** 字号上限（缺省 = 配置缺省值；恒 ≥ 下限） */
  maxFont?: number;
}

/**
 * 字号 = `sqrt(次数)` 归一映射到 `[minFont, maxFont]`（压长尾，避免一个超大词吃掉整块）。
 * 全部等频（max = min）时统一给上限档——不制造假的差异；不产生 NaN / Infinity。
 */
export function wordCloudFontSize(input: FontSizeInput): number {
  const minFont = input.minFont ?? ANALYSIS_DEFAULTS.display.minFont;
  const maxFont = input.maxFont ?? ANALYSIS_DEFAULTS.display.maxFont;
  if (!(input.maxCount > input.minCount)) return maxFont;
  const ratio = Math.sqrt(
    Math.max(0, Math.min(1, (input.count - input.minCount) / (input.maxCount - input.minCount))),
  );
  return Math.round(minFont + (maxFont - minFont) * ratio);
}
