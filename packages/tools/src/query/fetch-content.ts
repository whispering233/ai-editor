import type { ToolContext } from "../context.js";
import { MAX_FETCH_URL_CHARS, type FetchContentArgs, type FetchedPage } from "../schemas/index.js";

export async function runFetchContent(
  ctx: ToolContext,
  args: FetchContentArgs,
  signal?: AbortSignal,
): Promise<FetchedPage> {
  const port = ctx.fetchPage;
  if (port === undefined) {
    throw new Error("网页抓取未启用：服务端未注入 fetch_content 通道（工具层不做网络与凭据）");
  }
  const url = args.url.trim();
  if (url === "") {
    throw new Error("URL 不能为空");
  }
  if (url.length > MAX_FETCH_URL_CHARS) {
    throw new Error(`URL 过长：上限 ${MAX_FETCH_URL_CHARS} 字符`);
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`URL 无法解析（需要完整地址，如 https://example.com/a）：${url}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`仅支持 http/https 链接（当前协议 ${parsed.protocol.replace(":", "")}）：${url}`);
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error("URL 不得包含账号密码：请去掉 user:pass@ 部分后重试");
  }
  return port.fetchPage({ url }, signal);
}
