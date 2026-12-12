import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { writeJsonAtomic } from "@whispering233/ai-editor-db";
import { BUILTIN_PROMPTS, type PromptOverrides } from "@whispering233/ai-editor-agent";
import {
  MAX_PROMPT_OVERRIDE_CHARS,
  PROMPT_KEYS_BY_KIND,
  type PromptKey,
  type WorkspaceKind,
} from "@whispering233/ai-editor-shared";
import { PROMPTS_FILE_NAME } from "@whispering233/ai-editor-shared/schemas";
import { piHomeDir } from "./pi-agent-dir.js";

const PROMPTS_FILE_VERSION = 1;

export type PromptsFileStatus = "ok" | "missing" | "invalid";

export interface PromptsConfigState {
  enabled: boolean;
  prompts: PromptOverrides;
  fileStatus: PromptsFileStatus;
  error?: string;
}

export interface PromptsConfigInput {
  enabled: boolean;
  prompts: PromptOverrides;
}

export function bookPromptsPath(root: string): string {
  return join(root, PROMPTS_FILE_NAME);
}

export function promptKeysFor(kind: WorkspaceKind): readonly PromptKey[] {
  return PROMPT_KEYS_BY_KIND[kind];
}

function ignoredState(fileStatus: PromptsFileStatus, error?: string): PromptsConfigState {
  return { enabled: true, prompts: {}, fileStatus, ...(error === undefined ? {} : { error }) };
}

function parsePromptsFile(path: string, keys: readonly PromptKey[]): PromptsConfigState {
  if (!existsSync(path)) return ignoredState("missing");

  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return ignoredState("invalid", "文件读取失败（权限或磁盘错误）");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return ignoredState("invalid", "不是合法 JSON");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return ignoredState("invalid", "顶层必须是对象");
  }

  const record = parsed as { version?: unknown; enabled?: unknown; prompts?: unknown };
  if (record.version !== undefined && record.version !== PROMPTS_FILE_VERSION) {
    return ignoredState("invalid", `不支持的 version：${String(record.version)}`);
  }
  if (record.enabled !== undefined && typeof record.enabled !== "boolean") {
    return ignoredState("invalid", "enabled 必须是布尔值");
  }
  if (
    record.prompts !== undefined &&
    (typeof record.prompts !== "object" || record.prompts === null || Array.isArray(record.prompts))
  ) {
    return ignoredState("invalid", "prompts 必须是对象");
  }

  const rawPrompts = (record.prompts ?? {}) as Record<string, unknown>;
  const prompts: PromptOverrides = {};
  for (const key of keys) {
    const value = rawPrompts[key];
    if (value === undefined) continue;
    if (typeof value !== "string") return ignoredState("invalid", `prompts.${key} 必须是字符串`);
    if (value.trim() === "") continue;
    prompts[key] = value;
  }

  return { enabled: record.enabled ?? true, prompts, fileStatus: "ok" };
}

export function readBookPrompts(root: string, kind: WorkspaceKind): PromptsConfigState {
  return parsePromptsFile(bookPromptsPath(root), promptKeysFor(kind));
}

export function normalizePrompts(input: PromptsConfigInput, keys: readonly PromptKey[]): PromptsConfigInput {
  const prompts: PromptOverrides = {};
  for (const key of keys) {
    const value = input.prompts[key]?.trim();
    if (value === undefined || value === "") continue;
    if (value.length > MAX_PROMPT_OVERRIDE_CHARS) {
      throw new RangeError(`提示词「${key}」超过 ${MAX_PROMPT_OVERRIDE_CHARS} 字符上限`);
    }
    if (value === BUILTIN_PROMPTS[key]) continue;
    prompts[key] = value;
  }
  return { enabled: input.enabled, prompts };
}

export function writeBookPrompts(
  root: string,
  input: PromptsConfigInput,
  kind: WorkspaceKind,
): PromptsConfigState {
  const keys = promptKeysFor(kind);
  const normalized = normalizePrompts(input, keys);
  const path = bookPromptsPath(root);
  if (Object.keys(normalized.prompts).length === 0) {
    try {
      unlinkSync(path);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    return ignoredState("missing");
  }
  const payload = { version: PROMPTS_FILE_VERSION, enabled: normalized.enabled, prompts: normalized.prompts };
  writeJsonAtomic(path, payload);
  return parsePromptsFile(path, keys);
}

export function readBookPromptOverrides(root: string, kind: WorkspaceKind): PromptOverrides {
  const state = readBookPrompts(root, kind);
  return state.enabled ? state.prompts : {};
}

export function readLegacyPrompts(
  kind: WorkspaceKind,
  path: string = join(piHomeDir(), PROMPTS_FILE_NAME),
): PromptOverrides {
  const state = parsePromptsFile(path, promptKeysFor(kind));
  const prompts: PromptOverrides = {};
  for (const key of promptKeysFor(kind)) {
    const value = state.prompts[key]?.trim();
    if (value === undefined || value === "") continue;
    if (value === BUILTIN_PROMPTS[key]) continue;
    prompts[key] = value;
  }
  return prompts;
}
