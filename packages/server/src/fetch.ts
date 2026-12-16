import type { FetchedPage, FetchPagePort } from "@whispering233/ai-editor-tools";
import { resolveSearchAuth } from "./search-config.js";
import { postJson, requireSearchApiKey, text, type AuthResolver } from "./search-http.js";

export const FETCH_TIMEOUT_MS = 30_000;

const FETCH_ENDPOINT = "https://api.deepseek.com/v1/tools/fetch";

export interface DeepSeekFetchOptions {
  resolveAuth?: AuthResolver;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function toPage(body: unknown, requestedUrl: string): FetchedPage {
  const record = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const content = text(record.content);
  if (content === undefined) {
    throw new Error("网页抓取失败：上游未返回可提取的正文（该页面可能不允许抓取，或正文为空）");
  }
  const url = text(record.url) ?? requestedUrl;
  return { title: text(record.title) ?? url, url, content };
}

function fetchStatusMessage(status: number): string {
  switch (status) {
    case 401:
      return "DeepSeek 抓取凭据无效（HTTP 401）——请检查设置 → 高级的 search.json";
    case 402:
      return "DeepSeek 账户余额不足（HTTP 402），网页抓取暂不可用";
    case 403:
      return "网页抓取被拒（HTTP 403）：上游安全策略不允许抓取该地址，换一个来源";
    case 404:
      return "网页抓取失败（HTTP 404）：该地址取不到可提取的正文（链接可能已失效）";
    case 408:
      return "网页抓取超时（HTTP 408）：上游未在时限内取回页面，换更轻的页面重试";
    case 413:
      return "网页抓取失败（HTTP 413）：该页面正文过大，本次请求被上游拒绝";
    case 429:
      return "网页抓取被限流（HTTP 429）——请稍后再试，不要立刻重发";
    default:
      return `网页抓取失败（HTTP ${status}）：DeepSeek 抓取接口返回错误`;
  }
}

export function createDeepSeekFetch(options: DeepSeekFetchOptions = {}): FetchPagePort {
  const resolveAuth: AuthResolver = options.resolveAuth ?? (() => resolveSearchAuth());
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;

  return {
    async fetchPage(input: { url: string }, signal?: AbortSignal): Promise<FetchedPage> {
      const apiKey = await requireSearchApiKey(resolveAuth);
      const body = await postJson(FETCH_ENDPOINT, { url: input.url }, {
        apiKey,
        fetchImpl,
        timeoutMs,
        label: "网页抓取",
        statusMessage: fetchStatusMessage,
        signal,
      });
      return toPage(body, input.url);
    },
  };
}
