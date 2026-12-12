import { cloneAbilityPanel, MAX_ENTITY_LIST_LIMIT, type AbilityPanelNode } from "@whispering233/ai-editor-shared";
import { ApiError, CLIENT_NETWORK_ERROR } from "./api";
import {
  CHARACTER_BASICS_DATA_KEYS,
  CHARACTER_MUTABLE_DATA_KEYS,
  validateCharacterBasics,
} from "./character-detail";
import { PANEL_TEMPLATES } from "./panel-tree";

export interface CharacterCreateErrors {
  name: string | null;
  role: string | null;
  description: string | null;
}

export function validateCharacterCreate(input: {
  name: unknown;
  role: unknown;
  description: unknown;
}): CharacterCreateErrors {
  const basics = validateCharacterBasics({ name: input.name, description: input.description });
  const role = typeof input.role === "string" ? input.role.trim() : "";
  return {
    name: basics.name,
    role: role === "" ? "角色定位不能为空" : null,
    description: basics.description,
  };
}

export function hasCharacterCreateErrors(errors: CharacterCreateErrors): boolean {
  return errors.name !== null || errors.role !== null || errors.description !== null;
}

export function normalizeCharacterName(name: string): string {
  return name.trim().toLowerCase();
}

export function findDuplicateCharacterName(
  items: readonly { name: string }[],
  name: string,
): string | null {
  const target = normalizeCharacterName(name);
  if (target === "") return null;
  const hit = items.find((item) => normalizeCharacterName(item.name) === target);
  return hit?.name ?? null;
}

export function pruneCharacterFormValues(
  values: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const value = values[key];
    if (value === undefined || value === null) continue;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed !== "") out[key] = trimmed;
      continue;
    }
    if (typeof value === "number") {
      if (Number.isFinite(value)) out[key] = value;
      continue;
    }
    if (Array.isArray(value)) {
      const list = value
        .filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "")
        .map((entry) => entry.trim());
      if (list.length > 0) out[key] = list;
      continue;
    }
    out[key] = value;
  }
  return out;
}

export function buildCharacterCreatePayload(input: {
  name: string;
  basics: Record<string, unknown>;
  mutable: Record<string, unknown>;
  panel: readonly AbilityPanelNode[];
}): { name: string; data: Record<string, unknown> } {
  const data: Record<string, unknown> = {
    ...pruneCharacterFormValues(input.basics, CHARACTER_BASICS_DATA_KEYS),
    ...pruneCharacterFormValues(input.mutable, CHARACTER_MUTABLE_DATA_KEYS),
  };
  if (input.panel.length > 0) data.ability_panel = cloneAbilityPanel(input.panel);
  return { name: input.name.trim(), data };
}

export type PanelChoiceMode = "blank" | "template" | "copy";
export interface PanelChoice {
  mode: PanelChoiceMode;
  templateId: string;
  sourceId: string;
}

export const PANEL_MODE_OPTIONS: readonly { value: PanelChoiceMode; label: string }[] = [
  { value: "blank", label: "空白面板" },
  { value: "template", label: "内置模板" },
  { value: "copy", label: "从已有角色复制" },
];

export const DEFAULT_PANEL_CHOICE: PanelChoice = { mode: "blank", templateId: "", sourceId: "" };

export const CHARACTER_CANDIDATE_LIMIT = MAX_ENTITY_LIST_LIMIT;

export function panelFromTemplate(templateId: string): AbilityPanelNode[] {
  const template = PANEL_TEMPLATES.find((item) => item.id === templateId);
  return template === undefined ? [] : cloneAbilityPanel(template.panel);
}

export function panelFromCharacterData(
  data: Record<string, unknown> | null | undefined,
): AbilityPanelNode[] {
  return cloneAbilityPanel(data?.ability_panel);
}

export function panelNodeCount(panel: readonly AbilityPanelNode[]): number {
  let count = 0;
  const walk = (nodes: readonly AbilityPanelNode[]): void => {
    for (const node of nodes) {
      count += 1;
      if (Array.isArray(node.children)) walk(node.children);
    }
  };
  walk(panel);
  return count;
}

export interface CharacterCreateSubmitDeps {
  createEntity: (
    type: "character",
    payload: { name: string; data: Record<string, unknown> },
  ) => Promise<{ id: string }>;
  onSubmittingStart?: () => void;
  onSubmittingEnd?: () => void;
}

export type CharacterCreateSubmitResult =
  | { kind: "invalid"; errors: CharacterCreateErrors }
  | { kind: "created"; id: string }
  | { kind: "failed"; message: string };

export async function submitCharacterCreate(
  form: { name: string; values: Record<string, unknown>; panel: readonly AbilityPanelNode[] },
  deps: CharacterCreateSubmitDeps,
): Promise<CharacterCreateSubmitResult> {
  const errors = validateCharacterCreate({
    name: form.name,
    role: form.values.role,
    description: form.values.description,
  });
  if (hasCharacterCreateErrors(errors)) return { kind: "invalid", errors };
  deps.onSubmittingStart?.();
  try {
    const payload = buildCharacterCreatePayload({
      name: form.name,
      basics: { role: form.values.role, description: form.values.description },
      mutable: form.values,
      panel: form.panel,
    });
    const res = await deps.createEntity("character", payload);
    return { kind: "created", id: res.id };
  } catch (err) {
    if (err instanceof ApiError) {
      return {
        kind: "failed",
        message: err.code === CLIENT_NETWORK_ERROR ? "无法连接服务，请重试" : err.message,
      };
    }
    return { kind: "failed", message: "创建失败，请重试" };
  } finally {
    deps.onSubmittingEnd?.();
  }
}
