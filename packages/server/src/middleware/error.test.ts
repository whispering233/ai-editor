import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { z } from "zod";
import { errorHandler, fail, HttpError, okParsed, okShared } from "./error.js";

describe("okShared / fail 帮助函数", () => {
  it("okShared 返回成功包裹", () => {
    expect(okShared<{ a: number }>({ a: 1 })).toEqual({ success: true, data: { a: 1 } });
  });

  it("fail 返回错误包裹", () => {
    expect(fail("ENTITY_NOT_FOUND", "实体不存在")).toEqual({
      success: false,
      error: { code: "ENTITY_NOT_FOUND", message: "实体不存在" },
    });
  });
});

describe("okParsed 响应自检", () => {
  it("schema 未声明的字段原样出网（只校验、不剪枝）", async () => {
    const app = new Hono();
    app.onError(errorHandler());
    app.get("/extra", (c) => okParsed(c, z.object({ a: z.string() }), { a: "1", b: 2 }, "extra"));
    const res = await app.request("http://127.0.0.1/extra");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { a: "1", b: 2 } });
  });

  it("不符合契约 → 500 INTERNAL_ERROR（不冒充入参错误）", async () => {
    const app = new Hono();
    app.onError(errorHandler());
    app.get("/bad", (c) => okParsed(c, z.object({ a: z.string() }), { a: 1 }, "bad"));
    const res = await app.request("http://127.0.0.1/bad");
    expect(res.status).toBe(500);
    const body = (await res.json()) as { success: boolean; error: { code: string; message: string } };
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("INTERNAL_ERROR");
    expect(body.error.message).toContain("bad 响应不符合契约");
  });

  it("非 200 状态码原样透传", async () => {
    const app = new Hono();
    app.onError(errorHandler());
    app.get("/created", (c) => okParsed(c, z.object({ id: z.string() }), { id: "x-1" }, "created", 201));
    const res = await app.request("http://127.0.0.1/created");
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, data: { id: "x-1" } });
  });
});

describe("errorHandler", () => {
  it("未处理异常 → 500 INTERNAL_ERROR 包裹", async () => {
    const app = new Hono();
    app.onError(errorHandler());
    app.get("/boom", () => {
      throw new Error("数据库连接失败");
    });
    const res = await app.request("http://127.0.0.1/boom");
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "INTERNAL_ERROR", message: "数据库连接失败" },
    });
  });

  it("HttpError → 按 status/code/message 透传", async () => {
    const app = new Hono();
    app.onError(errorHandler());
    app.get("/conflict", () => {
      throw new HttpError(409, "PROPOSAL_STALE", "快照不一致");
    });
    const res = await app.request("http://127.0.0.1/conflict");
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "PROPOSAL_STALE", message: "快照不一致" },
    });
  });

  it("ZodError → 400 VALIDATION_ERROR", async () => {
    const app = new Hono();
    app.onError(errorHandler());
    app.get("/zod", () => {
      throw z.object({ name: z.string() }).parse({});
    });
    const res = await app.request("http://127.0.0.1/zod");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "VALIDATION_ERROR", message: expect.any(String), fields: ["name"] },
    });
  });

  it("正常路由不受影响（成功包裹直通）", async () => {
    const app = new Hono();
    app.onError(errorHandler());
    app.get("/ok", (c) => c.json(okShared<{ status: string }>({ status: "ok" })));
    const res = await app.request("http://127.0.0.1/ok");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { status: "ok" } });
  });
});
