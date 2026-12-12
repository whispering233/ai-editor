import type { WorkspaceKind } from "./workspace.js";

export const PROMPT_KEYS = ["novel", "practice", "deduction", "completion"] as const;

export type PromptKey = (typeof PROMPT_KEYS)[number];

export const PROMPT_KEY_LABELS: Record<PromptKey, string> = {
  novel: "小说",
  practice: "练习",
  deduction: "剧情推演",
  completion: "行内补全",
};

export const PROMPT_KEYS_BY_KIND: Record<WorkspaceKind, readonly PromptKey[]> = {
  novel: ["novel", "deduction", "completion"],
  practice: ["practice"],
};

export const MAX_PROMPT_OVERRIDE_CHARS = 8000;
