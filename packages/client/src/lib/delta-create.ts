import type { DeltaChange, DeltaOp, EntityType } from "@whispering233/ai-editor-shared";
import {
  ENTITY_TYPES,
  IMMUTABLE_FIELDS,
  SET_ONLY_FIELDS,
  abilityPanelFieldPath,
  coerceAbilityValue,
  panelLeafPaths,
} from "@whispering233/ai-editor-shared";
import type { ENTITY_DATA_SCHEMAS } from "@whispering233/ai-editor-shared/schemas";
import { detailFieldsForType } from "./entity-detail";
import { targetTypeLabel } from "./delta";

export const DELTA_TARGET_TYPE_OPTIONS: ReadonlyArray<{ value: string; label: string }> =
  ENTITY_TYPES.filter(
    (t) => t !== "event" && t !== "timepoint" && t !== "reference",
  ).map((t) => ({
    value: t,
    label: targetTypeLabel(t),
  }));

type EntityDataKey<T extends keyof typeof ENTITY_DATA_SCHEMAS> =
  keyof (typeof ENTITY_DATA_SCHEMAS)[T]["shape"];

const ENTITY_DATA_KEYS = {
  character: [
    "role",
    "description",
    "alias",
    "gender",
    "age",
    "race",
    "personality",
    "motivation",
    "ability_panel",
    "custom_fields",
  ] as const satisfies readonly EntityDataKey<"character">[],
  setting: [
    "description",
    "tags",
    "rules",
    "custom_fields",
  ] as const satisfies readonly EntityDataKey<"setting">[],
  location: [
    "type",
    "parent_id",
    "description",
    "custom_fields",
  ] as const satisfies readonly EntityDataKey<"location">[],
  hook: [
    "status",
    "category",
    "expected_payoff",
    "payoff_timing",
    "half_life",
    "is_core",
    "notes",
    "expected_resolve_node_id",
  ] as const satisfies readonly EntityDataKey<"hook">[],
} as const;

const ENTITY_FIELD_LABELS: Record<string, Record<string, string>> = {
  character: labelsOf("character"),
  setting: labelsOf("setting"),
  location: labelsOf("location"),
  hook: labelsOf("hook"),
};

function labelsOf(t: EntityType): Record<string, string> {
  return Object.fromEntries(detailFieldsForType(t).map((f) => [f.key, f.label]));
}

const ARRAY_FIELDS: Record<string, readonly string[]> = {
  character: ["personality"],
  setting: ["tags", "rules"],
};

const NUMERIC_FIELDS: Record<string, readonly string[]> = {
  character: ["age"],
  hook: ["half_life"],
};

export function isSetOnlyField(scope: string, key: string): boolean {
  return (SET_ONLY_FIELDS[scope] ?? []).includes(key);
}

export function isArrayField(scope: string, key: string): boolean {
  return (ARRAY_FIELDS[scope] ?? []).includes(key);
}

export function isNumericField(scope: string, key: string): boolean {
  return (NUMERIC_FIELDS[scope] ?? []).includes(key);
}

export interface DeltaFieldOption {
  key: string;
  label: string;
  array: boolean;
  numeric?: boolean;
  panelLeaf?: boolean;
}

const NON_DELTA_FIELDS: readonly string[] = ["custom_fields", "ability_panel"];

export function entityDeltaFieldOptions(type: string, panel?: unknown): DeltaFieldOption[] {
  const keys = (ENTITY_DATA_KEYS as Record<string, readonly string[]>)[type] ?? [];
  const immutable = IMMUTABLE_FIELDS[type] ?? [];
  const base = keys
    .filter((k) => !NON_DELTA_FIELDS.includes(k) && !immutable.includes(k))
    .map((k) => ({
      key: k,
      label: ENTITY_FIELD_LABELS[type]?.[k] ?? k,
      array: isArrayField(type, k),
    }));
  if (type !== "character" || panel === undefined) return base;
  const leaves = panelLeafPaths(panel).map((leaf) => ({
    key: abilityPanelFieldPath(leaf),
    label: leaf.path,
    array: false,
    numeric: typeof leaf.value === "number",
    panelLeaf: true,
  }));
  return [...base, ...leaves];
}

export function deltaFieldCurrentValue(
  type: string,
  field: string,
  data: Record<string, unknown> | null | undefined,
): unknown {
  if (type === "character" && field.startsWith("ability_panel.")) {
    const leaf = panelLeafPaths(data?.ability_panel).find((l) => abilityPanelFieldPath(l) === field);
    return leaf?.value;
  }
  return data?.[field];
}

export function resolvableFromValue(v: unknown): string | number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v === "string" || typeof v === "number") return v;
  return undefined;
}

export function inferOpOptions(args: { array: boolean; currentValue: unknown; setOnly?: boolean }): {
  options: DeltaOp[];
  default: DeltaOp;
} {
  if (args.setOnly === true) return { options: ["set"], default: "set" };
  if (args.array) return { options: ["add", "remove"], default: "add" };
  return resolvableFromValue(args.currentValue) !== undefined
    ? { options: ["update", "set"], default: "update" }
    : { options: ["set"], default: "set" };
}

export interface BuildDeltaChangeArgs {
  field: string;
  op: DeltaOp;
  rawValue: string;
  numeric: boolean;
  currentValue: unknown;
  panelLeaf?: boolean;
}

export type BuildDeltaChangeResult = { change: DeltaChange } | { error: string };

export function buildDeltaChange(args: BuildDeltaChangeArgs): BuildDeltaChangeResult {
  const v = args.rawValue.trim();
  if (v === "") return { error: "请填写值" };
  const num = Number(v);
  const parsed: string | number = args.panelLeaf
    ? (coerceAbilityValue(v) ?? v)
    : args.numeric && !Number.isNaN(num)
      ? num
      : v;
  switch (args.op) {
    case "add":
      return { change: { field: args.field, op: "add", value: parsed } };
    case "remove":
      return { change: { field: args.field, op: "remove", value: parsed } };
    case "set":
      return { change: { field: args.field, op: "set", to: parsed } };
    case "update": {
      const from = resolvableFromValue(args.currentValue);
      if (from === undefined) {
        return { error: "无法确定旧值（当前数据无此字段或类型不可表达），请改用「设为」" };
      }
      return { change: { field: args.field, op: "update", from, to: parsed } };
    }
  }
}
