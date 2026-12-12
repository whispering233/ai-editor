export const CONTEXT_REPORT_PREVIEW_CHARS = 120;

export const CONTEXT_REPORT_MAX_TURNS = 200;

export const CONTEXT_REPORT_TEXT_MAX_CHARS = 100_000;

export const CONTEXT_SESSION_TYPES = ["chat", "deduction", "completion"] as const;

export type ContextSessionType = (typeof CONTEXT_SESSION_TYPES)[number];

export const CONTEXT_SESSION_TYPE_LABELS: Record<ContextSessionType, string> = {
  chat: "聊天",
  deduction: "剧情推演",
  completion: "行内补全",
};

export const CONTEXT_TEXT_KINDS = ["section", "tool", "turn", "summary"] as const;

export type ContextTextKind = (typeof CONTEXT_TEXT_KINDS)[number];
