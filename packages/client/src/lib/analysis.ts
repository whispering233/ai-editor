import { ANALYSIS_DEFAULTS, type TextAnalysisRes } from "@whispering233/ai-editor-shared";

export type AnalysisWord = TextAnalysisRes["words"][number];

export type WordKindFilter = "all" | "entity" | "plain";

export const WORD_KIND_FILTER_OPTIONS: ReadonlyArray<{ value: WordKindFilter; label: string }> = [
  { value: "all", label: "全部" },
  { value: "entity", label: "专有词" },
  { value: "plain", label: "普通词" },
];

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

export function formatCoverage(chapters: number, totalChapters: number): string {
  if (totalChapters <= 0) return "—";
  return `${Math.round((chapters / totalChapters) * 100)}%`;
}

export function coverageDetail(chapters: number, totalChapters: number): string {
  if (totalChapters <= 0) return "—";
  return `出现在 ${chapters} / ${totalChapters} 章`;
}

export const WORD_CLOUD_MIN_BOX_PX = 240;
export const WORD_CLOUD_PADDING_PX = 2;
export const WORD_CLOUD_SEED = 42;
export const WORD_CLOUD_FONT_FAMILY = '"PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

export interface WordCloudOptions {
  words: number;
  minFont: number;
  maxFont: number;
  maxBox: number;
}

export function selectCloudWords(
  words: readonly AnalysisWord[],
  limit: number = ANALYSIS_DEFAULTS.display.words,
): AnalysisWord[] {
  return words.slice(0, limit);
}

export function wordCloudBoxHeight(width: number, maxBox: number = ANALYSIS_DEFAULTS.display.maxBox): number {
  return Math.min(Math.max(width, WORD_CLOUD_MIN_BOX_PX), maxBox);
}

export interface FontSizeInput {
  count: number;
  minCount: number;
  maxCount: number;
  minFont?: number;
  maxFont?: number;
}

export function wordCloudFontSize(input: FontSizeInput): number {
  const minFont = input.minFont ?? ANALYSIS_DEFAULTS.display.minFont;
  const maxFont = input.maxFont ?? ANALYSIS_DEFAULTS.display.maxFont;
  if (!(input.maxCount > input.minCount)) return maxFont;
  const ratio = Math.sqrt(
    Math.max(0, Math.min(1, (input.count - input.minCount) / (input.maxCount - input.minCount))),
  );
  return Math.round(minFont + (maxFont - minFont) * ratio);
}
