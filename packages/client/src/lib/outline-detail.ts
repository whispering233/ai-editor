import type { OutlineNode } from "@whispering233/ai-editor-shared";
import {
  CHAPTER_FUNCTIONS,
  CHAPTER_FUNCTION_LABEL,
  CHAPTER_TENSIONS,
  CHAPTER_TENSION_LABEL,
  CONFLICT_LEVELS,
  OUTLINE_STATUS,
  OUTLINE_STATUS_LABEL,
} from "@whispering233/ai-editor-shared";
import type { OutlineNodeType } from "./api";
import { diffData } from "./entity-detail";
import { outlineTagsFromData } from "./outline-tags";

export const CONFLICT_LEVEL_LABEL: Record<string, string> = {
  inner: "内心冲突",
  personal: "人际冲突",
  extra_personal: "社会冲突",
};

export type NodeFieldControl = "text" | "textarea" | "checkbox-group" | "scene-select" | "select" | "tags";

export interface NodeFieldConfig {
  key: string;
  label: string;
  control: NodeFieldControl;
  maxLength?: number;
  options?: readonly string[];
  optionsLabels?: Record<string, string>;
  defaultValue?: string;
}

export function detailFieldsForNodeType(type: OutlineNodeType): NodeFieldConfig[] {
  switch (type) {
    case "scene":
      return [
        { key: "goal", label: "场景目标", control: "textarea", maxLength: 1000 },
        {
          key: "conflict_levels",
          label: "冲突层次",
          control: "checkbox-group",
          options: CONFLICT_LEVELS,
          optionsLabels: CONFLICT_LEVEL_LABEL,
        },
        { key: "value_from", label: "开场价值", control: "text", maxLength: 200 },
        { key: "value_to", label: "收场价值", control: "text", maxLength: 200 },
      ];
    case "chapter":
      return [
        {
          key: "status",
          label: "状态",
          control: "select",
          options: OUTLINE_STATUS,
          optionsLabels: OUTLINE_STATUS_LABEL,
          defaultValue: "draft",
        },
        { key: "tags", label: "剧情线标签", control: "tags" },
        {
          key: "function",
          label: "叙事功能",
          control: "select",
          options: CHAPTER_FUNCTIONS,
          optionsLabels: CHAPTER_FUNCTION_LABEL,
        },
        {
          key: "tension",
          label: "张力度",
          control: "select",
          options: CHAPTER_TENSIONS,
          optionsLabels: CHAPTER_TENSION_LABEL,
        },
        { key: "reversal", label: "章末反转", control: "textarea", maxLength: 1000 },
        { key: "climax_scene", label: "章高潮场景", control: "scene-select" },
      ];
    case "volume":
      return [
        { key: "climax_scene", label: "幕高潮场景", control: "scene-select" },
        { key: "inciting_scene", label: "激励事件", control: "scene-select" },
      ];
  }
}

export function chapterTagPool(tree: OutlineNode[]): Array<{ value: string; count: number }> {
  const counts = new Map<string, number>();
  const walk = (nodes: OutlineNode[]): void => {
    for (const node of nodes) {
      if (node.type === "chapter" || node.type === "scene") {
        for (const tag of outlineTagsFromData(node.data)) {
          counts.set(tag, (counts.get(tag) ?? 0) + 1);
        }
      }
      if (node.type !== "scene" && node.children) walk(node.children);
    }
  };
  walk(tree);
  return [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, "zh"));
}

export function toggleConflictLevel(current: string[], level: string): string[] {
  if (!(CONFLICT_LEVELS as readonly string[]).includes(level)) return current;
  return current.includes(level) ? current.filter((v) => v !== level) : [...current, level];
}

export function sceneNodeOptions(
  nodes: OutlineNode[],
): Array<{ id: string; label: string; depth: number }> {
  const options: Array<{ id: string; label: string; depth: number }> = [];
  const walk = (children: OutlineNode[], depth: number): void => {
    for (const n of children) {
      if (n.type === "scene") {
        options.push({ id: n.id, label: n.title, depth });
      } else if (n.children) {
        walk(n.children, depth + 1);
      }
    }
  };
  walk(nodes, 0);
  return options;
}

export function normalizeOutlineDataForm(
  data: Record<string, unknown>,
  baselineData: Record<string, unknown> = {},
): Record<string, unknown> {
  let form = data;
  if (Array.isArray(data.tags)) {
    const tags = data.tags
      .filter((tag): tag is string => typeof tag === "string")
      .map((tag) => tag.trim())
      .filter((tag) => tag !== "");
    form = { ...form, tags };
  }
  if (typeof form.result_summary === "string") {
    const { result_summary: raw, ...rest } = form;
    const resultSummary = raw.trim();
    const clearsExisting = baselineResultSummary(baselineData.result_summary) !== "";
    form =
      resultSummary !== ""
        ? { ...rest, result_summary: resultSummary }
        : clearsExisting
          ? { ...rest, result_summary: "" }
          : rest;
  }
  return form;
}

function baselineResultSummary(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function buildOutlineDetailPatch(
  baselineData: Record<string, unknown>,
  dataForm: Record<string, unknown>,
): { normalizedData: Record<string, unknown>; dataPatch: Record<string, unknown> | null } {
  const normalizedData = normalizeOutlineDataForm(dataForm, baselineData);
  return { normalizedData, dataPatch: diffData(baselineData, normalizedData) };
}

export function sceneSelectValue(raw: unknown): string {
  return typeof raw === "string" && raw !== "" ? raw : "";
}
