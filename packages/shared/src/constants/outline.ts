export const CONFLICT_LEVELS = ["inner", "personal", "extra_personal"] as const;

export type ConflictLevel = (typeof CONFLICT_LEVELS)[number];

export const OUTLINE_STATUS = ["draft", "revision", "final"] as const;

export type OutlineStatus = (typeof OUTLINE_STATUS)[number];

export const OUTLINE_STATUS_LABEL: Record<OutlineStatus, string> = {
  draft: "草稿",
  revision: "修正中",
  final: "定稿",
};

export const CHAPTER_FUNCTIONS = ["setup", "advance", "turn", "resolve", "breather"] as const;

export type ChapterFunction = (typeof CHAPTER_FUNCTIONS)[number];

export const CHAPTER_FUNCTION_LABEL: Record<ChapterFunction, string> = {
  setup: "铺垫",
  advance: "推进",
  turn: "转折",
  resolve: "收束",
  breather: "喘息",
};

export const CHAPTER_TENSIONS = ["low", "mid", "high"] as const;

export type ChapterTension = (typeof CHAPTER_TENSIONS)[number];

export const CHAPTER_TENSION_LABEL: Record<ChapterTension, string> = {
  low: "低",
  mid: "中",
  high: "高",
};

export const MAX_CHAPTER_RESULT_SUMMARY_CHARS = 1000;

export const MAX_NODE_TITLE_CHARS = 200;

export const MAX_NODE_SUMMARY_CHARS = 200;

export const OUTLINE_NODE_TYPE_LABELS: Record<"volume" | "chapter" | "scene", string> = {
  volume: "卷",
  chapter: "章",
  scene: "场景",
};
