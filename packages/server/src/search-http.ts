// server：联网检索 / 网页抓取两个出站通道（`web-search.ts` / `fetch.ts`）共用的 HTTP 小事：凭据解析类型、网络错误转可读文案、非空字符串判定（凭据口径见 docs/api/tool-calling.md「外部检索（自动）」）。
// **不含 `cloud/webdav.ts` 的 `describeErrorCause`**：那只服务 WebDAV，且会展开 `AggregateError.errors`（多地址全失败时逐条列出），语义与这里的单错误转文案不同。
import type { AuthResult } from "@earendil-works/pi-ai";

/** 凭据解析（缺省 = `search-config.ts` 的 `resolveSearchAuth`；测试注入 fake，绝不碰真实配置） */
export type AuthResolver = (providerId: string) => Promise<AuthResult | undefined>;

/** 底层网络错误 → 可读原因（undici 顶层常是笼统 `fetch failed`，诊断信息在 `cause.code`） */
export function describeError(err: unknown): string {
  if (err instanceof Error) {
    const code = (err as { cause?: { code?: unknown } }).cause?.code;
    return typeof code === "string" && code !== "" ? `${err.message}（${code}）` : err.message;
  }
  return String(err);
}

/** 非空字符串（纯空白按空处理） */
export function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}
