// 来源校验中间件（原 middleware/project.ts 拆出，2026-11）
//
// 全站请求校验 Origin（缺失时退化为 Host）的 host ∈ {127.0.0.1, localhost, ::1}，不匹配 403；
// **不校验端口**（端口 +1 可变；dev 态 Vite proxy 转发后端口为 5173，校验端口会误杀开发请求）。
// 防 CSRF / DNS rebinding——DNS rebinding 下读操作同样是敏感操作。

import type { MiddlewareHandler } from "hono";
import { fail } from "./middleware/error.js";

/** 来源白名单 host（仅允许本机访问；IPv6 ::1 去括号后比对） */
const ALLOWED_HOSTS = ["127.0.0.1", "localhost", "::1"];

/** 从 Origin / Host 头提取 hostname（端口剥离；IPv6 去括号） */
function extractHostname(value: string): string {
  try {
    const url = new URL(value.includes("://") ? value : `http://${value}`);
    return url.hostname.replace(/^\[|\]$/g, "");
  } catch {
    return "";
  }
}

/**
 * 来源校验中间件：
 * Origin 头存在 → 校验其 host；Origin 缺失（地址栏直接导航）→ 退化为校验 Host 头 host。
 * 两者皆拒 → 403（防 CSRF / DNS rebinding；DNS rebinding 下读操作同样是敏感操作）。
 */
export function originCheckMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    const origin = c.req.header("origin");
    const value = origin ?? c.req.header("host") ?? "";
    if (!ALLOWED_HOSTS.includes(extractHostname(value))) {
      return c.json(fail("FORBIDDEN", "来源校验失败：仅允许本机（127.0.0.1/localhost/::1）访问"), 403);
    }
    await next();
  };
}
