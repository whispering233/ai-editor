import type { FetchedPage, FetchPagePort } from "@whispering233/ai-editor-tools";
import { MISSING_SEARCH_KEY_MESSAGE, resolveSearchAuth } from "./search-config.js";
import { describeError, text, type AuthResolver } from "./search-http.js";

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

export function createDeepSeekFetch(options: DeepSeekFetchOptions = {}): FetchPagePort {
  const resolveAuth: AuthResolver = options.resolveAuth ?? (() => resolveSearchAuth());
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;

  return {
    async fetchPage(input: { url: string }, signal?: AbortSignal): Promise<FetchedPage> {
      const auth = await resolveAuth("deepseek");
      const apiKey = auth?.auth.apiKey;
      if (apiKey === undefined || apiKey.trim() === "") throw new Error(MISSING_SEARCH_KEY_MESSAGE);

      const timeout = AbortSignal.timeout(timeoutMs);
      let res: Response;
      try {
        res = await fetchImpl(FETCH_ENDPOINT, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ url: input.url }),
          signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
        });
      } catch (err) {
        if (timeout.aborted) throw new Error(`网页抓取超时（${timeoutMs} 毫秒）：DeepSeek 未在时限内响应`);
        throw new Error(`网页抓取请求失败：${describeError(err)}`);
      }

      if (!res.ok) {
        if (res.status === 401) {
          throw new Error("DeepSeek 抓取凭据无效（HTTP 401）——请检查设置 → 高级的 search.json");
        }
        if (res.status === 402) throw new Error("DeepSeek 账户余额不足（HTTP 402），网页抓取暂不可用");
        if (res.status === 403) {
          throw new Error("网页抓取被拒（HTTP 403）：上游安全策略不允许抓取该地址，换一个来源");
        }
        if (res.status === 404) {
          throw new Error("网页抓取失败（HTTP 404）：该地址取不到可提取的正文（链接可能已失效）");
        }
        if (res.status === 408) {
          throw new Error("网页抓取超时（HTTP 408）：上游未在时限内取回页面，换更轻的页面重试");
        }
        if (res.status === 413) {
          throw new Error("网页抓取失败（HTTP 413）：该页面正文过大，本次请求被上游拒绝");
        }
        if (res.status === 429) throw new Error("网页抓取被限流（HTTP 429）——请稍后再试，不要立刻重发");
        throw new Error(`网页抓取失败（HTTP ${res.status}）：DeepSeek 抓取接口返回错误`);
      }

      let body: unknown;
      try {
        body = await res.json();
      } catch (err) {
        throw new Error(`网页抓取响应无法解析：${describeError(err)}`);
      }
      return toPage(body, input.url);
    },
  };
}
