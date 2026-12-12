import { IMMUTABLE_FIELDS } from "@whispering233/ai-editor-shared";
import type { ENTITY_DATA_SCHEMAS } from "@whispering233/ai-editor-shared/schemas";
import { detailFieldsForType, type DetailFieldConfig } from "./entity-detail";

type EntityDataKey<T extends keyof typeof ENTITY_DATA_SCHEMAS> =
  keyof (typeof ENTITY_DATA_SCHEMAS)[T]["shape"];

export type CharacterViewTab = "initial" | "current" | "relations" | "other" | "mentions";

export const CHARACTER_BASICS_DATA_KEYS: readonly string[] = IMMUTABLE_FIELDS.character;

export const CHARACTER_MUTABLE_DATA_KEYS = [
  "alias",
  "gender",
  "age",
  "race",
  "motivation",
  "personality",
] as const satisfies readonly EntityDataKey<"character">[];

export const CHARACTER_DETAIL_FIELD_KEYS = [
  "role",
  "priority",
  "alias",
  "gender",
  "age",
  "race",
  "description",
  "personality",
  "motivation",
] as const satisfies readonly EntityDataKey<"character">[];

type RenderedCharacterDataKeys =
  | (typeof CHARACTER_DETAIL_FIELD_KEYS)[number]
  | "ability_panel"
  | "custom_fields";
type MissingCharacterDataKeys = Exclude<EntityDataKey<"character">, RenderedCharacterDataKeys>;
const _characterDataKeysExhaustive: MissingCharacterDataKeys extends never ? true : false = true;
void _characterDataKeysExhaustive;

export function characterFieldsByKeys(keys: readonly string[]): DetailFieldConfig[] {
  const all = detailFieldsForType("character");
  return keys.map((key) => {
    const field = all.find((f) => f.key === key);
    if (field === undefined) throw new Error(`人物字段配置缺失: ${key}`);
    return field;
  });
}

export function characterDetailFields(): DetailFieldConfig[] {
  return characterFieldsByKeys(CHARACTER_DETAIL_FIELD_KEYS);
}

export function isSingleLineField(field: DetailFieldConfig): boolean {
  return field.control === "text" || field.control === "number" || field.control === "select";
}

export interface CharacterBasicsErrors {
  name: string | null;
  description: string | null;
}

export function validateCharacterBasics(input: {
  name: unknown;
  description: unknown;
}): CharacterBasicsErrors {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  return {
    name: name === "" ? "姓名不能为空" : null,
    description: description === "" ? "描述不能为空" : null,
  };
}

export function hasCharacterBasicsErrors(errors: CharacterBasicsErrors): boolean {
  return errors.name !== null || errors.description !== null;
}

export function isEmptyTextField(raw: unknown): boolean {
  return typeof raw !== "string" || raw.trim() === "";
}

export const DESCRIPTION_EMPTY_HINT = "描述为空，保存前需填写";

export const OUTLINE_LOADING_TEXT = "大纲加载中…";

export interface CharacterTabState {
  tab: CharacterViewTab;
  positionState: CharacterPositionState;
}

export function resolveDefaultTab(currentPosition: string | null | undefined): CharacterViewTab {
  return typeof currentPosition === "string" && currentPosition.trim() !== ""
    ? "current"
    : "initial";
}

export type CharacterPositionState = "pending" | "unset" | "invalid" | "ok";

export function resolvePositionState(input: {
  configLoaded: boolean;
  currentPosition: string | null | undefined;
  outlineLoaded: boolean;
  nodeIds: readonly string[];
}): CharacterPositionState {
  if (!input.configLoaded) return "pending";
  if (resolveDefaultTab(input.currentPosition) === "initial") return "unset";
  if (!input.outlineLoaded) return "ok";
  return input.nodeIds.includes(input.currentPosition as string) ? "ok" : "invalid";
}

export function resolveTabState(input: {
  configLoaded: boolean;
  currentPosition: string | null | undefined;
  outlineLoaded: boolean;
  nodeIds: readonly string[];
}): CharacterTabState {
  const positionState = resolvePositionState(input);
  return { tab: positionState === "ok" ? "current" : "initial", positionState };
}

export function resolveCurrentAtNode(
  currentPosition: string | null | undefined,
  nodeIds: readonly string[],
): string {
  if (typeof currentPosition !== "string" || currentPosition.trim() === "") return "";
  return nodeIds.includes(currentPosition) ? currentPosition : "";
}

export const READONLY_JSON_MAX_LENGTH = 120;

export const READONLY_FALLBACK_TEXT = "—";

function isScalarForReadOnly(raw: unknown): boolean {
  return typeof raw !== "object" && typeof raw !== "function" && typeof raw !== "symbol";
}

export function readOnlyFieldValue(raw: unknown): string {
  if (raw === undefined || raw === null) return "";
  if (Array.isArray(raw)) {
    if (raw.length === 0) return "";
    if (raw.every(isScalarForReadOnly)) return raw.map((x) => String(x)).join("、");
  } else if (typeof raw !== "object") {
    return String(raw);
  }
  try {
    const json = JSON.stringify(raw);
    if (json === undefined) return READONLY_FALLBACK_TEXT;
    return json.length > READONLY_JSON_MAX_LENGTH
      ? `${json.slice(0, READONLY_JSON_MAX_LENGTH)}…`
      : json;
  } catch {
    return READONLY_FALLBACK_TEXT;
  }
}
