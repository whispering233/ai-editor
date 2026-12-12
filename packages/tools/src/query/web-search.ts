import type { ToolContext } from "../context.js";
import {
  DEFAULT_SEARCH_RESULT_COUNT,
  MAX_SEARCH_SUMMARY_CHARS,
  type WebSearchArgs,
  type WebSearchHit,
} from "../schemas/index.js";

function nonEmpty(value: string | undefined): string | undefined {
  return value !== undefined && value.trim() !== "" ? value : undefined;
}

function capSummary(summary: string): { summary: string; truncated?: true } {
  if (summary.length <= MAX_SEARCH_SUMMARY_CHARS) return { summary };
  return { summary: summary.slice(0, MAX_SEARCH_SUMMARY_CHARS - 1) + "…", truncated: true };
}

function projectHit(hit: WebSearchHit): WebSearchHit {
  const projected: WebSearchHit = { title: hit.title, url: hit.url };
  const rawSummary = nonEmpty(hit.summary) ?? nonEmpty(hit.snippet);
  if (rawSummary !== undefined) {
    const capped = capSummary(rawSummary);
    projected.summary = capped.summary;
    if (capped.truncated === true) projected.truncated = true;
  }
  const date = nonEmpty(hit.date);
  if (date !== undefined) projected.date = date;
  const authority = nonEmpty(hit.authority);
  if (authority !== undefined) projected.authority = authority;
  return projected;
}

export async function runWebSearch(
  ctx: ToolContext,
  args: WebSearchArgs,
  signal?: AbortSignal,
): Promise<WebSearchHit[]> {
  const port = ctx.webSearch;
  if (port === undefined) {
    throw new Error("联网检索未启用：服务端未注入 web_search 通道（工具层不做网络与凭据）");
  }
  const query = args.query.trim();
  if (query === "") {
    throw new Error("检索语句不能为空：query 全为空白");
  }
  const hits = await port.search({ query, count: args.count ?? DEFAULT_SEARCH_RESULT_COUNT }, signal);
  return hits.map(projectHit);
}
