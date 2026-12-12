import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { errorHandler } from "./middleware/error.js";
import { INVALID_JSON_BODY_MESSAGE, parseJsonBody } from "./json-body.js";

const schema = z.object({ name: z.string().optional() }).strict();
const JSON_HEADERS = { "content-type": "application/json" };

function buildApp(): Hono {
  const app = new Hono();
  app.onError(errorHandler());
  app.post("/object", async (c) => c.json(await parseJsonBody(c, schema, { emptyAs: "object" })));
  app.post("/null", async (c) => c.json(await parseJsonBody(c, schema)));
  return app;
}

function post(path: string, body?: string) {
  return buildApp().request(path, {
    method: "POST",
    headers: JSON_HEADERS,
    ...(body === undefined ? {} : { body }),
  });
}

describe("parseJsonBody：空 body 与坏 JSON 是两件事", () => {
  it("emptyAs=object：空 body / 纯空白 → {} 且成功", async () => {
    for (const body of [undefined, "", "   \n\t"]) {
      const res = await post("/object", body);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({});
    }
  });

  it("emptyAs=null（缺省）：空 body 交给 schema → 400", async () => {
    const res = await post("/null");
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("坏 JSON：两种模式都 400 VALIDATION_ERROR，文案指明不是合法 JSON", async () => {
    for (const path of ["/object", "/null"]) {
      const res = await post(path, "{");
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(body.error.message).toBe(INVALID_JSON_BODY_MESSAGE);
      expect(body.error.fields).toEqual([""]);
    }
  });

  it("合法 JSON 照常按 schema 校验（未知键 400 / 合法形状通过）", async () => {
    const ok = await post("/object", JSON.stringify({ name: "x" }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ name: "x" });

    const bad = await post("/object", JSON.stringify({ other: 1 }));
    expect(bad.status).toBe(400);
  });
});
