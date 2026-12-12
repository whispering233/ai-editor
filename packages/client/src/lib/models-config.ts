import { countJsoncLosses, isRecord, parseJsonc } from "@whispering233/ai-editor-shared";

export interface CustomModelRowForm {
  id: string;
  name: string;
  contextWindow: string;
  maxTokens: string;
  reasoning: boolean;
  extra: Record<string, unknown>;
}

export interface CustomProviderForm {
  id: string;
  name: string;
  baseUrl: string;
  api: string;
  authHeader: boolean;
  apiKey: string;
  models: CustomModelRowForm[];
  extra: Record<string, unknown>;
}

export type ReadProvidersResult =
  | { ok: true; original: Record<string, unknown>; providers: CustomProviderForm[] }
  | { ok: false; reason: string };

const PROVIDER_FORM_KEYS = ["name", "baseUrl", "api", "authHeader", "apiKey", "models"] as const;

const MODEL_FORM_KEYS = ["id", "name", "contextWindow", "maxTokens", "reasoning"] as const;

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function numberTextOf(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) ? String(value) : "";
}

function restOf(source: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (!keys.includes(key)) rest[key] = value;
  }
  return rest;
}

function modelRowOf(raw: Record<string, unknown>): CustomModelRowForm {
  return {
    id: textOf(raw.id),
    name: textOf(raw.name),
    contextWindow: numberTextOf(raw.contextWindow),
    maxTokens: numberTextOf(raw.maxTokens),
    reasoning: raw.reasoning === true,
    extra: restOf(raw, MODEL_FORM_KEYS),
  };
}

type ProviderFormResult = { ok: true; provider: CustomProviderForm } | { ok: false; reason: string };

function providerFormOf(id: string, raw: Record<string, unknown>): ProviderFormResult {
  const rawModels = raw.models;
  if (rawModels !== undefined && !Array.isArray(rawModels)) {
    return { ok: false, reason: `provider「${id}」的 models 必须是数组` };
  }
  const models: CustomModelRowForm[] = [];
  for (const entry of rawModels ?? []) {
    if (!isRecord(entry)) return { ok: false, reason: `provider「${id}」的模型行必须是 JSON 对象` };
    models.push(modelRowOf(entry));
  }
  return {
    ok: true,
    provider: {
      id,
      name: textOf(raw.name),
      baseUrl: textOf(raw.baseUrl),
      api: textOf(raw.api),
      authHeader: raw.authHeader === true,
      apiKey: textOf(raw.apiKey),
      models,
      extra: restOf(raw, PROVIDER_FORM_KEYS),
    },
  };
}

export function readCustomProviders(text: string): ReadProvidersResult {
  if (text.trim() === "") return { ok: true, original: {}, providers: [] };
  const parsed = parseJsonc(text);
  if (!parsed.ok) return { ok: false, reason: `不是合法 JSON（${parsed.reason}）` };
  if (!isRecord(parsed.value)) return { ok: false, reason: "顶层必须是 JSON 对象" };
  const original = parsed.value;
  const rawProviders = original.providers;
  if (rawProviders === undefined) return { ok: true, original, providers: [] };
  if (!isRecord(rawProviders)) return { ok: false, reason: "providers 必须是 JSON 对象" };
  const providers: CustomProviderForm[] = [];
  for (const [id, entry] of Object.entries(rawProviders)) {
    if (!isRecord(entry)) return { ok: false, reason: `provider「${id}」必须是 JSON 对象` };
    const one = providerFormOf(id, entry);
    if (!one.ok) return one;
    providers.push(one.provider);
  }
  return { ok: true, original, providers };
}

function setOptionalText(target: Record<string, unknown>, key: string, value: string): void {
  const trimmed = value.trim();
  if (trimmed === "") delete target[key];
  else target[key] = trimmed;
}

function setOptionalNumber(target: Record<string, unknown>, key: string, value: string): void {
  const text = value.trim();
  if (text === "") delete target[key];
  else target[key] = Number(text);
}

function modelEntryOf(row: CustomModelRowForm): Record<string, unknown> {
  const entry: Record<string, unknown> = { ...row.extra, id: row.id.trim() };
  setOptionalText(entry, "name", row.name);
  setOptionalNumber(entry, "contextWindow", row.contextWindow);
  setOptionalNumber(entry, "maxTokens", row.maxTokens);
  if (row.reasoning) entry.reasoning = true;
  return entry;
}

function providerEntryOf(provider: CustomProviderForm): Record<string, unknown> {
  const entry: Record<string, unknown> = { ...provider.extra };
  setOptionalText(entry, "name", provider.name);
  setOptionalText(entry, "baseUrl", provider.baseUrl);
  setOptionalText(entry, "api", provider.api);
  setOptionalText(entry, "apiKey", provider.apiKey);
  if (provider.authHeader) entry.authHeader = true;
  if (provider.models.length > 0) entry.models = provider.models.map(modelEntryOf);
  return entry;
}

export function composeModelsText(
  original: Record<string, unknown>,
  providers: readonly CustomProviderForm[],
): string {
  const entries: Record<string, unknown> = {};
  for (const provider of providers) entries[provider.id.trim()] = providerEntryOf(provider);
  return JSON.stringify({ ...original, providers: entries }, null, 2);
}

export function commentsLostOnSave(text: string): number {
  return countJsoncLosses(text);
}

export interface ModelRowErrors {
  id: string | null;
  contextWindow: string | null;
  maxTokens: string | null;
}

export interface ProviderFormErrors {
  id: string | null;
  models: ModelRowErrors[];
}

function positiveIntError(value: string): string | null {
  const text = value.trim();
  if (text === "") return null;
  if (!/^\d+$/.test(text) || Number(text) <= 0) return "填正整数或留空";
  return null;
}

export function validateProviderForm(
  form: CustomProviderForm,
  takenIds: readonly string[] = [],
): ProviderFormErrors {
  const id = form.id.trim();
  const idError =
    id === "" ? "必填" : takenIds.includes(id) ? "该 id 已存在（改名 = 删旧建新）" : null;
  const seen = new Set<string>();
  const models = form.models.map((row) => {
    const modelId = row.id.trim();
    let modelIdError: string | null = null;
    if (modelId === "") modelIdError = "必填";
    else if (seen.has(modelId)) modelIdError = "模型 id 重复";
    seen.add(modelId);
    return {
      id: modelIdError,
      contextWindow: positiveIntError(row.contextWindow),
      maxTokens: positiveIntError(row.maxTokens),
    };
  });
  return { id: idError, models };
}

export function hasProviderErrors(errors: ProviderFormErrors): boolean {
  if (errors.id !== null) return true;
  return errors.models.some((row) => row.id !== null || row.contextWindow !== null || row.maxTokens !== null);
}

export function emptyProviderForm(): CustomProviderForm {
  return {
    id: "",
    name: "",
    baseUrl: "",
    api: "",
    authHeader: false,
    apiKey: "",
    models: [],
    extra: {},
  };
}