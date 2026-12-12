export const ANNOTATION_STATUSES = ["open", "resolved", "dismissed"] as const;

export type AnnotationStatus = (typeof ANNOTATION_STATUSES)[number];

export const ANNOTATION_KINDS = ["structure", "character", "dialogue", "prose", "general"] as const;

export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];

export const ANNOTATION_TOOL_KINDS = ["structure", "character", "dialogue", "prose"] as const;

export type AnnotationToolKind = (typeof ANNOTATION_TOOL_KINDS)[number];

export const ANNOTATION_KIND_LABELS: Record<AnnotationKind, string> = {
  structure: "结构与节奏",
  character: "人物与动机",
  dialogue: "对话",
  prose: "句子与文笔",
  general: "未分类",
};

export const ANNOTATION_MAX_PER_SUBMISSION = 10;

export const ANNOTATION_QUOTE_MAX_CHARS = 200;

export const ANNOTATION_QUOTE_MIN_MATCH_CHARS = 4;

export const ANNOTATION_BODY_MAX_CHARS = 500;
