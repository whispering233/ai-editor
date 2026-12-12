export type SearchKeyParseResult = { ok: true; apiKey: string } | { ok: false; reason: string };

export function parseSearchKey(text: string): SearchKeyParseResult {
  if (text.trim() === "") return { ok: true, apiKey: "" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, reason: `不是合法 JSON（${err instanceof Error ? err.message : "解析失败"}）` };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "顶层必须是 JSON 对象" };
  }
  const apiKey = (parsed as { apiKey?: unknown }).apiKey;
  if (apiKey === undefined) return { ok: true, apiKey: "" };
  if (typeof apiKey !== "string") return { ok: false, reason: "apiKey 必须是字符串" };
  return { ok: true, apiKey };
}

export function composeSearchConfigText(apiKey: string): string {
  return JSON.stringify({ apiKey: apiKey.trim() }, null, 2);
}