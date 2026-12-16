import type { AuthResult } from "@earendil-works/pi-ai";
import { MISSING_SEARCH_KEY_MESSAGE, resolveSearchAuth } from "./search-config.js";

export type AuthResolver = (providerId: string) => Promise<AuthResult | undefined>;

export function describeError(err: unknown): string {
  if (err instanceof Error) {
    const code = (err as { cause?: { code?: unknown } }).cause?.code;
    return typeof code === "string" && code !== "" ? `${err.message}（${code}）` : err.message;
  }
  return String(err);
}

export function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

export async function requireSearchApiKey(resolveAuth: AuthResolver = () => resolveSearchAuth()): Promise<string> {
  const auth = await resolveAuth("deepseek");
  const apiKey = auth?.auth.apiKey;
  if (apiKey === undefined || apiKey.trim() === "") throw new Error(MISSING_SEARCH_KEY_MESSAGE);
  return apiKey;
}

export interface JsonPostOptions {
  apiKey: string;
  fetchImpl: typeof fetch;
  timeoutMs: number;
  label: string;
  statusMessage: (status: number) => string;
  signal?: AbortSignal | undefined;
}

export async function postJson(endpoint: string, payload: unknown, options: JsonPostOptions): Promise<unknown> {
  const { apiKey, fetchImpl, timeoutMs, signal, label } = options;
  const timeout = AbortSignal.timeout(timeoutMs);
  let res: Response;
  try {
    res = await fetchImpl(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
    });
  } catch (err) {
    if (timeout.aborted) throw new Error(`${label}超时（${timeoutMs} 毫秒）：DeepSeek 未在时限内响应`);
    throw new Error(`${label}请求失败：${describeError(err)}`);
  }
  if (!res.ok) throw new Error(options.statusMessage(res.status));
  try {
    return await res.json();
  } catch (err) {
    throw new Error(`${label}响应无法解析：${describeError(err)}`);
  }
}
