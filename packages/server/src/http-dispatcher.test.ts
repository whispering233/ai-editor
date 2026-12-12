import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyHttpProxySettings,
  configureHttpDispatcher,
  DEFAULT_HTTP_IDLE_TIMEOUT_MS,
  parseHttpIdleTimeoutMs,
} from "./http-dispatcher.js";

let server: Server;
let baseUrl = "";
const savedProxy = { http: process.env.HTTP_PROXY, https: process.env.HTTPS_PROXY };

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === "/slow") {
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("本地测试服务监听失败");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (savedProxy.http === undefined) delete process.env.HTTP_PROXY;
  else process.env.HTTP_PROXY = savedProxy.http;
  if (savedProxy.https === undefined) delete process.env.HTTPS_PROXY;
  else process.env.HTTPS_PROXY = savedProxy.https;
});

describe("parseHttpIdleTimeoutMs", () => {
  it("数字 / 数字串 / disabled 均可解析", () => {
    expect(parseHttpIdleTimeoutMs(30_000)).toBe(30_000);
    expect(parseHttpIdleTimeoutMs("60000")).toBe(60_000);
    expect(parseHttpIdleTimeoutMs("disabled")).toBe(0);
    expect(parseHttpIdleTimeoutMs(1.9)).toBe(1);
  });

  it("非法值 → undefined（不静默转 0）", () => {
    for (const value of ["", "abc", -1, Number.NaN, Number.POSITIVE_INFINITY, null, undefined, {}]) {
      expect(parseHttpIdleTimeoutMs(value)).toBeUndefined();
    }
  });

  it("缺省空闲超时为 5 分钟（配置缺省值的唯一断言）", () => {
    expect(DEFAULT_HTTP_IDLE_TIMEOUT_MS).toBe(300_000);
  });
});

describe("applyHttpProxySettings", () => {
  it("仅在未设置时写入 HTTP(S)_PROXY；空值忽略", () => {
    delete process.env.HTTP_PROXY;
    delete process.env.HTTPS_PROXY;
    applyHttpProxySettings("");
    applyHttpProxySettings("   ");
    expect(process.env.HTTP_PROXY).toBeUndefined();
    applyHttpProxySettings("http://127.0.0.1:7890");
    expect(process.env.HTTP_PROXY).toBe("http://127.0.0.1:7890");
    expect(process.env.HTTPS_PROXY).toBe("http://127.0.0.1:7890");
    applyHttpProxySettings("http://other:1");
    expect(process.env.HTTP_PROXY).toBe("http://127.0.0.1:7890");
    delete process.env.HTTP_PROXY;
    delete process.env.HTTPS_PROXY;
  });
});

describe("configureHttpDispatcher", () => {
  it("非法超时抛错；合法值安装后全局 fetch 可用", async () => {
    delete process.env.HTTP_PROXY;
    delete process.env.HTTPS_PROXY;
    process.env.NO_PROXY = "127.0.0.1,localhost";
    expect(() => configureHttpDispatcher(-1)).toThrow(/Invalid HTTP idle timeout/);
    configureHttpDispatcher(5_000);
    const res = await fetch(`${baseUrl}/ok`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true });
  });

  it("headersTimeout 生效：空闲超时后请求失败（而非永久挂起）", async () => {
    configureHttpDispatcher(300);
    await expect(fetch(`${baseUrl}/slow`)).rejects.toBeDefined();
    configureHttpDispatcher(5_000);
  });
});
