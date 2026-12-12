import { CHARACTER_PRIORITIES, CHARACTER_PRIORITY_LABELS, RELATION_TYPE_META } from "@whispering233/ai-editor-shared";
import type { EntityType, RelationType } from "@whispering233/ai-editor-shared";
import { HOOK_STATUS_LABEL, HOOK_TIMING_LABEL } from "./entity-list";

export type DetailFieldControl =
  "text" | "textarea" | "number" | "tags" | "select" | "toggle" | "outline-node";

export interface DetailFieldConfig {
  key: string;
  label: string;
  control: DetailFieldControl;
  options?: string[];
  optionsLabels?: Record<string, string>;
}

export function isLabelableFieldControl(control: string): boolean {
  return (
    control === "text" ||
    control === "textarea" ||
    control === "number" ||
    control === "select" ||
    control === "scene-select"
  );
}

export function fieldControlId(prefix: string, field: { key: string; control: string }): string | null {
  return isLabelableFieldControl(field.control) ? `${prefix}-${field.key}` : null;
}

export function detailFieldsForType(type: EntityType): DetailFieldConfig[] {
  switch (type) {
    case "character":
      return [
        { key: "role", label: "角色定位", control: "text" },
        {
          key: "priority",
          label: "优先级",
          control: "select",
          options: [...CHARACTER_PRIORITIES],
          optionsLabels: CHARACTER_PRIORITY_LABELS,
        },
        { key: "description", label: "描述", control: "textarea" },
        { key: "alias", label: "假名", control: "text" },
        { key: "gender", label: "性别", control: "text" },
        { key: "age", label: "年龄", control: "number" },
        { key: "race", label: "种族", control: "text" },
        { key: "personality", label: "性格", control: "tags" },
        { key: "motivation", label: "动机", control: "textarea" },
      ];
    case "setting":
      return [
        { key: "description", label: "描述", control: "textarea" },
        { key: "tags", label: "标签", control: "tags" },
        { key: "rules", label: "规则", control: "tags" },
      ];
    case "location":
      return [
        { key: "type", label: "地点类型", control: "text" },
        { key: "parent_id", label: "上级地点", control: "text" },
        { key: "description", label: "描述", control: "textarea" },
      ];
    case "hook":
      return [
        {
          key: "status",
          label: "状态",
          control: "select",
          options: ["planted", "progressing", "resolved", "abandoned"],
          optionsLabels: HOOK_STATUS_LABEL,
        },
        { key: "category", label: "类别", control: "text" },
        { key: "expected_payoff", label: "预期回收", control: "textarea" },
        {
          key: "payoff_timing",
          label: "回收时机",
          control: "select",
          options: ["immediate", "near_term", "mid_arc", "slow_burn", "endgame"],
          optionsLabels: HOOK_TIMING_LABEL,
        },
        { key: "half_life", label: "半衰期（章数）", control: "number" },
        { key: "is_core", label: "主线伏笔", control: "toggle" },
        { key: "notes", label: "备注", control: "textarea" },
        { key: "expected_resolve_node_id", label: "预计回收节点", control: "outline-node" },
      ];
    case "event":
      return [
        { key: "description", label: "描述", control: "textarea" },
        { key: "tags", label: "标签", control: "tags" },
      ];
    case "timepoint":
      return [];
  }
  return [];
}

export function relationTypeLabel(t: string): string {
  return RELATION_TYPE_META[t as RelationType]?.label ?? t;
}

export interface SettingHierarchyItem {
  relationId: string;
  parentId: string;
  parentName?: string;
  childId: string;
  childName?: string;
}

export function settingHierarchyFromRelations(
  relations: Array<{
    id: string;
    sourceType: string;
    sourceId: string;
    sourceName?: string;
    targetType: string;
    targetId: string;
    targetName?: string;
    relationType: string;
  }>,
  selfId: string,
): { parent: SettingHierarchyItem | null; children: SettingHierarchyItem[] } {
  const edges = relations.filter(
    (r) =>
      r.relationType === "belongs_to" && r.sourceType === "setting" && r.targetType === "setting",
  );
  const children: SettingHierarchyItem[] = [];
  let parent: SettingHierarchyItem | null = null;
  for (const r of edges) {
    const item: SettingHierarchyItem = {
      relationId: r.id,
      parentId: r.targetId,
      parentName: r.targetName,
      childId: r.sourceId,
      childName: r.sourceName,
    };
    if (r.sourceId === selfId) {
      if (parent === null) parent = item;
    } else if (r.targetId === selfId) {
      children.push(item);
    }
  }
  return { parent, children };
}

export function diffData(
  original: Record<string, unknown>,
  form: Record<string, unknown>,
): Record<string, unknown> | null {
  const changed: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(original), ...Object.keys(form)])) {
    const formVal = form[key];
    if (formVal === undefined) continue;
    const a = normalizeEmpty(original[key]);
    const b = normalizeEmpty(formVal);
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      changed[key] = formVal;
    }
  }
  return Object.keys(changed).length > 0 ? changed : null;
}

function normalizeEmpty<T>(v: T): T | null {
  if (v === undefined || v === null || v === "") return null;
  if (Array.isArray(v) && v.length === 0) return null;
  return v;
}
