import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Hono } from "hono";
import { defaultDeviceName } from "../device-name.js";
import { WEBDAV_WRITE_TEST_DIR, WEBDAV_WRITE_TEST_FILE } from "./cloud.js";
import { cloudRoutes } from "./cloud.js";
import { initCloudState, readCloudFile, readWebdavConfig } from "../cloud/state.js";
import { apiRequest, createTestApp, HOST_HEADERS, JSON_HEADERS, tempDirs } from "../test-support/index.js";
const PASSWORD = "app-password-秘密值";
const PW_AS_VALID_DEVICE = "atqrrh2u3k8mp57p";

const PROPFIND_ROOT_OK = `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:"><D:response><D:href>/dav/ai-editor/</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop></D:propstat></D:response></D:multistatus>`;

let root: string;
let app: Hono;

beforeEach(() => {
  root = tempDirs().make("ai-editor-cloud-routes-");
  initCloudState(root);
  app = createTestApp({ path: "/api/v1/cloud", routes: cloudRoutes });
});

afterEach(() => {
  initCloudState(null);
  vi.unstubAllGlobals();
});

async function putConfig(body: Record<string, unknown>) {
  return app.request("/api/v1/cloud/config", { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(body) });
}

describe("GET /api/v1/cloud/status（配置段）", () => {
  it("未配置：configured=false、url/username 为 null、device 回缺省 hostname、projectId=null", async () => {
    const res = await app.request("/api/v1/cloud/status", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toMatchObject({
      configured: false,
      url: null,
      username: null,
      autoPush: false,
      projectId: null,
      remote: null,
      local: null,
      state: "unconfigured",
    });
    expect(typeof body.data.device).toBe("string");
    expect(body.data.device.length).toBeGreaterThan(0);
    expect(body.data.deviceConfigured).toBe(false);
  });

  it("配置后回显三项中的 url/username + 设备名与开关；**响应文本不含 password**", async () => {
    await putConfig({ url: "https://dav.example.com/dav/ai-editor/", username: "me@example.com", password: PASSWORD, device: "苹果本", autoPush: true });
    const res = await app.request("/api/v1/cloud/status", { headers: HOST_HEADERS });
    const text = await res.text();
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain("password");
    expect(JSON.parse(text).data).toEqual({
      configured: true,
      url: "https://dav.example.com/dav/ai-editor",
      username: "me@example.com",
      device: "苹果本",
      deviceConfigured: true,
      autoPush: true,
      projectId: null,
      remote: null,
      local: null,
      state: "no-project",
    });
  });

  it("清空设备名（空串）→ 回缺省 hostname 派生，且 deviceConfigured 回到 false（卡 (a)）", async () => {
    await putConfig({ url: "https://dav.example.com/dav/ai-editor", username: "me@example.com", password: PASSWORD, device: "苹果本" });
    await putConfig({ device: "" });
    const body = await (await app.request("/api/v1/cloud/status", { headers: HOST_HEADERS })).json();
    expect(body.data.deviceConfigured).toBe(false);
    expect(body.data.device.length).toBeGreaterThan(0);
    expect(body.data.device).not.toBe("苹果本");
  });

  it("存量坏设备名（== 应用密码）→ 读侧按未配置口径回退 hostname（deviceConfigured=false，立刻止漏）", async () => {
    await putConfig({ url: "https://dav.example.com/dav", username: "me@example.com", password: PW_AS_VALID_DEVICE });
    const path = join(root, ".ai-editor", "cloud.json");
    const file = JSON.parse(readFileSync(path, "utf8")) as { webdav: Record<string, unknown> };
    writeFileSync(path, JSON.stringify({ ...file, webdav: { ...file.webdav, device: PW_AS_VALID_DEVICE } }));
    const text = await (await app.request("/api/v1/cloud/status", { headers: HOST_HEADERS })).text();
    expect(text).not.toContain(PW_AS_VALID_DEVICE);
    const body = JSON.parse(text).data;
    expect(body.device).toBe(defaultDeviceName());
    expect(body.deviceConfigured).toBe(false);
  });
});

describe("PUT /api/v1/cloud/config", () => {
  it("写入成功：200 {saved:true}、响应不含 password、文件权限 0600", async () => {
    const res = await putConfig({ url: "https://dav.example.com/dav", username: "u", password: PASSWORD });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text).data).toEqual({ saved: true });
    expect(text).not.toContain(PASSWORD);
    if (process.platform !== "win32") {
      expect(statSync(join(root, ".ai-editor", "cloud.json")).mode & 0o777).toBe(0o600);
    }
    expect(readWebdavConfig()).toEqual({ url: "https://dav.example.com/dav", username: "u", password: PASSWORD });
  });

  it("空 body = 不修改（200）；坏 JSON → 400 VALIDATION_ERROR，且不落盘", async () => {
    await putConfig({ url: "https://dav.example.com/dav", username: "u", password: PASSWORD });

    const empty = await app.request("/api/v1/cloud/config", { method: "PUT", headers: HOST_HEADERS });
    expect(empty.status).toBe(200);
    expect((await empty.json()).data).toEqual({ saved: true });
    expect(readWebdavConfig()).toEqual({ url: "https://dav.example.com/dav", username: "u", password: PASSWORD });

    const bad = await app.request("/api/v1/cloud/config", { method: "PUT", headers: JSON_HEADERS, body: "{" });
    expect(bad.status).toBe(400);
    const body = await bad.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toContain("请求体不是合法 JSON");
    expect(readWebdavConfig()).toEqual({ url: "https://dav.example.com/dav", username: "u", password: PASSWORD });
  });

  it("url 归一化：去尾斜杠；**三项齐空 → 回到未配置且密码一并丢弃**（oracle 卡 2 F3）", async () => {
    await putConfig({ url: "https://dav.example.com/dav/ai-editor///", username: "u", password: "SECRET-PW" });
    expect(readWebdavConfig()?.url).toBe("https://dav.example.com/dav/ai-editor");
    await putConfig({ url: "", username: "" });
    expect(readWebdavConfig()).toBeNull();
    expect(JSON.stringify(readCloudFile())).not.toContain("SECRET-PW");
    await putConfig({ url: "", username: "" });
    expect((await (await app.request("/api/v1/cloud/status", { headers: HOST_HEADERS })).json()).data.configured).toBe(false);
  });

  it("url 内嵌用户名/密码（userinfo）→ 400，且不静默剥离、不落盘（oracle 卡 2 F1）", async () => {
    const res = await putConfig({ url: "https://user:URL-SECRET@dav.example.com/dav", username: "u", password: "pw" });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toContain("不得内嵌用户名/密码");
    expect(body.error.message).not.toContain("URL-SECRET");
    expect(readCloudFile()).toBeNull();
  });

  it("password 缺省或空串 = 不修改（设置页表单留空即保留原值）", async () => {
    await putConfig({ url: "https://dav.example.com/dav", username: "u", password: "原密码" });
    await putConfig({ username: "u2" });
    expect(readWebdavConfig()).toMatchObject({ username: "u2", password: "原密码" });
    await putConfig({ password: "" });
    expect(readWebdavConfig()?.password).toBe("原密码");
  });

  it("device：合法值生效；空串 = 回缺省；非法（含 `-`/超长）→ 400 VALIDATION_ERROR", async () => {
    expect((await putConfig({ device: "家里的台式机" })).status).toBe(200);
    expect((await app.request("/api/v1/cloud/status", { headers: HOST_HEADERS })).ok).toBe(true);
    const bad = await putConfig({ device: "MacBook-Pro" });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe("VALIDATION_ERROR");
    expect((await putConfig({ device: "a".repeat(17) })).status).toBe(400);
    expect((await putConfig({ device: "" })).status).toBe(200);
    const status = await (await app.request("/api/v1/cloud/status", { headers: HOST_HEADERS })).json();
    expect(status.data.device).not.toBe("家里的台式机");
  });

  it("设备名等于应用密码 → 400 VALIDATION_ERROR（同一请求里新设密码 + 新设备名也拦）；零落盘、错误文案不含密码", async () => {
    await putConfig({ url: "https://dav.example.com/dav", username: "u", password: PW_AS_VALID_DEVICE });
    const res = await putConfig({ device: PW_AS_VALID_DEVICE });
    const text = await res.text();
    expect(res.status).toBe(400);
    expect(JSON.parse(text).error).toMatchObject({ code: "VALIDATION_ERROR" });
    expect(text).not.toContain(PW_AS_VALID_DEVICE);
    expect(readCloudFile()?.webdav?.device).toBeUndefined();
    expect((await putConfig({ url: "https://dav2.example.com/dav", username: "u", password: PW_AS_VALID_DEVICE, device: PW_AS_VALID_DEVICE })).status).toBe(400);
  });

  it("url 非法（非 URL / 非 http(s)）→ 400 VALIDATION_ERROR；未知字段 → 400（strict schema）", async () => {
    for (const url of ["不是地址", "ftp://dav.example.com/dav", "file:///tmp/x"]) {
      const res = await putConfig({ url, username: "u", password: "pw" });
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    }
    expect((await putConfig({ nope: 1 })).status).toBe(400);
  });

  it("autoPush 与未知顶层键共存（合并写：books 段不被抹掉）", async () => {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    mkdirSync(join(root, ".ai-editor"), { recursive: true });
    writeFileSync(
      join(root, ".ai-editor", "cloud.json"),
      JSON.stringify({ webdav: { url: "https://dav.example.com/dav", username: "u", password: "pw" }, books: { "proj-a": { dirName: "书-proj-a" } } }),
    );
    await putConfig({ autoPush: true });
    const file = readCloudFile() as Record<string, unknown>;
    expect(file.books).toEqual({ "proj-a": { dirName: "书-proj-a" } });
  });
});


describe("POST /api/v1/cloud/test", () => {
  function stubHealthy(overrides: Partial<Record<string, Response>> = {}) {
    const spy = vi.fn((input: unknown, init?: RequestInit) => {
      const method = String(init?.method ?? "GET");
      const preset = overrides[method];
      if (preset !== undefined) return Promise.resolve(preset);
      if (method === "PROPFIND") return Promise.resolve(new Response(PROPFIND_ROOT_OK, { status: 207 }));
      if (method === "MKCOL" || method === "PUT") return Promise.resolve(new Response(null, { status: 201 }));
      if (method === "DELETE") return Promise.resolve(new Response(null, { status: 204 }));
      return Promise.resolve(new Response(null, { status: 200 }));
    });
    vi.stubGlobal("fetch", spy);
    return spy;
  }

  it("URL 校验失败不回显原始输入（含 userinfo 串，卡 D）", async () => {
    for (const bad of ["ftp://u:pw@host/dav", "https://u:pw@", "不是 URL"]) {
      const res = await app.request("/api/v1/cloud/config", apiRequest("PUT", { url: bad, username: "u", password: "pw" }));
      expect(res.status).toBe(400);
      const text = JSON.stringify(await res.json());
      expect(text).not.toContain("u:pw");
      expect(text).not.toContain("不是 URL");
    }
    const res = await app.request("/api/v1/cloud/config", apiRequest("PUT", { url: "ftp://host/dav", username: "u", password: "pw" }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain("ftp:");
  });

  it("未配置 → 409 CLOUD_NOT_CONFIGURED（不发起任何请求）", async () => {
    const spy = stubHealthy();
    const res = await app.request("/api/v1/cloud/test", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("CLOUD_NOT_CONFIGURED");
    expect(spy).not.toHaveBeenCalled();
  });

  it("读 + 写探测通过 → 200 {connected:true, created:false}；写了临时文件又删掉", async () => {
    await putConfig({ url: "https://dav.example.com/dav/ai-editor", username: "u", password: "pw" });
    const spy = stubHealthy();
    const res = await app.request("/api/v1/cloud/test", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      connected: true,
      baseUrl: "https://dav.example.com/dav/ai-editor",
      created: false,
    });
    const methods = spy.mock.calls.map((c) => String((c[1] as RequestInit).method));
expect(methods).toEqual(["PROPFIND", "DELETE", "MKCOL", "PUT", "DELETE", "DELETE"]);
    const putUrl = String((spy.mock.calls[3] as unknown as [unknown])[0]);
    expect(putUrl.endsWith(`/${WEBDAV_WRITE_TEST_FILE}`)).toBe(true);
    expect(putUrl).toContain(`${WEBDAV_WRITE_TEST_DIR}/`);
  });

  it("根目录不存在（404）→ MKCOL 创建 → **复核已存在** → created:true", async () => {
    await putConfig({ url: "https://dav.example.com/dav/ai-editor", username: "u", password: "pw" });
    let propfind = 0;
    const spy = vi.fn((_input: unknown, init?: RequestInit) => {
      const method = String(init?.method ?? "GET");
      if (method === "PROPFIND") {
        propfind += 1;
        return Promise.resolve(propfind === 1 ? new Response(null, { status: 404 }) : new Response(PROPFIND_ROOT_OK, { status: 207 }));
      }
      if (method === "MKCOL" || method === "PUT") return Promise.resolve(new Response(null, { status: 201 }));
      if (method === "DELETE") return Promise.resolve(new Response(null, { status: 204 }));
      return Promise.resolve(new Response(null, { status: 200 }));
    });
    vi.stubGlobal("fetch", spy);
    const res = await app.request("/api/v1/cloud/test", { method: "POST", headers: HOST_HEADERS });
    expect((await res.json()).data).toMatchObject({ connected: true, created: true });
    expect(spy.mock.calls.map((c) => String((c[1] as RequestInit).method))).toEqual([
      "PROPFIND",
      "MKCOL",
      "MKCOL",
      "PROPFIND",
      "DELETE",
      "MKCOL",
      "PUT",
      "DELETE",
      "DELETE",
    ]);
  });

  it("MKCOL 之后目录仍不存在（服务器敷衍式应答）→ 502 明确报「目录不存在且创建失败」（不再错位到 PUT 的 404）", async () => {
    await putConfig({ url: "https://dav.jianguoyun.com/dav/ai-editor", username: "u", password: "pw" });
    stubHealthy({ PROPFIND: new Response(null, { status: 404 }) });
    const res = await app.request("/api/v1/cloud/test", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("CLOUD_UNREACHABLE");
    expect(body.error.message).toContain("云盘目录不存在且创建失败");
    expect(body.error.message).toContain("dav.jianguoyun.com/dav");
  });

  it("探针写进工作子目录（坚果云根目录不可写文件），成功后连子目录一起清理", async () => {
    await putConfig({ url: "https://dav.jianguoyun.com/dav/ai-editor", username: "u", password: "pw" });
    const spy = stubHealthy();
    const res = await app.request("/api/v1/cloud/test", { method: "POST", headers: HOST_HEADERS });
    expect((await res.json()).data).toMatchObject({ connected: true });
    const calls = spy.mock.calls.map((c) => [String((c[1] as RequestInit).method), String(c[0])] as const);
    expect(calls.map(([m]) => m).slice(0, 6)).toEqual(["PROPFIND", "DELETE", "MKCOL", "PUT", "DELETE", "DELETE"]);
    expect(calls[2]?.[1]).toContain(".tmp-ai-editor-writetest-dir");
    expect(calls[3]?.[1]).toContain(".tmp-ai-editor-writetest-dir/.tmp-ai-editor-writetest");
  });

  it("工作子目录建不出来（不支持 MKCOL）→ 探针退回根目录写法（老行为，不因探针失败而误报）", async () => {
    await putConfig({ url: "https://dav.example.com/dav/ai-editor", username: "u", password: "pw" });
    const spy = stubHealthy({ MKCOL: new Response("nope", { status: 403 }) });
    const res = await app.request("/api/v1/cloud/test", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const put = spy.mock.calls.find((c) => String((c[1] as RequestInit).method) === "PUT");
    expect(String(put?.[0])).not.toContain("writetest-dir/");
  });

  it("认证失败（401）→ 502 CLOUD_AUTH_FAILED；不可达（网络错误）→ 502 CLOUD_UNREACHABLE", async () => {
    await putConfig({ url: "https://dav.example.com/dav/ai-editor", username: "u", password: "pw" });
    stubHealthy({ PROPFIND: new Response("Unauthorized", { status: 401 }) });
    const auth = await app.request("/api/v1/cloud/test", { method: "POST", headers: HOST_HEADERS });
    expect(auth.status).toBe(502);
    expect((await auth.json()).error.code).toBe("CLOUD_AUTH_FAILED");

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("fetch failed: ECONNREFUSED"))),
    );
    const down = await app.request("/api/v1/cloud/test", { method: "POST", headers: HOST_HEADERS });
    expect(down.status).toBe(502);
    expect((await down.json()).error.code).toBe("CLOUD_UNREACHABLE");
  });

  it("写权限不足（PUT 403）→ 502 CLOUD_AUTH_FAILED（读得到但写不了 = 常见误配）", async () => {
    await putConfig({ url: "https://dav.example.com/dav/ai-editor", username: "u", password: "pw" });
    stubHealthy({ PUT: new Response("Forbidden", { status: 403 }) });
    const res = await app.request("/api/v1/cloud/test", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(502);
    expect((await res.json()).error.code).toBe("CLOUD_AUTH_FAILED");
  });

  it("可写不可删（DELETE 403）→ 仍 200 + leftoverWriteTestFile:true（不误报认证失败，卡 C）", async () => {
    await putConfig({ url: "https://dav.example.com/dav/ai-editor", username: "u", password: "pw" });
    stubHealthy({ DELETE: new Response("forbidden", { status: 403 }) });
    const res = await app.request("/api/v1/cloud/test", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { connected: boolean; leftoverWriteTestFile?: boolean } };
    expect(body.data.connected).toBe(true);
    expect(body.data.leftoverWriteTestFile).toBe(true);
  });

  it("响应文本永不含 password（含失败路径）", async () => {
    await putConfig({ url: "https://dav.example.com/dav/ai-editor", username: "u", password: PASSWORD });
    stubHealthy({ PROPFIND: new Response("Unauthorized", { status: 401 }) });
    const res = await app.request("/api/v1/cloud/test", { method: "POST", headers: HOST_HEADERS });
    expect(await res.text()).not.toContain(PASSWORD);
  });
});
