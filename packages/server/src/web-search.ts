import type { WebSearchHit, WebSearchPort, WebSearchRequest } from "@whispering233/ai-editor-tools";
import { MISSING_SEARCH_KEY_MESSAGE, resolveSearchAuth } from "./search-config.js";
import { describeError, text, type AuthResolver } from "./search-http.js";

export const SEARCH_TIMEOUT_MS = 20_000;

const SEARCH_ENDPOINT = "https://api.deepseek.com/v1/tools/search";

export interface DeepSeekWebSearchOptions {
  resolveAuth?: AuthResolver;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function authorityText(value: unknown): string | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? String(value) : text(value);
}

function readItems(body: unknown): Record<string, unknown>[] {
  const raw = Array.isArray(body)
    ? body
    : ((body as { results?: unknown; search_results?: unknown } | null)?.results ??
      (body as { search_results?: unknown } | null)?.search_results);
  return Array.isArray(raw) ? (raw.filter((item) => typeof item === "object" && item !== null) as Record<string, unknown>[]) : [];
}

function toHit(item: Record<string, unknown>): WebSearchHit | null {
  const url = text(item.url);
  if (url === undefined) return null;
  return {
    title: text(item.title) ?? url,
    url,
    summary: text(item.summary) ?? text(item.content),
    snippet: text(item.snippet),
    date: text(item.date),
    authority: authorityText(item.authority),
  };
}

export function createDeepSeekWebSearch(options: DeepSeekWebSearchOptions = {}): WebSearchPort {
  const resolveAuth: AuthResolver = options.resolveAuth ?? (() => resolveSearchAuth());
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? SEARCH_TIMEOUT_MS;

  return {
    async search(input: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchHit[]> {
      const auth = await resolveAuth("deepseek");
      const apiKey = auth?.auth.apiKey;
      if (apiKey === undefined || apiKey.trim() === "") throw new Error(MISSING_SEARCH_KEY_MESSAGE);

      const timeout = AbortSignal.timeout(timeoutMs);
      let res: Response;
      try {
        res = await fetchImpl(SEARCH_ENDPOINT, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ query: input.query, count: input.count, need_content: false }),
          signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
        });
      } catch (err) {
        if (timeout.aborted) throw new Error(`联网检索超时（${timeoutMs} 毫秒）：DeepSeek 未在时限内响应`);
        throw new Error(`联网检索请求失败：${describeError(err)}`);
      }

      if (!res.ok) {
        if (res.status === 401) {
          throw new Error("DeepSeek 搜索凭据无效（HTTP 401）——请检查设置 → 高级的 search.json");
        }
        if (res.status === 402) throw new Error("DeepSeek 账户余额不足（HTTP 402），联网检索暂不可用");
        if (res.status === 429) throw new Error("联网检索被限流（HTTP 429）——请稍后再试，不要立刻重发");
        throw new Error(`联网检索失败（HTTP ${res.status}）：DeepSeek 搜索接口返回错误`);
      }

      let body: unknown;
      try {
        body = await res.json();
      } catch (err) {
        throw new Error(`联网检索响应无法解析：${describeError(err)}`);
      }
      return readItems(body)
        .map(toHit)
        .filter((hit): hit is WebSearchHit => hit !== null);
    },
  };
}
