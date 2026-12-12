import { isRecord } from "@whispering233/ai-editor-shared";

export interface RuntimeParams {
  retryEnabled: boolean | undefined;
  compactionEnabled: boolean | undefined;
  httpIdleTimeoutMs: number | undefined;
}

export const HTTP_IDLE_TIMEOUT_MIN_MS = 0;

export const EMPTY_RUNTIME_PARAMS: RuntimeParams = {
  retryEnabled: undefined,
  compactionEnabled: undefined,
  httpIdleTimeoutMs: undefined,
};

export type RuntimeParamsParseResult =
  | { ok: true; params: RuntimeParams; original: Record<string, unknown> }
  | { ok: false; reason: string };

export function httpIdleTimeoutProblem(value: number): string | null {
  if (Number.isInteger(value) && value >= HTTP_IDLE_TIMEOUT_MIN_MS) return null;
  return `空闲超时必须是不小于 ${HTTP_IDLE_TIMEOUT_MIN_MS} 的整数毫秒（${HTTP_IDLE_TIMEOUT_MIN_MS} = 关闭空闲超时）`;
}

type FlagResult = { ok: true; value: boolean | undefined } | { ok: false; reason: string };

function readFlag(original: Record<string, unknown>, key: "retry" | "compaction"): FlagResult {
  const container = original[key];
  if (container === undefined) return { ok: true, value: undefined };
  if (!isRecord(container)) return { ok: false, reason: `${key} 必须是对象` };
  const enabled = container.enabled;
  if (enabled === undefined) return { ok: true, value: undefined };
  if (typeof enabled !== "boolean") return { ok: false, reason: `${key}.enabled 只能是 true / false` };
  return { ok: true, value: enabled };
}

type TimeoutResult = { ok: true; value: number | undefined } | { ok: false; reason: string };

function readHttpIdleTimeout(raw: unknown): TimeoutResult {
  if (raw === undefined) return { ok: true, value: undefined };
  if (typeof raw !== "number") {
    return {
      ok: false,
      reason: `httpIdleTimeoutMs 只能是数字毫秒（pi 也接受字符串 "disabled"，等价于 ${HTTP_IDLE_TIMEOUT_MIN_MS}）`,
    };
  }
  const problem = httpIdleTimeoutProblem(raw);
  return problem === null ? { ok: true, value: raw } : { ok: false, reason: problem };
}

export function readRuntimeParams(text: string): RuntimeParamsParseResult {
  if (text.trim() === "") return { ok: true, params: EMPTY_RUNTIME_PARAMS, original: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, reason: `不是合法 JSON（${err instanceof Error ? err.message : "解析失败"}）` };
  }
  if (!isRecord(parsed)) return { ok: false, reason: "顶层必须是 JSON 对象" };

  const retry = readFlag(parsed, "retry");
  if (!retry.ok) return retry;
  const compaction = readFlag(parsed, "compaction");
  if (!compaction.ok) return compaction;
  const httpIdleTimeoutMs = readHttpIdleTimeout(parsed.httpIdleTimeoutMs);
  if (!httpIdleTimeoutMs.ok) return httpIdleTimeoutMs;

  return {
    ok: true,
    params: {
      retryEnabled: retry.value,
      compactionEnabled: compaction.value,
      httpIdleTimeoutMs: httpIdleTimeoutMs.value,
    },
    original: parsed,
  };
}

function applyFlag(next: Record<string, unknown>, key: "retry" | "compaction", enabled: boolean | undefined): void {
  const container = isRecord(next[key]) ? { ...next[key] } : {};
  if (enabled === undefined) delete container.enabled;
  else container.enabled = enabled;
  if (Object.keys(container).length === 0) delete next[key];
  else next[key] = container;
}

export function composeSettingsText(original: Record<string, unknown>, params: RuntimeParams): string {
  const next = { ...original };
  applyFlag(next, "retry", params.retryEnabled);
  applyFlag(next, "compaction", params.compactionEnabled);
  if (params.httpIdleTimeoutMs === undefined) delete next.httpIdleTimeoutMs;
  else next.httpIdleTimeoutMs = params.httpIdleTimeoutMs;
  return JSON.stringify(next, null, 2);
}