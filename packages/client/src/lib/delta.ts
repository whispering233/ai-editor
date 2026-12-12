import type { DeltaChange, DeltaOp } from "@whispering233/ai-editor-shared";
import { ENTITY_TYPE_LABELS } from "@whispering233/ai-editor-shared";

export const DELTA_OP_LABEL: Record<DeltaOp, string> = {
  set: "设为",
  update: "更新",
  add: "追加",
  remove: "移除",
};

const OUTLINE_NODE_LABEL = "大纲节点";

export function targetTypeLabel(t: string): string {
  if (t === "outline_node") return OUTLINE_NODE_LABEL;
  return ENTITY_TYPE_LABELS[t as keyof typeof ENTITY_TYPE_LABELS] ?? t;
}

export function formatDeltaValue(v: unknown): string {
  if (v === null || v === undefined) return "空";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export function describeChange(c: DeltaChange): string {
  switch (c.op) {
    case "set":
      return `${c.field} = ${formatDeltaValue(c.to)}`;
    case "update":
      return `${c.field} ${formatDeltaValue(c.from)} → ${formatDeltaValue(c.to)}`;
    case "add":
      return `${c.field} +${formatDeltaValue(c.value ?? c.to)}`;
    case "remove":
      return `${c.field} -${formatDeltaValue(c.value ?? c.to)}`;
  }
}

export interface FieldDiff {
  field: string;
  from: unknown;
  to: unknown;
}

export function diffStateFields(
  original: Record<string, unknown>,
  computed: Record<string, unknown>,
): FieldDiff[] {
  const diffs: FieldDiff[] = [];
  for (const key of new Set([...Object.keys(original), ...Object.keys(computed)])) {
    const a = original[key] ?? null;
    const b = computed[key] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      diffs.push({ field: key, from: original[key], to: computed[key] });
    }
  }
  return diffs;
}
