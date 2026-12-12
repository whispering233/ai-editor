import type { EntityType } from "@whispering233/ai-editor-shared";

export type ListableEntityType = Exclude<EntityType, "reference">;

export const PAGE_LIMIT = 20;

export function pageCount(total: number, limit: number): number {
  return Math.max(1, Math.ceil(total / limit));
}

export interface SummaryColumnConfig {
  key1: string;
  label1: string;
  key2?: string;
  label2?: string;
  key3?: string;
  label3?: string;
}

export const SUMMARY_COLUMNS: Record<ListableEntityType, SummaryColumnConfig> = {
  character: {
    key1: "role",
    label1: "角色",
    key2: "personality",
    label2: "性格",
    key3: "ability_panel",
    label3: "能力",
  },
  setting: {
    key1: "tags",
    label1: "标签",
    key3: "description",
    label3: "描述",
  },
  location: { key1: "type", label1: "类型" },
  hook: { key1: "status", label1: "状态", key2: "payoff_timing", label2: "回收时机" },
  event: { key1: "description", label1: "描述" },
  timepoint: { key1: "", label1: "" },
};

export const HOOK_STATUS_LABEL: Record<string, string> = {
  planted: "已埋设",
  progressing: "推进中",
  resolved: "已回收",
  abandoned: "已弃用",
};

export const HOOK_TIMING_LABEL: Record<string, string> = {
  immediate: "立即",
  near_term: "近期",
  mid_arc: "中段",
  slow_burn: "慢热",
  endgame: "终局",
};

export function summaryCellText(type: EntityType, key: string, value: unknown): string {
  if (value === undefined || value === null || value === "") return "—";
  if (type === "hook" && key === "status") return HOOK_STATUS_LABEL[String(value)] ?? String(value);
  if (type === "hook" && key === "payoff_timing")
    return HOOK_TIMING_LABEL[String(value)] ?? String(value);
  if (key === "tags" && Array.isArray(value)) {
    const tags = (value as string[]).filter((t) => typeof t === "string" && t !== "");
    return tags.length > 0 ? tags.join("、") : "—";
  }
  return String(value);
}

export interface CreateFirstFieldConfig {
  key: string;
  label: string;
  input: "text" | "select" | "tags";
  options?: string[];
}

export const CREATE_FIRST_FIELD: Record<ListableEntityType, CreateFirstFieldConfig> = {
  character: { key: "role", label: "角色定位", input: "text" },
  setting: { key: "tags", label: "标签", input: "tags" },
  location: { key: "type", label: "地点类型", input: "text" },
  hook: {
    key: "status",
    label: "状态",
    input: "select",
    options: ["planted", "progressing", "resolved", "abandoned"],
  },
  event: { key: "description", label: "描述", input: "text" },
  timepoint: { key: "", label: "", input: "text" },
};
