import type { WebSearchHit, WebSearchPort, WebSearchRequest } from "@whispering233/ai-editor-tools";
import { resolveSearchAuth } from "./search-config.js";
import { postJson, requireSearchApiKey, text, type AuthResolver } from "./search-http.js";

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

function searchStatusMessage(status: number): string {
  if (status === 401) return "DeepSeek 搜索凭据无效（HTTP 401）——请检查设置 → 高级的 search.json";
  if (status === 402) return "DeepSeek 账户余额不足（HTTP 402），联网检索暂不可用";
  if (status === 429) return "联网检索被限流（HTTP 429）——请稍后再试，不要立刻重发";
  return `联网检索失败（HTTP ${status}）：DeepSeek 搜索接口返回错误`;
}

export function createDeepSeekWebSearch(options: DeepSeekWebSearchOptions = {}): WebSearchPort {
  const resolveAuth: AuthResolver = options.resolveAuth ?? (() => resolveSearchAuth());
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? SEARCH_TIMEOUT_MS;

  return {
    async search(input: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchHit[]> {
      const apiKey = await requireSearchApiKey(resolveAuth);
      const body = await postJson(SEARCH_ENDPOINT, { query: input.query, count: input.count, need_content: false }, {
        apiKey,
        fetchImpl,
        timeoutMs,
        label: "联网检索",
        statusMessage: searchStatusMessage,
        signal,
      });
      return readItems(body)
        .map(toHit)
        .filter((hit): hit is WebSearchHit => hit !== null);
    },
  };
}
