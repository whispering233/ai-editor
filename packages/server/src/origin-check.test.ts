// 来源校验中间件测试（原 middleware/project.test.ts 的「来源校验」段拆出）
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { errorHandler } from "./middleware/error.js";
import { originCheckMiddleware } from "./origin-check.js";

/** 来源校验不依赖项目上下文：只挂中间件 + 一个健康端点 */
function buildApp() {
  const app = new Hono();
  app.onError(errorHandler());
  app.use("*", originCheckMiddleware());
  app.get("/api/v1/health", (c) => c.json({ ok: true }));
  return { app };
}

describe("来源校验（host 白名单，不校验端口）", () => {
  it("Host 为本机白名单内通过", async () => {
    const { app } = buildApp();
    const res = await app.request("http://127.0.0.1:3456/api/v1/health", { headers: { host: "127.0.0.1:3456" } });
    expect(res.status).toBe(200);
    const res2 = await app.request("http://localhost:3456/api/v1/health", { headers: { host: "localhost:3456" } });
    expect(res2.status).toBe(200);
  });

  it("Host 白名单外拒绝 403 FORBIDDEN", async () => {
    const { app } = buildApp();
    const res = await app.request("http://evil.com:3456/api/v1/health");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "FORBIDDEN", message: expect.stringContaining("来源校验失败") },
    });
  });

  it("Origin 存在时校验 Origin（白名单内端口不同也通过——dev 态 Vite proxy :5173）", async () => {
    const { app } = buildApp();
    const res = await app.request("http://127.0.0.1:3456/api/v1/health", {
      headers: { Origin: "http://127.0.0.1:5173" },
    });
    expect(res.status).toBe(200);
  });

  it("Origin 为恶意站点时拒绝（即使 Host 合法）", async () => {
    const { app } = buildApp();
    const res = await app.request("http://127.0.0.1:3456/api/v1/health", {
      headers: { Origin: "http://evil.com" },
    });
    expect(res.status).toBe(403);
  });

  it("IPv6 本机 ::1 通过（去括号比对）", async () => {
    const { app } = buildApp();
    const res = await app.request("http://[::1]:3456/api/v1/health", { headers: { host: "[::1]:3456" } });
    expect(res.status).toBe(200);
  });
});

