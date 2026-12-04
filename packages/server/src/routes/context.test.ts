// 上下文报告端点测试（GET /api/v1/context/...）
// 覆盖：清单两组各自只含自己的会话、报告形状与 schema、全文四种 kind、
// 未知会话类型 400、未命中 404、无项目 409（整组不按工作区收窄，见 kind-guard 探针）。
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { errorHandler } from "../middleware/error.js";
import { closeProject, getCurrentProject, initProject, setCurrentProject } from "../project-context.js";
import { originCheckMiddleware } from "../origin-check.js";
import { contextRoutes } from "./context.js";

const HOST_HEADERS = { host: "127.0.0.1:3456" };

let tmpRoot: string;
const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = mkdtempSync(join(tmpRoot, "context-"));
  tmpDirs.push(dir);
  return dir;
}

function buildApp(): Hono {
  const app = new Hono();
  app.onError(errorHandler());
  app.use("*", originCheckMiddleware());
  app.route("/api/v1/context", contextRoutes);
  return app;
}

function openProject(): string {
  const root = makeTmpDir();
  setCurrentProject(initProject(root));
  return root;
}

/** 用 pi 的 SessionManager 写一份真会话文件（测试不手搓 JSONL 格式） */
function writeSession(root: string, type: "chat" | "deduction", messages: Array<Record<string, unknown>>): string {
  const dir = type === "chat" ? join(root, "sessions") : join(root, "sessions", "deduction");
  mkdirSync(dir, { recursive: true });
  const manager = SessionManager.create(root, dir);
  for (const message of messages) {
    manager.appendMessage(message as never);
  }
  return manager.getSessionId();
}

const systemMessage = (preamble: string): Record<string, unknown> => ({
  role: "system",
  content: "",
  sections: { preamble, project_context: "<project_instructions>\n规则\n</project_instructions>" },
  toolsAdded: [{ name: "get_chapter_text", description: "读章节正文", parameters: { type: "object" } }],
  timestamp: Date.now(),
});
const userMessage = (text: string): Record<string, unknown> => ({ role: "user", content: text, timestamp: Date.now() });
const assistantMessage = (text: string): Record<string, unknown> => ({
  role: "assistant",
  content: [{ type: "text", text }],
  api: "openai-completions",
  provider: "openai",
  model: "gpt-4o-mini",
  usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 15, cost: { total: 0 } },
  stopReason: "stop",
  timestamp: Date.now(),
});

beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), "ai-editor-context-"));
  setCurrentProject(null);
});

afterEach(() => {
  const current = getCurrentProject();
  if (current !== null) {
    closeProject(current);
    setCurrentProject(null);
  }
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("GET /api/v1/context/sessions", () => {
  it("两组各自只含自己的会话（推演会话在 sessions/deduction，不会漏进聊天组）", async () => {
    const app = buildApp();
    const root = openProject();
    const chatId = writeSession(root, "chat", [systemMessage("P"), userMessage("聊天问题")]);
    const deductionId = writeSession(root, "deduction", [systemMessage("D"), userMessage("推演轮")]);

    const res = await app.request("/api/v1/context/sessions", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const data = (await res.json()).data;
    expect(data.chat.map((item: { id: string }) => item.id)).toEqual([chatId]);
    expect(data.deduction.map((item: { id: string }) => item.id)).toEqual([deductionId]);
    expect(data.chat[0].lastMessage).toBe("聊天问题");
    expect(data.chat[0].messageCount).toBe(1); // 可见消息数：不含 pi 的 system 条目
  });

  it("无项目 → 409", async () => {
    const app = buildApp();
    const res = await app.request("/api/v1/context/sessions", { headers: HOST_HEADERS });
    expect(res.status).toBe(409);
  });
});

describe("GET /api/v1/context/sessions/:type/:id", () => {
  it("报告：系统段 / 工具 / 按轮 / 真实 token，符合 shared schema", async () => {
    const app = buildApp();
    const root = openProject();
    const id = writeSession(root, "chat", [
      systemMessage("P"),
      userMessage("问一句"),
      assistantMessage("答一句"),
    ]);

    const res = await app.request(`/api/v1/context/sessions/chat/${id}`, { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const report = (await res.json()).data;
    expect(report.session).toMatchObject({ id, type: "chat", thinkingLevel: "off" });
    expect(report.system.sections.map((section: { name: string }) => section.name)).toEqual([
      "preamble",
      "project_context",
    ]);
    expect(report.tools.items.map((tool: { name: string }) => tool.name)).toEqual(["get_chapter_text"]);
    expect(report.totals.turns).toBe(1);
    expect(report.turns[0].preview).toBe("问一句");
    expect(report.lastRequest).toEqual({ tokens: 10, input: 10, cacheRead: 0, cacheWrite: 0, trailingMessages: 0 });
  });

  it("推演会话按 type=deduction 读到（同一短 id 空间但目录不同）", async () => {
    const app = buildApp();
    const root = openProject();
    const id = writeSession(root, "deduction", [systemMessage("D"), userMessage("推演")]);
    const res = await app.request(`/api/v1/context/sessions/deduction/${id}`, { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect((await res.json()).data.session.type).toBe("deduction");
  });

  it("未知会话类型 → 400；未知 id → 404；类型与目录不符 → 404", async () => {
    const app = buildApp();
    const root = openProject();
    const id = writeSession(root, "chat", [systemMessage("P"), userMessage("x")]);

    expect((await app.request(`/api/v1/context/sessions/bogus/${id}`, { headers: HOST_HEADERS })).status).toBe(400);
    expect((await app.request("/api/v1/context/sessions/chat/nope", { headers: HOST_HEADERS })).status).toBe(404);
    expect((await app.request(`/api/v1/context/sessions/deduction/${id}`, { headers: HOST_HEADERS })).status).toBe(404);
  });
});

describe("GET /api/v1/context/sessions/:type/:id/text", () => {
  it("section / tool / turn 三种全文命中", async () => {
    const app = buildApp();
    const root = openProject();
    const id = writeSession(root, "chat", [systemMessage("内核全文"), userMessage("问题")]);

    const section = await app.request(
      `/api/v1/context/sessions/chat/${id}/text?kind=section&name=preamble`,
      { headers: HOST_HEADERS },
    );
    expect(section.status).toBe(200);
    expect((await section.json()).data).toMatchObject({ kind: "section", text: "内核全文", truncated: false });

    const tool = await app.request(`/api/v1/context/sessions/chat/${id}/text?kind=tool&name=get_chapter_text`, {
      headers: HOST_HEADERS,
    });
    expect(tool.status).toBe(200);
    expect((await tool.json()).data.text).toContain("读章节正文");

    const turn = await app.request(`/api/v1/context/sessions/chat/${id}/text?kind=turn&key=${entryIdOf(root, id)}`, {
      headers: HOST_HEADERS,
    });
    expect(turn.status).toBe(200);
    expect((await turn.json()).data.text).toContain("问题");
  });

  it("kind 非法 / 缺参数 → 400；段名不存在 → 404", async () => {
    const app = buildApp();
    const root = openProject();
    const id = writeSession(root, "chat", [systemMessage("P"), userMessage("x")]);
    expect((await app.request(`/api/v1/context/sessions/chat/${id}/text?kind=nope`, { headers: HOST_HEADERS })).status).toBe(400);
    expect((await app.request(`/api/v1/context/sessions/chat/${id}/text`, { headers: HOST_HEADERS })).status).toBe(400);
    expect(
      (await app.request(`/api/v1/context/sessions/chat/${id}/text?kind=section&name=nope`, { headers: HOST_HEADERS }))
        .status,
    ).toBe(404);
  });
});

/** 取首条 user 条目的 id（turn 全文的 key = 该轮首条 user 条目） */
function entryIdOf(root: string, sessionId: string): string {
  const dir = join(root, "sessions");
  const manager = SessionManager.open(join(dir, `${sessionFileNameOf(dir, sessionId)}`), dir);
  const entry = manager.getEntries().find((item) => item.type === "message" && item.message.role === "user");
  if (entry === undefined) throw new Error("会话里没有 user 条目");
  return entry.id;
}

function sessionFileNameOf(dir: string, sessionId: string): string {
  // 会话文件名 = `<时间戳>_<id>.jsonl`（pi 的命名）；测试按 id 后缀找唯一一份
  const file = readdirSync(dir).find((name) => name.endsWith(`_${sessionId}.jsonl`));
  if (file === undefined) throw new Error(`找不到会话文件: ${sessionId}`);
  return file;
}
