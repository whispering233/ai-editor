// 对话路由测试：POST /api/v1/chat（POST + SSE）、会话列表 / 消息历史 / 思维链全文 / 删除会话
//
// 契约 = docs/api/80-api-chat.md。测试全部**离线**：faux provider（pi-ai）+ 临时项目目录 +
// 真实 SessionManager 落盘，不触碰真实 provider、不读写 ~/.pi/agent（HOME 隔离）。
//
// 覆盖：
// - 会话列表：空 / 落盘后可列 / 倒序 + 50 字截断 / 项目隔离 / 旧 v1 文件被 pi 跳过
// - 消息历史：角色顺序与 toolCalls/toolCallId、思维链只给预览、未知 id → 404、历史占用只回窗口（无模型省该键）
// - 思维链端点：全文 / blockIndex 非法 400 / 非 thinking 块 404 / 未知会话 404
// - 删除会话：未知 404 / 在途 409 SESSION_BUSY / 删除后列表消失 + 重复删 404
// - POST /chat：开流前校验（400/404/409/LLM_API_KEY_MISSING）、首帧 session、事件集与
//   `partial` 剥离、AUTO 工具 details 不下发、提案 details 下发、AGENTS.md 与聚焦注入、
//   续聊历史喂回、单项目单流 409 CHAT_BUSY、断开取消（provider signal aborted + 提案作废）
// - 练习点评链路：`context.practice_sample_id` / `context.practice_free_piece_id` 注入只给事实
//   （仿写 = 样本 id + 作家名 + 作品名 + 片段说明；自由 = 篇 id + 作家名 + 题目 + 写作要求；
//   正文 / 稿件零命中、空片段说明与空写作要求不给该行、待出题新篇给待出题说明）、
//   样本 / 篇不存在或工作区未关联作家 → 静默省略、提交工具（三个）的 details 随帧下发 + 落库一致、帧集零新增
// - 会话用量：turn_end / agent_end 的 usage、assistant message_end 的 speed、历史响应 usage 同源同值
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxThinking,
  fauxToolCall,
  getCurrentSystemPrompt,
  InMemoryCredentialStore,
  type AssistantMessage,
  type Model,
  type SimpleStreamOptions,
  type SystemMessage,
  type TranscriptContext,
  type UserMessage,
} from "@earendil-works/pi-ai";
import { ModelRuntime, SessionManager } from "@earendil-works/pi-coding-agent";
import {
  createProjectRuntime,
  defaultProposalStore,
  openProjectSessionManager,
  readProjectSession,
  projectDeductionSessionsDir,
  SPEED_MIN_DURATION_MS,
  type Proposal,
  type SessionPurpose,
} from "@whispering233/ai-editor-agent";
import type { DeductionToolContext } from "@whispering233/ai-editor-tools";
import {
  createDeductionSession,
  createEntity,
  createPracticePiece,
  createPracticeSample,
  findOutlineNode,
  getPracticePiece,
  getPracticeSample,
  insertDeductionRound,
  readOutlineFile,
  readProjectFile,
  SCHEMA_VERSION,
  updatePracticePieceDraft,
  updatePracticeSampleDraft,
  upsertDocument,
  writeOutlineFile,
  writeProjectFile,
} from "@whispering233/ai-editor-db";
import {
  AUTHOR_IDS,
  PRACTICE_OTHER_WORK_LABEL,
  resolveAuthor,
  resolveWork,
  type ChatSpeed,
  type ChatUsage,
  type DeductionParams,
  type OutlineFileTree,
} from "@whispering233/ai-editor-shared";
import type { RuntimeFactory } from "../chat-runtime.js";
import { errorHandler } from "../middleware/error.js";
import {
  closeProject,
  getCurrentProject,
  initProject,
  setCurrentProject,
  type ProjectContext,
} from "../project-context.js";
import { originCheckMiddleware } from "../origin-check.js";
import { createChatRoutes } from "./chat.js";
import { projectRoutes } from "./project.js";
import { buildFocusText, FOCUS_CHAPTER_EXCERPT_CHARS } from "../chat-context.js";
import { getModelRuntime, resetModelRuntime } from "../model-runtime.js";
import { initDebugConfig } from "../debug.js";
import { readBookPromptOverrides } from "../prompts-config.js";

const HOST_HEADERS = { host: "127.0.0.1:3456" };

let tmpRoot: string;
const tmpDirs: string[] = [];
/**
 * 本用例开过的项目（含**已被 setCurrentProject(null) 摘下来**的那些）。
 *
 * 只按 `getCurrentProject()` 清理是不够的：摘单例不等于关库——Windows 上那意味着临时目录
 * 仍被 SQLite 句柄占着，`rmSync` 报 EPERM（POSIX 允许 unlink 打开的文件，所以 CI 看不出）。
 */
const openedProjects: ProjectContext[] = [];

function makeTmpDir(): string {
  const dir = mkdtempSync(join(tmpRoot, "chat-"));
  tmpDirs.push(dir);
  return dir;
}

/** 组装带中间件的测试 app */
function buildApp(routes: Hono): Hono {
  const app = new Hono();
  app.onError(errorHandler());
  app.use("*", originCheckMiddleware());
  app.route("/api/v1/chat", routes);
  return app;
}

/** 打开新项目并设为当前项目（每次 initProject 生成独立 project_id，天然隔离） */
function openProject(): ProjectContext {
  const prev = getCurrentProject();
  if (prev) closeProject(prev);
  const project = initProject(makeTmpDir());
  openedProjects.push(project);
  setCurrentProject(project);
  return project;
}

/** 聚焦注入测试用大纲树（单卷 → 两章：ch-1[sc-focus]，ch-2 用作「无正文的章」） */
function focusOutline(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updated_at: "2026-08-01T10:00:00Z",
        children: [
          {
            id: "ch-1",
            type: "chapter",
            title: "第一章",
            updated_at: "2026-08-01T10:00:00Z",
            children: [
              { id: "sc-focus", type: "scene", title: "灵根测试失败", updated_at: "2026-08-01T10:00:00Z" },
            ],
          },
          // 无正文的章（聚焦注入测试用：未写过正文 → 不注入节选）
          { id: "ch-2", type: "chapter", title: "第二章", updated_at: "2026-08-01T10:00:00Z" },
        ],
      },
    ],
  };
}

// ============ faux 环境（离线模型 + 运行时工厂） ============

interface FauxEnv {
  /** 运行时工厂（注入 faux 模型；会话仍然真实落盘到项目 sessions/） */
  factory: RuntimeFactory;
  faux: ReturnType<typeof fauxProvider>;
  model: Model<string>;
  /** 每次模型请求的 TranscriptContext（断言系统提示词/历史/工具注入用） */
  requests: TranscriptContext[];
}

/** 单次 provider 请求的自定义响应：可挂起（gate）、可捕获 options.signal */
type FauxStep = (
  context: TranscriptContext,
  options: SimpleStreamOptions | undefined,
) => ReturnType<typeof fauxAssistantMessage> | Promise<ReturnType<typeof fauxAssistantMessage>>;

interface FauxModel {
  faux: ReturnType<typeof fauxProvider>;
  modelRuntime: ModelRuntime;
  model: Model<string>;
}

/** faux 模型 + 注册进独立 ModelRuntime（每个用例一份，不碰真实 provider / 凭据） */
async function createFauxModel(options: { tokensPerSecond?: number } = {}): Promise<FauxModel> {
  const faux = fauxProvider({
    models: [{ id: "faux-1", name: "Faux 1", contextWindow: 128_000, maxTokens: 8192 }],
    // 速度样本需跨过 SPEED_MIN_DURATION_MS：需要 pacing 的用例按 tokensPerSecond 节流（缺省不节流）
    ...(options.tokensPerSecond === undefined ? {} : { tokensPerSecond: options.tokensPerSecond }),
  });
  const credentials = new InMemoryCredentialStore();
  await credentials.modify(faux.provider.id, async () => ({ type: "api_key", key: "faux-key" }));
  const modelRuntime = await ModelRuntime.create({ credentials, modelsPath: null, refreshOnCreate: false });
  modelRuntime.registerNativeProvider(faux.provider);
  await modelRuntime.refresh({ allowNetwork: false });
  const model = modelRuntime.getModel(faux.provider.id, "faux-1");
  if (model === undefined) throw new Error("faux 模型未注册进 ModelRuntime");
  return { faux, modelRuntime, model };
}

async function createFauxEnv(options: { tokensPerSecond?: number } = {}): Promise<FauxEnv> {
  const { faux, modelRuntime, model } = await createFauxModel(options);

  const requests: TranscriptContext[] = [];
  // 与生产 defaultRuntimeFactory 同款：项目 sessions/ + 真实 SessionManager（续聊打开既有文件）
  // + **书级内核提示词覆盖**（每次装配读一次；工作区里没写文件时 = 全内置）
  const factory: RuntimeFactory = ({ target, sessionFile }) =>
    createProjectRuntime({
      projectRoot: target.root,
      kind: target.kind,
      toolContext: { db: target.db, outlineDir: target.root, projectId: target.projectId },
      promptOverrides: readBookPromptOverrides(target.root, target.kind),
      modelRuntime,
      model,
      sessionManager: openProjectSessionManager(target.root, sessionFile),
    });
  return { factory, faux, model, requests };
}

/** 把运行时的占用口径改成「未知」（pi 语义：压缩后到下一次模型响应之间 tokens/percent 为 null） */
function withUnknownContextUsage(factory: RuntimeFactory, contextWindow: number): RuntimeFactory {
  return async (request) => {
    const runtime = await factory(request);
    runtime.session.getContextUsage = () => ({ tokens: null, percent: null, contextWindow });
    return runtime;
  };
}

/** 把下一步响应设成「捕获 Context 的固定回复」 */
function scripted(env: FauxEnv, steps: FauxStep[]): void {
  env.faux.setResponses(wrapSteps(env, steps));
}

/** 追加下一步响应（与 scripted 同款捕获包装） */
function appendScripted(env: FauxEnv, steps: FauxStep[]): void {
  env.faux.appendResponses(wrapSteps(env, steps) as never);
}

/** 包装：每次 provider 请求都把 Context 记进 env.requests（断言提示词/历史注入用） */
function wrapSteps(env: FauxEnv, steps: FauxStep[]) {
  return steps.map(
    (step) =>
      (context: TranscriptContext, options?: SimpleStreamOptions) => {
        env.requests.push(context);
        return step(context, options);
      },
  );
}

/** 未配置凭据的运行时工厂（断言 400 LLM_API_KEY_MISSING）
 * 用真实 provider（deepseek）注册：它要求 API key，而测试 HOME 隔离 + 无 env → 无可用模型 */
async function createUncredentialedFactory(): Promise<RuntimeFactory> {
  const { deepseekProvider } = await import("@earendil-works/pi-ai/providers/deepseek");
  const modelRuntime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(),
    modelsPath: null,
    refreshOnCreate: false,
  });
  modelRuntime.registerNativeProvider(deepseekProvider());
  await modelRuntime.refresh({ allowNetwork: false });
  return ({ target, sessionFile }) =>
    createProjectRuntime({
      projectRoot: target.root,
      kind: target.kind,
      toolContext: { db: target.db, outlineDir: target.root, projectId: target.projectId },
      modelRuntime,
      sessionManager: openProjectSessionManager(target.root, sessionFile),
    });
}

// ============ SSE 解析辅助 ============

interface SseFrame {
  event: string;
  data: unknown;
}

function parseSseFrame(raw: string): SseFrame | null {
  let event = "message";
  const dataLines: string[] = [];
  for (const line of raw.split("\n")) {
    if (line.startsWith("event:")) event = line.slice("event:".length).trim();
    else if (line.startsWith("data:")) {
      let value = line.slice("data:".length);
      if (value.startsWith(" ")) value = value.slice(1);
      dataLines.push(value);
    }
  }
  if (dataLines.length === 0) return null;
  const text = dataLines.join("\n");
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    // 非 JSON data 属异常流；测试中不应出现
  }
  return { event, data };
}

/** 读取 SSE 响应直至流结束/超时（返回全部帧） */
async function readSseFrames(res: Response, timeoutMs = 5000): Promise<SseFrame[]> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const frames: SseFrame[] = [];
  let pending: Promise<{ done: boolean; value?: Uint8Array }> | null = null;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    pending = reader.read();
    const remaining = deadline - Date.now();
    const timer = new Promise<"timeout">((r) => setTimeout(() => r("timeout"), Math.max(remaining, 1)));
    const out = await Promise.race([pending, timer]);
    if (out === "timeout") break;
    if (out.done) break;
    buffer += decoder.decode(out.value as Uint8Array, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const raw = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const frame = parseSseFrame(raw);
      if (frame) frames.push(frame);
    }
  }
  await reader.cancel().catch(() => {});
  await pending?.catch(() => {});
  return frames;
}

/** 收集帧里出现的所有键（断言 `partial` 不泄漏） */
function collectKeys(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, into);
    return into;
  }
  if (typeof value === "object" && value !== null) {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      into.add(key);
      collectKeys(child, into);
    }
  }
  return into;
}

async function waitFor(cond: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > deadline) throw new Error("waitFor 超时");
    await new Promise((r) => setTimeout(r, 10));
  }
}

function postChat(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { ...HOST_HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

/** 预置一条提案（断言「断开 → 未确认提案作废」用） */
function seedProposal(project: ProjectContext, proposalId = "prop_seed"): Proposal {
  return {
    proposal_id: proposalId,
    type: "propose_create_entity",
    args: { type: "character", name: "张三" },
    project_id: project.config.id,
    references: [],
    summary: "创建角色",
    createdAt: new Date().toISOString(),
  };
}

// ============ 环境隔离 ============

let originalHome: string | undefined;
let originalUserProfile: string | undefined;
let originalDeepseekKey: string | undefined;
let originalOpencodeKey: string | undefined;

beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), "ai-editor-chat-"));
  setCurrentProject(null);
  defaultProposalStore.clear();
  originalHome = process.env.HOME;
  originalUserProfile = process.env.USERPROFILE;
  process.env.HOME = tmpRoot; // pi agent dir 隔离（getAgentDir → $HOME/.pi/agent）
  process.env.USERPROFILE = tmpRoot; // Windows：os.homedir() 只读 USERPROFILE（HOME 改了没用）
  expect(homedir()).toBe(tmpRoot); // 沙箱守卫：失效就这里红，而不是静默读写真实家目录
  // 凭据隔离：本机可能已设 provider env key——“未配置凭据”用例需要确定性的“无凭据”状态
  originalDeepseekKey = process.env.DEEPSEEK_API_KEY;
  originalOpencodeKey = process.env.OPENCODE_API_KEY;
  delete process.env.DEEPSEEK_API_KEY;
  delete process.env.OPENCODE_API_KEY;
  initDebugConfig(undefined);
});

afterEach(() => {
  // 先关「开过的」（含被摘下来的），再兜底当前项目——漏一个就是临时目录删不掉
  for (const project of openedProjects.splice(0)) closeProject(project);
  const cur = getCurrentProject();
  if (cur !== null) {
    closeProject(cur);
    setCurrentProject(null);
  }
  defaultProposalStore.clear();
  vi.restoreAllMocks();
  initDebugConfig(undefined);
  if (originalHome !== undefined) process.env.HOME = originalHome;
  else delete process.env.HOME;
  if (originalUserProfile !== undefined) process.env.USERPROFILE = originalUserProfile;
  else delete process.env.USERPROFILE;
  if (originalDeepseekKey !== undefined) process.env.DEEPSEEK_API_KEY = originalDeepseekKey;
  else delete process.env.DEEPSEEK_API_KEY;
  if (originalOpencodeKey !== undefined) process.env.OPENCODE_API_KEY = originalOpencodeKey;
  else delete process.env.OPENCODE_API_KEY;
  resetModelRuntime(); // 单例随环境重建：避免上一个用例的凭据/目录快照漏进下一个（见 model-runtime.ts）
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

// ============ GET /api/v1/chat/sessions ============

describe("GET /chat/sessions 会话列表", () => {
  it("无当前项目 → 409 NO_PROJECT_OPEN", async () => {
    const res = await buildApp(createChatRoutes()).request("/api/v1/chat/sessions", { headers: HOST_HEADERS });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("NO_PROJECT_OPEN");
  });

  it("空项目 → 200 { sessions: [] }", async () => {
    openProject();
    const res = await buildApp(createChatRoutes()).request("/api/v1/chat/sessions", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { sessions: [] } });
  });

  it("会话落盘后可列：camelCase 全字段 + lastMessage 截断 + 按最后活动倒序", async () => {
    openProject();
    const env = await createFauxEnv();
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    // 会话 1：一问一答
    scripted(env, [() => fauxAssistantMessage("第一答")]);
    const first = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "第一个问题" })));
    const firstId = (first.find((f) => f.event === "session")!.data as { session_id: string }).session_id;

    // 会话 2：另一轮新会话（不带 session_id → 新会话；末条超长触发 50 字截断）
    scripted(env, [() => fauxAssistantMessage("甲".repeat(80))]);
    const second = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "第二问" })));
    const secondId = (second.find((f) => f.event === "session")!.data as { session_id: string }).session_id;
    expect(secondId).not.toBe(firstId);

    const res = await app.request("/api/v1/chat/sessions", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    const ids = data.sessions.map((s: { id: string }) => s.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids)).toEqual(new Set([firstId, secondId]));

    const secondSummary = data.sessions.find((s: { id: string }) => s.id === secondId);
    expect(secondSummary.messageCount).toBe(2); // user + assistant
    expect(secondSummary.lastMessage).toBe(`${"甲".repeat(49)}…`);
    expect(secondSummary.lastMessage).toHaveLength(50);
    expect(typeof secondSummary.createdAt).toBe("string");
    expect(new Date(secondSummary.updatedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(secondSummary.createdAt).getTime(),
    );

    // 按最后活动倒序：后创建的会话排在前
    expect(ids[0]).toBe(secondId);
  });

  it("项目隔离：proj-a 的会话不出现在 proj-b", async () => {
    openProject();
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("A 的回复")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "只属于 A" })));

    openProject(); // 切换项目（新目录）
    const res = await buildApp(createChatRoutes({ runtimeFactory: env.factory })).request("/api/v1/chat/sessions", {
      headers: HOST_HEADERS,
    });
    expect((await res.json()).data).toEqual({ sessions: [] });
  });

  it("旧 v1 格式文件被 pi 的发现逻辑跳过（不出现在列表）", async () => {
    const project = openProject();
    const sessionsDir = join(project.root, "sessions");
    mkdirSync(sessionsDir, { recursive: true });
    writeFileSync(
      join(sessionsDir, "sess_legacy.jsonl"),
      `${JSON.stringify({ type: "session", version: 1, id: "sess_legacy", created_at: "2026-08-01T10:00:00Z" })}\n` +
        `${JSON.stringify({ type: "message", id: "m1", role: "user", content: "旧会话", created_at: "2026-08-01T10:00:00Z" })}\n`,
    );

    const res = await buildApp(createChatRoutes()).request("/api/v1/chat/sessions", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ sessions: [] });
    // 文件仍在磁盘（不迁移、不删除）
    expect(readdirSync(sessionsDir)).toContain("sess_legacy.jsonl");
  });
});

// ============ GET /api/v1/chat/sessions/:id/messages ============

describe("GET /chat/sessions/:id/messages 消息历史", () => {
  it("无当前项目 → 409 NO_PROJECT_OPEN", async () => {
    const res = await buildApp(createChatRoutes()).request("/api/v1/chat/sessions/unknown/messages", {
      headers: HOST_HEADERS,
    });
    expect(res.status).toBe(409);
  });

  it("未知/路径穿越形状的 id → 404 SESSION_NOT_FOUND（磁盘发现未命中，不拼路径）", async () => {
    openProject();
    const app = buildApp(createChatRoutes());
    const unknown = await app.request("/api/v1/chat/sessions/unknown-session/messages", { headers: HOST_HEADERS });
    expect(unknown.status).toBe(404);
    expect((await unknown.json()).error.code).toBe("SESSION_NOT_FOUND");

    // 客户端传来的 id 含路径分隔符也只当普通字符串（不拼路径、不看文件系统）
    const traversal = await app.request(
      `/api/v1/chat/sessions/${encodeURIComponent("../../etc/passwd")}/messages`,
      { headers: HOST_HEADERS },
    );
    expect(traversal.status).toBe(404);
    expect((await traversal.json()).error.code).toBe("SESSION_NOT_FOUND");
  });

  it("真实会话：角色顺序 / toolCalls / toolCallId / 思维链只给预览", async () => {
    openProject();
    const env = await createFauxEnv();
    scripted(env, [
      () => fauxAssistantMessage([fauxToolCall("get_outline", {})]),
      () => fauxAssistantMessage([fauxThinking("先看大纲"), fauxText("大纲读取完成")]),
    ]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const frames = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "看下大纲" })));
    const sessionId = (frames.find((f) => f.event === "session")!.data as { session_id: string }).session_id;

    const res = await app.request(`/api/v1/chat/sessions/${sessionId}/messages`, { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.sessionId).toBe(sessionId);
    expect(data.messages.map((m: { role: string }) => m.role)).toEqual(["user", "assistant", "tool", "assistant"]);
    expect(data.messages[0].content).toBe("看下大纲");
    // assistant（工具调用轮）：toolCalls 投影
    expect(data.messages[1].toolCalls[0].name).toBe("get_outline");
    // tool 结果：toolCallId 与 assistant 的工具调用 id 成对
    expect(data.messages[2].toolCallId).toBe(data.messages[1].toolCalls[0].id);
    // 末条 assistant：正文 + thinking 预览（不含全文）
    expect(data.messages[3].content).toBe("大纲读取完成");
    expect(data.messages[3].thinking).toHaveLength(1);
    expect(data.messages[3].thinking[0]).toEqual({
      preview: "先看大纲",
      deferred: true,
      blockIndex: expect.any(Number),
      length: "先看大纲".length,
    });
  });

  it("带旁支的会话：历史只返回活动分支，列表 messageCount / lastMessage 同口径", async () => {
    const project = openProject();
    const env = await createFauxEnv();
    const sessionsDir = join(project.root, "sessions");
    mkdirSync(sessionsDir, { recursive: true });
    const usage = {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    };
    const userMessage = (content: string): UserMessage => ({ role: "user", content, timestamp: 1_700_000_000_000 });
    const assistantMessage = (text: string): AssistantMessage => ({
      role: "assistant",
      content: [{ type: "text", text }],
      api: "openai-completions",
      provider: "faux",
      model: "faux-1",
      usage,
      stopReason: "stop",
      timestamp: 1_700_000_000_000,
    });
    // 真实 pi 会话文件：user → 旧回答；叶子移回 user 后追加新回答（旧回答成旁支、文件里仍在）
    const manager = SessionManager.create(project.root, sessionsDir);
    const userId = manager.appendMessage(userMessage("旧问题"));
    manager.appendMessage(assistantMessage("旧回答"));
    manager.branch(userId);
    manager.appendMessage(assistantMessage("新回答"));
    const sessionId = manager.getSessionId();

    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const res = await app.request(`/api/v1/chat/sessions/${sessionId}/messages`, { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.messages.map((m: { role: string }) => m.role)).toEqual(["user", "assistant"]);
    expect(data.messages.map((m: { content: string }) => m.content)).toEqual(["旧问题", "新回答"]);

    const list = await app.request("/api/v1/chat/sessions", { headers: HOST_HEADERS });
    const sessions = (await list.json()).data.sessions as { id: string; messageCount: number; lastMessage: string }[];
    const target = sessions.find((session) => session.id === sessionId);
    expect(target?.messageCount).toBe(2);
    expect(target?.lastMessage).toBe("新回答");
  });

  // 历史会话回**估算**占用（docs/design/20-context.md §2.1，2026-12）：窗口取**当前激活模型**目录
  // （与 GET /settings/llm 同一条解析），tokens 由 pi 的估算器现算并置 `estimated: true`。
  // 测试里进程级单例读隔离 HOME，激活模型由 provider env key 摆上。
  it("有激活模型 → 历史响应带 contextUsage（估算值 + estimated 标记 + 正数窗口）", async () => {
    openProject();
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const frames = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "你好" })));
    const sessionId = (frames.find((f) => f.event === "session")!.data as { session_id: string }).session_id;

    process.env.DEEPSEEK_API_KEY = "chat-test-key"; // 内置目录里唯一的可用模型来源（本机同名 key 已被 beforeEach 清掉）
    resetModelRuntime(); // 单例重建：新 HOME / 新 env 后必须重新建目录快照
    const res = await app.request(`/api/v1/chat/sessions/${sessionId}/messages`, { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    // 有真实消息 ⇒ 估算值 > 0；标记必须为 true（估算不得冒充实测）
    expect(data.contextUsage.tokens).toBeGreaterThan(0);
    expect(data.contextUsage.percent).toBeGreaterThan(0);
    expect(data.contextUsage.estimated).toBe(true);
    expect(data.contextUsage.contextWindow).toBeGreaterThan(0);
  });

  it("历史估算与实时实测分得开：turn_end / agent_end 帧不带 estimated 键", async () => {
    openProject();
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const frames = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "你好" })));

    const turnEnd = frames.find((f) => f.event === "turn_end")?.data as {
      contextUsage?: Record<string, unknown>;
    };
    expect(turnEnd.contextUsage).toBeDefined();
    expect("estimated" in (turnEnd.contextUsage ?? {})).toBe(false);
  });

  it("无激活模型 → 历史响应不含 contextUsage 键（不给 0）", async () => {
    openProject();
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const frames = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "你好" })));
    const sessionId = (frames.find((f) => f.event === "session")!.data as { session_id: string }).session_id;

    // 前置：隔离 HOME + 无 provider env key ⇒ 进程级单例里没有任何可用模型（本机 key 请一并清理）
    expect(await (await getModelRuntime()).getAvailable()).toHaveLength(0);
    const res = await app.request(`/api/v1/chat/sessions/${sessionId}/messages`, { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect("contextUsage" in data).toBe(false);
  });
});

// ============ 分支元数据 / 预览 / 从旧分支继续（2026-12） ============

describe("GET branches / messages?leaf / POST branch_from", () => {
  const USAGE = {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
  const userMessage = (content: string): UserMessage => ({ role: "user", content, timestamp: 1_700_000_000_000 });
  const assistantMessage = (text: string): AssistantMessage => ({
    role: "assistant",
    content: [{ type: "text", text }],
    api: "openai-completions",
    provider: "faux",
    model: "faux-1",
    usage: USAGE,
    stopReason: "stop",
    timestamp: 1_700_000_000_000,
  });

  /** 旧分支（旧问题 / 旧回答）+ 活动分支（新问题 / 新回答）：模拟 edit / regenerate 的 user 兄弟 */
  function seedSiblingSession(project: ProjectContext): {
    sessionId: string;
    oldUserId: string;
    oldAssistantId: string;
    newUserId: string;
    newAssistantId: string;
  } {
    const sessionsDir = join(project.root, "sessions");
    mkdirSync(sessionsDir, { recursive: true });
    const manager = SessionManager.create(project.root, sessionsDir);
    const oldUserId = manager.appendMessage(userMessage("旧问题"));
    const oldAssistantId = manager.appendMessage(assistantMessage("旧回答"));
    manager.resetLeaf();
    const newUserId = manager.appendMessage(userMessage("新问题"));
    const newAssistantId = manager.appendMessage(assistantMessage("新回答"));
    return { sessionId: manager.getSessionId(), oldUserId, oldAssistantId, newUserId, newAssistantId };
  }

  it("活动分支带 branchPoints；?leaf= 预览旧分支且不改变 active / 不返回占用", async () => {
    const project = openProject();
    const fixture = seedSiblingSession(project);
    process.env.DEEPSEEK_API_KEY = "chat-test-key";
    resetModelRuntime();
    const app = buildApp(createChatRoutes());

    const active = await app.request(`/api/v1/chat/sessions/${fixture.sessionId}/messages`, { headers: HOST_HEADERS });
    expect(active.status).toBe(200);
    const activeData = (await active.json()).data;
    expect(activeData.leafId).toBe(fixture.newAssistantId);
    expect(activeData.activeLeafId).toBe(fixture.newAssistantId);
    expect(activeData.contextUsage).toBeTruthy(); // 活动分支保留占用
    expect(activeData.branchPoints).toEqual([
      {
        messageId: fixture.newUserId,
        alternatives: [
          {
            leafId: fixture.oldAssistantId,
            questionPreview: "旧问题",
            answerPreview: "旧回答",
            continuable: true,
            createdAt: expect.any(String),
          },
        ],
      },
    ]);

    const branches = await app.request(`/api/v1/chat/sessions/${fixture.sessionId}/branches`, {
      headers: HOST_HEADERS,
    });
    expect(branches.status).toBe(200);
    const branchesData = (await branches.json()).data;
    expect(branchesData).toEqual({
      leafId: fixture.newAssistantId,
      activeLeafId: fixture.newAssistantId,
      branchPoints: activeData.branchPoints,
    });

    const preview = await app.request(
      `/api/v1/chat/sessions/${fixture.sessionId}/messages?leaf=${fixture.oldAssistantId}`,
      { headers: HOST_HEADERS },
    );
    expect(preview.status).toBe(200);
    const previewData = (await preview.json()).data;
    expect(previewData.leafId).toBe(fixture.oldAssistantId);
    expect(previewData.activeLeafId).toBe(fixture.newAssistantId);
    expect(previewData.messages.map((m: { content: string }) => m.content)).toEqual(["旧问题", "旧回答"]);
    expect("contextUsage" in previewData).toBe(false); // 预览不冒充活动上下文占用
    expect(previewData.branchPoints[0].messageId).toBe(fixture.oldUserId);

    const unknown = await app.request(`/api/v1/chat/sessions/${fixture.sessionId}/messages?leaf=missing`, {
      headers: HOST_HEADERS,
    });
    expect(unknown.status).toBe(400);
    expect((await unknown.json()).error.code).toBe("BRANCH_TARGET_MISSING");
  });

  it("branch_from：从旧分支继续 → 新消息挂在旧末端下，旧分支留档，branchPoints 更新", async () => {
    const project = openProject();
    const fixture = seedSiblingSession(project);
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("续写回答")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const frames = await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({ message: "从旧分支继续", session_id: fixture.sessionId, branch_from: fixture.oldAssistantId }),
      ),
    );
    expect(frames.some((frame) => frame.event === "agent_end")).toBe(true);

    const texts = env.requests[0]!.messages.map((message) => JSON.stringify(message.content)).join("\n");
    expect(texts).toContain("旧问题");
    expect(texts).toContain("旧回答");
    expect(texts).toContain("从旧分支继续");
    expect(texts).not.toContain("新问题");
    expect(texts).not.toContain("新回答");

    const history = await app.request(`/api/v1/chat/sessions/${fixture.sessionId}/messages`, { headers: HOST_HEADERS });
    const historyData = (await history.json()).data;
    expect(historyData.messages.map((m: { content: string }) => m.content)).toEqual([
      "旧问题",
      "旧回答",
      "从旧分支继续",
      "续写回答",
    ]);

    const branches = await app.request(`/api/v1/chat/sessions/${fixture.sessionId}/branches`, {
      headers: HOST_HEADERS,
    });
    const branchesData = (await branches.json()).data;
    expect(branchesData.branchPoints).toHaveLength(1);
    const branchPoint = branchesData.branchPoints[0];
    expect(branchPoint.messageId).toBe(fixture.oldUserId);
    expect(branchPoint.alternatives).toHaveLength(1);
    const alternative = branchPoint.alternatives[0];
    // leafId 是分支末端条目（可能是 assistant 之后的 label / session_info；投影仍只出可见消息）
    expect(alternative.leafId).not.toBe(fixture.oldAssistantId);
    expect(alternative.questionPreview).toBe("新问题");
    expect(alternative.answerPreview).toBe("新回答");
    expect(alternative.continuable).toBe(true);
    expect(alternative.createdAt).toEqual(expect.any(String));
    const alternativePreview = await app.request(
      `/api/v1/chat/sessions/${fixture.sessionId}/messages?leaf=${alternative.leafId}`,
      { headers: HOST_HEADERS },
    );
    expect(alternativePreview.status).toBe(200);
    expect((await alternativePreview.json()).data.messages.map((m: { content: string }) => m.content)).toEqual([
      "新问题",
      "新回答",
    ]);

    const opened = await readProjectSession(project.root, fixture.sessionId);
    const roles = (opened?.entries ?? []).flatMap((entry) =>
      entry.type === "message" ? [(entry.message as { role?: string }).role] : [],
    );
    expect(roles.filter((role) => role === "user" || role === "assistant")).toHaveLength(6); // 三条分支的六条消息都在盘上
  });

  it("branch_from 校验：未知目标 / 与 branch 或一次性 context 互斥 → 400", async () => {
    const project = openProject();
    const fixture = seedSiblingSession(project);
    const env = await createFauxEnv();
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const missing = await app.request(
      "/api/v1/chat",
      postChat({ message: "继续", session_id: fixture.sessionId, branch_from: "missing" }),
    );
    expect(missing.status).toBe(400);
    expect((await missing.json()).error.code).toBe("BRANCH_TARGET_MISSING");

    const both = await app.request(
      "/api/v1/chat",
      postChat({ message: "继续", session_id: fixture.sessionId, branch: "edit", branch_from: fixture.oldAssistantId }),
    );
    expect(both.status).toBe(400);
    expect((await both.json()).error.code).toBe("VALIDATION_ERROR");

    const noSession = await app.request("/api/v1/chat", postChat({ message: "继续", branch_from: "entry-1" }));
    expect(noSession.status).toBe(400);
    expect((await noSession.json()).error.code).toBe("VALIDATION_ERROR");

    const completion = await app.request(
      "/api/v1/chat",
      postChat({
        message: "继续",
        session_id: fixture.sessionId,
        branch_from: fixture.oldAssistantId,
        context: { completion: { chapter_id: "ch-1", before_cursor: "" } },
      }),
    );
    expect(completion.status).toBe(400);
    expect((await completion.json()).error.code).toBe("VALIDATION_ERROR");

    // system 首条 / 悬空 toolCall：预览与继续都应 400（预览 leaf 也拒绝 system）
    const sessionsDir = join(project.root, "sessions");
    mkdirSync(sessionsDir, { recursive: true });
    const manager = SessionManager.create(project.root, sessionsDir);
    const systemId = manager.appendMessage({
      role: "system",
      content: [{ type: "text", text: "sys" }],
      timestamp: 1_700_000_000_000,
    } satisfies SystemMessage);
    manager.appendMessage(userMessage("用工具"));
    const danglingAssistantId = manager.appendMessage({
      ...assistantMessage(""),
      content: [{ type: "toolCall", id: "call-1", name: "get_outline", arguments: {} }],
      stopReason: "toolUse",
    } satisfies AssistantMessage);
    const dangerousSessionId = manager.getSessionId();

    const systemLeaf = await app.request(
      `/api/v1/chat/sessions/${dangerousSessionId}/messages?leaf=${systemId}`,
      { headers: HOST_HEADERS },
    );
    expect(systemLeaf.status).toBe(400);
    expect((await systemLeaf.json()).error.code).toBe("BRANCH_TARGET_MISSING");

    const dangling = await app.request(
      "/api/v1/chat",
      postChat({ message: "继续", session_id: dangerousSessionId, branch_from: danglingAssistantId }),
    );
    expect(dangling.status).toBe(400);
    expect((await dangling.json()).error.code).toBe("BRANCH_TARGET_MISSING");
  });
});

// ============ GET .../messages/:messageId/thinking ============

describe("GET 思维链全文", () => {
  it("blockIndex 非法 → 400 VALIDATION_ERROR；未知会话 → 404 SESSION_NOT_FOUND", async () => {
    openProject();
    const app = buildApp(createChatRoutes());
    const bad = await app.request("/api/v1/chat/sessions/s1/messages/m1/thinking", { headers: HOST_HEADERS });
    expect(bad.status).toBe(400);
    const missing = await app.request("/api/v1/chat/sessions/s1/messages/m1/thinking?blockIndex=0", {
      headers: HOST_HEADERS,
    });
    expect(missing.status).toBe(404);
    expect((await missing.json()).error.code).toBe("SESSION_NOT_FOUND");
  });

  it("thinking 块 → 200 全文；非 thinking 块/越界 → 404 THINKING_NOT_FOUND", async () => {
    openProject();
    const env = await createFauxEnv();
    const longThinking = "思".repeat(1000);
    scripted(env, [() => fauxAssistantMessage([fauxThinking(longThinking), fauxText("结论")])]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const frames = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "想想" })));
    const sessionId = (frames.find((f) => f.event === "session")!.data as { session_id: string }).session_id;

    const messages = await (
      await app.request(`/api/v1/chat/sessions/${sessionId}/messages`, { headers: HOST_HEADERS })
    ).json();
    const assistant = messages.data.messages.find((m: { role: string }) => m.role === "assistant");
    const blockIndex = assistant.thinking[0].blockIndex;

    const ok = await app.request(
      `/api/v1/chat/sessions/${sessionId}/messages/${assistant.id}/thinking?blockIndex=${blockIndex}`,
      { headers: HOST_HEADERS },
    );
    expect(ok.status).toBe(200);
    expect((await ok.json()).data.thinking).toBe(longThinking);

    const textBlock = await app.request(
      `/api/v1/chat/sessions/${sessionId}/messages/${assistant.id}/thinking?blockIndex=${blockIndex + 1}`,
      { headers: HOST_HEADERS },
    );
    expect(textBlock.status).toBe(404);
    expect((await textBlock.json()).error.code).toBe("THINKING_NOT_FOUND");
  });
});

// ============ DELETE /api/v1/chat/sessions/:id ============

describe("DELETE /chat/sessions/:id", () => {
  it("未知会话 → 404 SESSION_NOT_FOUND；已删除 → 列表不再收录 + 重复删除 404", async () => {
    openProject();
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("回复")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const frames = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "你好" })));
    const sessionId = (frames.find((f) => f.event === "session")!.data as { session_id: string }).session_id;

    const unknown = await app.request("/api/v1/chat/sessions/nope", { method: "DELETE", headers: HOST_HEADERS });
    expect(unknown.status).toBe(404);

    const deleted = await app.request(`/api/v1/chat/sessions/${sessionId}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ success: true, data: { deleted: true } });

    const again = await app.request(`/api/v1/chat/sessions/${sessionId}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(again.status).toBe(404);

    const list = await (await app.request("/api/v1/chat/sessions", { headers: HOST_HEADERS })).json();
    expect(list.data.sessions).toEqual([]);
  });

  it("在途流 → 409 SESSION_BUSY；流结束后可删（200）", async () => {
    openProject();
    const env = await createFauxEnv();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    scripted(env, [
      async () => {
        await gate;
        return fauxAssistantMessage("慢回复");
      },
    ]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    // 第一轮：先建会话
    scripted(env, [() => fauxAssistantMessage("快")]);
    const first = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "建会话" })));
    const sessionId = (first.find((f) => f.event === "session")!.data as { session_id: string }).session_id;

    // 第二轮（同一会话）：挂起中 → DELETE 409
    appendScripted(env, [
      async () => {
        await gate;
        return fauxAssistantMessage("慢回复");
      },
    ]);
    const pendingResponse = await app.request("/api/v1/chat", postChat({ message: "慢问题", session_id: sessionId }));
    expect(pendingResponse.status).toBe(200);
    const drain = readSseFrames(pendingResponse);
    await waitFor(() => env.requests.length >= 2);

    const busy = await app.request(`/api/v1/chat/sessions/${sessionId}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(busy.status).toBe(409);
    expect((await busy.json()).error.code).toBe("SESSION_BUSY");

    release();
    await drain;
    const after = await app.request(`/api/v1/chat/sessions/${sessionId}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(after.status).toBe(200);
  });
});

// ============ POST /api/v1/chat（开流前校验） ============

describe("POST /chat 开流前校验（JSON 错误，非 SSE）", () => {
  it("无当前项目 → 409 NO_PROJECT_OPEN", async () => {
    const res = await buildApp(createChatRoutes()).request("/api/v1/chat", postChat({ message: "hi" }));
    expect(res.status).toBe(409);
  });

  it("请求体非法（缺 message / 未知字段）→ 400 VALIDATION_ERROR", async () => {
    openProject();
    const app = buildApp(createChatRoutes());
    expect((await app.request("/api/v1/chat", postChat({}))).status).toBe(400);
    expect((await app.request("/api/v1/chat", postChat({ message: "hi", nope: 1 }))).status).toBe(400);
  });

  it("未配置凭据 → 400 LLM_API_KEY_MISSING", async () => {
    openProject();
    const factory = await createUncredentialedFactory();
    const res = await buildApp(createChatRoutes({ runtimeFactory: factory })).request(
      "/api/v1/chat",
      postChat({ message: "hi" }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("LLM_API_KEY_MISSING");
  });

  it("session_id 未知 → 404 SESSION_NOT_FOUND", async () => {
    openProject();
    const env = await createFauxEnv();
    const res = await buildApp(createChatRoutes({ runtimeFactory: env.factory })).request(
      "/api/v1/chat",
      postChat({ message: "hi", session_id: "no-such-session" }),
    );
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("SESSION_NOT_FOUND");
  });

  it("单项目单在途流 → 409 CHAT_BUSY", async () => {
    openProject();
    const env = await createFauxEnv();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    scripted(env, [
      async () => {
        await gate;
        return fauxAssistantMessage("慢");
      },
    ]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const first = await app.request("/api/v1/chat", postChat({ message: "一" }));
    expect(first.status).toBe(200);
    const drain = readSseFrames(first);
    await waitFor(() => env.requests.length >= 1);

    const second = await app.request("/api/v1/chat", postChat({ message: "二" }));
    expect(second.status).toBe(409);
    expect((await second.json()).error.code).toBe("CHAT_BUSY");

    release();
    await drain;
    // 释放后可再次发送
    scripted(env, [() => fauxAssistantMessage("二")]);
    const third = await app.request("/api/v1/chat", postChat({ message: "三" }));
    expect(third.status).toBe(200);
    await readSseFrames(third);
  });
});

// ============ POST /api/v1/chat（SSE 事件集） ============

describe("POST /chat SSE 事件集与过滤", () => {
  it("心跳：流存活期间周期性发 ping（空载荷），首帧仍为 session", async () => {
    openProject();
    const env = await createFauxEnv();
    // 响应挂起 60ms 再返回：期间心跳（5ms 间隔）应发出多帧 ping
    scripted(env, [
      () => new Promise((resolve) => setTimeout(() => resolve(fauxAssistantMessage("慢答")), 60)) as never,
    ]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory, heartbeat: { minMs: 5, maxMs: 5 } }));

    const frames = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "心跳测试" })));
    const pings = frames.filter((f) => f.event === "ping");
    expect(pings.length).toBeGreaterThan(0);
    expect(pings.every((f) => JSON.stringify(f.data) === "{}")).toBe(true);
    expect(frames[0]!.event).toBe("session");
    expect(frames.at(-1)!.event).toBe("agent_end");
  });

  it("首帧 session + 事件序列 + 无 partial 泄漏 + AUTO 工具 details 不下发", async () => {
    openProject();
    const env = await createFauxEnv();
    scripted(env, [
      () => fauxAssistantMessage([fauxText("让我看看大纲。"), fauxToolCall("get_outline", {})]),
      () => fauxAssistantMessage("大纲已读取。"),
    ]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const frames = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "看下大纲" })));
    const names = frames.map((f) => f.event);
    expect(names[0]).toBe("session");
    expect(names).toContain("agent_start");
    expect(names).toContain("turn_start");
    expect(names).toContain("message_start");
    expect(names).toContain("message_update");
    expect(names).toContain("message_end");
    expect(names).toContain("tool_execution_start");
    expect(names).toContain("tool_execution_end");
    expect(names).toContain("turn_end");
    expect(names[names.length - 1]).toBe("agent_end");

    // 会话 id 首帧回给客户端
    const sessionFrame = frames[0].data as { session_id: string };
    expect(sessionFrame.session_id).toMatch(/[a-zA-Z0-9_-]{4,}/);

    // 事件表之外的内部状态事件不转发
    for (const dropped of ["entry_appended", "queue_update", "session_info_changed", "agent_settled"]) {
      expect(names).not.toContain(dropped);
    }

    // `partial` 大对象不泄漏（含消息快照）
    for (const frame of frames) {
      expect(collectKeys(frame).has("partial")).toBe(false);
    }

    // message_update：assistant 增量 + 工具调用元数据（id/toolName）
    const update = frames.find(
      (f) => f.event === "message_update" && (f.data as { assistantMessageEvent: { type: string } }).assistantMessageEvent.type === "toolcall_start",
    );
    expect(update).toBeDefined();
    const delta = (update!.data as { assistantMessageEvent: { id?: string; toolName?: string } }).assistantMessageEvent;
    expect(delta.toolName).toBe("get_outline");
    expect(typeof delta.id).toBe("string");

    // AUTO 工具：result 只有 content，details 不下发
    const toolEnd = frames.find((f) => f.event === "tool_execution_end")!;
    const toolData = toolEnd.data as { toolName: string; isError: boolean; result: Record<string, unknown> };
    expect(toolData.toolName).toBe("get_outline");
    expect(toolData.isError).toBe(false);
    expect(toolData.result.details).toBeUndefined();
    expect(toolData.result.content).toBeDefined();

    // agent_end 无错误信息（正常结束）
    const agentEnd = frames[frames.length - 1].data as { stopReason?: string; errorMessage?: string };
    expect(agentEnd.stopReason).toBeUndefined();

    // 占用条口径：turn_end / agent_end 带 contextUsage（tokens 可能为 null，字段存在即可）
    const turnEnd = frames.find((f) => f.event === "turn_end")!.data as { contextUsage?: unknown };
    expect(turnEnd.contextUsage).toBeDefined();
  });

  it("PROPOSAL 工具：tool_execution_end 的 details 携带提案载荷 + 入仓", async () => {
    const project = openProject();
    const env = await createFauxEnv();
    scripted(env, [
      () => fauxAssistantMessage([fauxToolCall("propose_create_entity", { type: "character", name: "AI 提案角色" })]),
      () => fauxAssistantMessage("已提交提案，请确认。"),
    ]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const frames = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "新建一个角色" })));
    const toolEnd = frames.find((f) => f.event === "tool_execution_end")!;
    const data = toolEnd.data as {
      toolName: string;
      result: { content: unknown; details?: { proposal_id: string; type: string; preview: Record<string, unknown> } };
    };
    expect(data.toolName).toBe("propose_create_entity");
    expect(data.result.details).toBeDefined();
    expect(data.result.details!.type).toBe("propose_create_entity");
    expect(data.result.details!.proposal_id).toMatch(/^prop_/);
    expect(typeof data.result.details!.preview.summary).toBe("string");

    // 入仓（confirm 路由与对话链路同仓消费）
    expect(defaultProposalStore.get(data.result.details!.proposal_id, project.config.id)).not.toBeNull();
  });

  it("模型/提示词注入：内核提示词 + 项目 AGENTS.md（仅项目根）+ 聚焦段进用户消息", async () => {
    const project = openProject();
    writeFileSync(join(project.root, "AGENTS.md"), "PROJECT_RULE_TOKEN 力量体系：练气→筑基");
    const entity = createEntity(project.db, { type: "character", name: "阿强", data: { tags: ["剑"] } });
    writeOutlineFile(project.root, focusOutline());
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({
          message: "本轮问题",
          context: { focus_entity_id: entity.id, focus_node_id: "sc-focus" },
        }),
      ),
    );

    const request = env.requests[0]!;
    // pi 0.86 起提供商入参是 TranscriptContext：提示词在 messages 的 system 消息里（不再有顶层 systemPrompt）
    const systemPrompt = getCurrentSystemPrompt(request.messages);
    expect(systemPrompt).toContain("创作顾问"); // 内核提示词
    expect(systemPrompt).toContain("PROJECT_RULE_TOKEN"); // 项目规则（<project_instructions>）
    const userTexts = request.messages
      .filter((m) => m.role === "user")
      .map((m) => JSON.stringify(m.content))
      .join("\n");
    expect(userTexts).toContain("本轮问题");
    // 聚焦注入正向路径：实体 + 大纲节点都以「当前聚焦」段进入**本轮用户消息**（不是 system）
    expect(userTexts).toContain("当前聚焦");
    expect(userTexts).toContain("阿强");
    expect(userTexts).toContain("灵根测试失败");
    // 聚焦内容只能在本轮消息（内核提示词里的「当前聚焦」字样是行为准则第 6 条，不代表注入）
    expect(systemPrompt).not.toContain("阿强");
    expect(systemPrompt).not.toContain("灵根测试失败");
  });

  it("聚焦上下文：两项皆无效（已删除/未知）时不注入聚焦段", async () => {
    openProject();
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({ message: "无聚焦本轮", context: { focus_entity_id: "char-missing", focus_node_id: "sc-404" } }),
      ),
    );
    const userTexts = env.requests[0]!.messages
      .filter((m) => m.role === "user")
      .map((m) => JSON.stringify(m.content))
      .join("\n");
    expect(userTexts).toContain("无聚焦本轮");
    expect(userTexts).not.toContain("当前聚焦");
  });

  it("聚焦章注入正文节选（节选标注 + 截断到 2000 字符）；非章/无正文维持现状", () => {
 // 直接调 buildFocusText（SSE 链路已在上一例覆盖；本卡只验注入内容与截断长度）
    const project = openProject();
    writeOutlineFile(project.root, focusOutline());
    const longText = "甲".repeat(FOCUS_CHAPTER_EXCERPT_CHARS + 500);
    upsertDocument(project.db, {
      ownerKind: "chapter",
      ownerId: "ch-1",
      content: "[]",
      contentText: longText,
      now: "2026-08-01T10:00:00Z",
    });

    const focused = buildFocusText(project, { focus_node_id: "ch-1" })!;
    expect(focused).toContain("大纲节点：chapter「第一章」");
    expect(focused).toContain("正文（节选，完整正文请用 get_chapter_text 读取）：");
    expect(focused).toContain("甲".repeat(FOCUS_CHAPTER_EXCERPT_CHARS)); // 前 2000 字符在内
    expect(focused).not.toContain("甲".repeat(FOCUS_CHAPTER_EXCERPT_CHARS + 1)); // 第 2001 字符已被截断

 // 场景节点：不注入正文（正文只挂章）
    const scene = buildFocusText(project, { focus_node_id: "sc-focus" })!;
    expect(scene).toContain("大纲节点：scene「灵根测试失败」");
    expect(scene).not.toContain("节选");

 // 未写过正文的章：不注入正文段
    const empty = buildFocusText(project, { focus_node_id: "ch-2" })!;
    expect(empty).toContain("大纲节点：chapter「第二章」");
    expect(empty).not.toContain("节选");
  });

  it("聚焦章注入「实际摘要」（data.result_summary）：在计划摘要之后、正文节选之前", () => {
    const project = openProject();
    const tree = focusOutline();
    const chapter = tree.children[0]!.children![0]!;
    chapter.summary = "主角被逐出宗门";
    chapter.data = { result_summary: "主角拿到断剑" };
    writeOutlineFile(project.root, tree);
    upsertDocument(project.db, {
      ownerKind: "chapter",
      ownerId: "ch-1",
      content: "[]",
      contentText: "正文开头",
      now: "2026-08-01T10:00:00Z",
    });

    const focused = buildFocusText(project, { focus_node_id: "ch-1" })!;
    expect(focused).toContain("摘要：主角被逐出宗门\n实际摘要：主角拿到断剑");
    expect(focused.indexOf("实际摘要")).toBeLessThan(focused.indexOf("正文（节选"));
  });

  it("聚焦章无实际摘要（缺省 / 空串）→ 不注入该段", () => {
    const project = openProject();
    writeOutlineFile(project.root, focusOutline());
    expect(buildFocusText(project, { focus_node_id: "ch-1" })!).not.toContain("实际摘要");

 // 空串 = 无摘要（同 propose_update_outline_node 口径）
    const tree = focusOutline();
    tree.children[0]!.children![0]!.data = { result_summary: "" };
    writeOutlineFile(project.root, tree);
    expect(buildFocusText(project, { focus_node_id: "ch-1" })!).not.toContain("实际摘要");
  });

  // ============ 推演边界集合注入（契约 docs/design/20-context.md §2） ============

  /** 推演注入测试用大纲树：卷一[血夜 ch-1, 晨曦 ch-2, 归途 ch-3] + 卷二[远行 ch-4, 尾声 ch-5] */
  function deductionOutline(): OutlineFileTree {
    const chapter = (id: string, title: string, summary?: string) => ({
      id,
      type: "chapter" as const,
      title,
      updated_at: "2026-08-01T10:00:00Z",
      ...(summary === undefined ? {} : { summary }),
      children: [],
    });
    return {
      id: "root",
      type: "root",
      schema_version: SCHEMA_VERSION,
      children: [
        {
          id: "vol-1",
          type: "volume",
          title: "第一卷",
          updated_at: "2026-08-01T10:00:00Z",
          children: [chapter("ch-1", "血夜"), chapter("ch-2", "晨曦", "摘要不该被注入"), chapter("ch-3", "归途")],
        },
        {
          id: "vol-2",
          type: "volume",
          title: "第二卷",
          updated_at: "2026-08-01T10:00:00Z",
          children: [chapter("ch-4", "远行"), chapter("ch-5", "尾声")],
        },
      ],
    };
  }

  /** 推演注入测试项目：写盘 project.json（deduction_nodes）→ 重读入内存 config（与真实打开流程同口径） */
  function deductionProject(nodeIds: string[]): ProjectContext {
    const project = openProject();
    writeOutlineFile(project.root, deductionOutline());
    writeProjectFile(project.root, { ...readProjectFile(project.root)!, deduction_nodes: nodeIds });
    project.config = readProjectFile(project.root)!;
    return project;
  }

  /** 软删大纲节点（测试直写 outline.json；读侧过滤口径 = 不变式 6） */
  function softDeleteOutlineNode(root: string, nodeId: string): void {
    const tree = readOutlineFile(root);
    const node = findOutlineNode(tree, nodeId);
    expect(node).toBeDefined();
    node!.deleted = true;
    writeOutlineFile(root, tree);
  }

  it("推演注入：无标记（project.json 缺字段）/ 未带 focus_deduction → 不注入该段", () => {
    const project = deductionProject([]);
    expect(buildFocusText(project, { focus_deduction: true })).toBeUndefined(); // 仅此一项且无标记 → 整段不注入
    expect(buildFocusText(project, { focus_node_id: "ch-1" })!).not.toContain("推演"); // 不带布尔标记 → 维持现状
  });

  it("推演注入：单标记 → 口径说明 + 一行标记（角色 · 章号 · 标题）；无区间段", () => {
    const project = deductionProject(["ch-3"]);
    const text = buildFocusText(project, { focus_deduction: true })!;
    expect(text).toContain("推演边界集合");
    expect(text).toContain("单标记 = 开放式讨论");
    expect(text).toContain("get_deduction_marks");
    expect(text).toContain("1. 推演边界 · 第3章 · 归途"); // 角色/章号来自 shared 派生，不手抄
    expect(text).not.toContain("相邻区间："); // 开放式发散没有区间
  });

  it("推演注入：多标记 → start/node/end 三行 + 相邻区间（跨越章数 · 已写章数）；不注入章摘要与正文", () => {
    const project = deductionProject(["ch-5", "ch-1", "ch-4"]); // 乱序入参 → 树序输出
    upsertDocument(project.db, {
      ownerKind: "chapter",
      ownerId: "ch-2",
      content: "[]",
      contentText: "正文不该被注入",
      now: "2026-08-01T10:00:00Z",
    });
    const text = buildFocusText(project, { focus_deduction: true })!;
    expect(text).toContain("1. 边界起点 · 第1章 · 血夜");
    expect(text).toContain("2. 边界 2 · 第4章 · 远行");
    expect(text).toContain("3. 边界终点 · 第5章 · 尾声");
    // 区间 = 相邻标记之间（不含两端）：1→2 跨 ch-2 / ch-3（ch-2 已写正文）
    expect(text).toContain("边界起点（第1章）→ 边界 2（第4章）：跨越 2 章 · 已写 1 章");
    expect(text).toContain("边界 2（第4章）→ 边界终点（第5章）：跨越 0 章 · 已写 0 章");
    // 不注入章摘要 / 区间内中间章清单 / 正文（区间明细走工具）
    expect(text).not.toContain("摘要不该被注入");
    expect(text).not.toContain("正文不该被注入");
    expect(text).not.toContain("晨曦");
  });

  it("推演注入：标记全部失效（不存在 id / 场景 / 软删章）→ 静默省略，不影响其余 focus 项", () => {
    const project = deductionProject(["ch-404", "ch-3"]);
    softDeleteOutlineNode(project.root, "ch-3");
    expect(buildFocusText(project, { focus_deduction: true })).toBeUndefined();
  });

  it("推演注入：与 focus_node_id 并存 → 两段都在（无效 focus 项只跳过自身）", () => {
    const project = deductionProject(["ch-1"]);
    const both = buildFocusText(project, { focus_node_id: "ch-2", focus_deduction: true })!;
    expect(both).toContain("大纲节点：chapter「晨曦」");
    expect(both).toContain("1. 推演边界 · 第1章 · 血夜");
    // 节点项失效（不存在）时推演段照旧注入
    const onlyDeduction = buildFocusText(project, { focus_node_id: "ch-404", focus_deduction: true })!;
    expect(onlyDeduction).not.toContain("大纲节点：");
    expect(onlyDeduction).toContain("1. 推演边界 · 第1章 · 血夜");
  });

  it("续聊：携带 session_id → 历史喂回模型（第二轮请求含首轮消息）", async () => {
    openProject();
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("第一答")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const first = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "第一问" })));
    const sessionId = (first.find((f) => f.event === "session")!.data as { session_id: string }).session_id;

    scripted(env, [() => fauxAssistantMessage("第二答")]);
    const second = await readSseFrames(
      await app.request("/api/v1/chat", postChat({ message: "第二问", session_id: sessionId })),
    );
    expect((second.find((f) => f.event === "session")!.data as { session_id: string }).session_id).toBe(sessionId);

    const secondRequest = env.requests[1]!;
    const texts = secondRequest.messages.map((m) => JSON.stringify(m.content)).join("\n");
    expect(texts).toContain("第一问");
    expect(texts).toContain("第二问");
  });

  it("branch=edit：回退到最后一轮 user 之前重跑；旧回答留档但不再进上下文 / 历史", async () => {
    const project = openProject();
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("旧回答")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const first = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "旧问题" })));
    const sessionId = (first.find((f) => f.event === "session")!.data as { session_id: string }).session_id;

    appendScripted(env, [() => fauxAssistantMessage("新回答")]);
    const second = await readSseFrames(
      await app.request("/api/v1/chat", postChat({ message: "新问题", session_id: sessionId, branch: "edit" })),
    );
    expect((second.find((f) => f.event === "session")!.data as { session_id: string }).session_id).toBe(sessionId);

    // 模型只看到新分支：旧问题 / 旧回答都不在上下文里
    const texts = env.requests[1]!.messages.map((m) => JSON.stringify(m.content)).join("\n");
    expect(texts).toContain("新问题");
    expect(texts).not.toContain("旧问题");
    expect(texts).not.toContain("旧回答");

    // 历史 = 新分支（T07 口径）
    const history = await app.request(`/api/v1/chat/sessions/${sessionId}/messages`, { headers: HOST_HEADERS });
    const { data } = await history.json();
    expect(data.messages.map((m: { content: string }) => m.content)).toEqual(["新问题", "新回答"]);

    // 旧分支留档：文件里仍是两轮对话（不重写、不删除）
    const opened = await readProjectSession(project.root, sessionId);
    const roles = (opened?.entries ?? []).flatMap((entry) =>
      entry.type === "message" ? [(entry.message as { role?: string }).role] : [],
    );
    expect(roles.filter((role) => role === "user" || role === "assistant")).toHaveLength(4);
  });

  it("branch=regenerate：用最后一条 user 原文重跑，同一问题只出现一次", async () => {
    openProject();
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("第一版")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const first = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "同一问题" })));
    const sessionId = (first.find((f) => f.event === "session")!.data as { session_id: string }).session_id;

    appendScripted(env, [() => fauxAssistantMessage("第二版")]);
    await readSseFrames(
      await app.request("/api/v1/chat", postChat({ message: "", session_id: sessionId, branch: "regenerate" })),
    );

    const texts = env.requests[1]!.messages.map((m) => JSON.stringify(m.content)).join("\n");
    expect(texts.match(/同一问题/g)).toHaveLength(1);
    expect(texts).not.toContain("第一版");

    const history = await app.request(`/api/v1/chat/sessions/${sessionId}/messages`, { headers: HOST_HEADERS });
    const { data } = await history.json();
    expect(data.messages.map((m: { content: string }) => m.content)).toEqual(["同一问题", "第二版"]);
  });

  it("上一轮 assistant 未落盘（叶子就是 user 消息）→ 重跑不产生重复 user", async () => {
    const project = openProject();
    const sessionsDir = join(project.root, "sessions");
    mkdirSync(sessionsDir, { recursive: true });
    const systemMessage = (text: string): SystemMessage => ({
      role: "system",
      content: [{ type: "text", text }],
      timestamp: 1_700_000_000_000,
    });
    const userMessage = (content: string): UserMessage => ({ role: "user", content, timestamp: 1_700_000_000_000 });
    // 首条 system entry + 一条 user entry，**没有 assistant**：叶子就是那条 user 消息（navigateTree 目标本身）
    const manager = SessionManager.create(project.root, sessionsDir);
    manager.appendMessage(systemMessage("sys"));
    manager.appendMessage(userMessage("唯一问题"));
    const sessionId = manager.getSessionId();

    const env = await createFauxEnv();
    appendScripted(env, [() => fauxAssistantMessage("重跑回答")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const frames = await readSseFrames(
      await app.request("/api/v1/chat", postChat({ message: "", session_id: sessionId, branch: "regenerate" })),
    );
    expect(frames.some((frame) => frame.event === "agent_end")).toBe(true);

    const texts = env.requests[0]!.messages.map((m) => JSON.stringify(m.content)).join("\n");
    expect(texts.match(/唯一问题/g)).toHaveLength(1);

    const history = await app.request(`/api/v1/chat/sessions/${sessionId}/messages`, { headers: HOST_HEADERS });
    const { data } = await history.json();
    expect(data.messages.map((m: { content: string }) => m.content)).toEqual(["唯一问题", "重跑回答"]);
  });

  it("branch 校验：缺 session_id / 空会话 / 与 context 互斥 → 400", async () => {
    const project = openProject();
    const env = await createFauxEnv();
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const noSession = await app.request("/api/v1/chat", postChat({ message: "x", branch: "edit" }));
    expect(noSession.status).toBe(400);
    expect((await noSession.json()).error.code).toBe("VALIDATION_ERROR");

    // 只有 assistant 条目的会话（文件确实落盘，但没有 user 消息可回退）
    const sessionsDir = join(project.root, "sessions");
    mkdirSync(sessionsDir, { recursive: true });
    const manager = SessionManager.create(project.root, sessionsDir);
    manager.appendMessage({
      role: "assistant",
      content: [{ type: "text", text: "没有提问的回答" }],
      api: "openai-completions",
      provider: "faux",
      model: "faux-1",
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "stop",
      timestamp: 1_700_000_000_000,
    } satisfies AssistantMessage);
    const emptySessionId = manager.getSessionId();
    const missing = await app.request(
      "/api/v1/chat",
      postChat({ message: "", session_id: emptySessionId, branch: "regenerate" }),
    );
    expect(missing.status).toBe(400);
    expect((await missing.json()).error.code).toBe("BRANCH_TARGET_MISSING");

    scripted(env, [() => fauxAssistantMessage("答")]);
    const first = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "问" })));
    const sessionId = (first.find((f) => f.event === "session")!.data as { session_id: string }).session_id;
    const both = await app.request(
      "/api/v1/chat",
      postChat({ message: "改", session_id: sessionId, branch: "edit", context: { focus_node_id: "ch-1" } }),
    );
    expect(both.status).toBe(400);
    expect((await both.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("断开取消：provider signal 被 abort + 未确认提案作废 + 在途登记释放", async () => {
    const project = openProject();
    const env = await createFauxEnv();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let providerSignal: AbortSignal | undefined;
    scripted(env, [
      async (_context, options) => {
        providerSignal = options?.signal as AbortSignal | undefined;
        await gate;
        return fauxAssistantMessage("迟到回复");
      },
    ]);
    defaultProposalStore.set(seedProposal(project, "prop_pending"));

    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const pending = await app.request("/api/v1/chat", postChat({ message: "慢问题" }));
    const reader = pending.body!.getReader();
    await reader.read(); // 触发流启动（首帧 session）
    await waitFor(() => env.requests.length >= 1);

    // 模拟客户端断开（刷新/断网）
    await reader.cancel().catch(() => {});

    await waitFor(() => providerSignal?.aborted === true);
    release();
    await waitFor(() => defaultProposalStore.size() === 0);

    // 在途登记已释放：同项目可再次发送（不再 409 CHAT_BUSY）
    scripted(env, [() => fauxAssistantMessage("新的回复")]);
    const again = await app.request("/api/v1/chat", postChat({ message: "再来" }));
    expect(again.status).toBe(200);
    await readSseFrames(again);
  });
});

// ============ 练习点评链路（注入 + 卡片 details 下发 + 落库） ============
//
// 契约：`docs/design/60-practice.md` §6（注入只给事实）、`docs/api/80-api-chat.md`
// （context.practice_sample_id / tool_execution_end 的 details 例外）、`docs/api/120-api-practice.md`「点评链路」。

/**
 * `docs/api/80-api-chat.md` 事件表登记的全部帧名——**帧集零新增**的断言基准
 * （新增帧名必须同步事件表，此处报红）。
 */
const DOCUMENTED_SSE_EVENTS = new Set([
  "session",
  "ping",
  "agent_start",
  "turn_start",
  "message_start",
  "message_end",
  "message_update",
  "tool_execution_start",
  "tool_execution_update",
  "tool_execution_end",
  "turn_end",
  "compaction_start",
  "compaction_end",
  "auto_retry_start",
  "auto_retry_end",
  "agent_end",
]);

/** 打开新的练习工作区（`kind = "practice"` + 预置作家）并设为当前工作区（chat 组不挂练习守卫） */
function openPracticeProject(): ProjectContext {
  const prev = getCurrentProject();
  if (prev) closeProject(prev);
  const project = initProject(makeTmpDir(), { kind: "practice", author_id: AUTHOR_IDS[0] });
  setCurrentProject(project);
  return project;
}

/** 本轮模型请求里的全部文本（正/负向断言同一个口径） */
function requestText(request: TranscriptContext): string {
  return JSON.stringify(request.messages);
}

/**
 * 本轮**用户消息**里的全部文本：注入段（`## 当前聚焦`）就在用户消息里，
 * 而 system 消息除内核提示词外还带工具 schema（工具描述里的字段名会污染标签类断言）⇒
 * 「注入段不给某行」这类断言必须收在用户消息上。
 */
function userMessageText(request: TranscriptContext): string {
  return request.messages
    .filter((m) => m.role === "user")
    .map((m) => JSON.stringify(m.content))
    .join("\n");
}

describe("练习点评链路：注入与卡片下发", () => {
  /** 范文 / 稿件里的独特长标记（断言「正文一字不进 prompt」用） */
  const SAMPLE_TEXT_MARK = "范文独有标记9c1f";
  const DRAFT_TEXT_MARK = "稿件独有标记7b2e";
  const SAMPLE_QUOTE = "范文原句。";
  const DRAFT_QUOTE = "我的仿写句。";

  /**
   * 建一份样本（含关联作品 / 片段说明 / 范文与用户稿），返回样本 id 与期望的注入事实行。
   * 注入只给事实（样本 id + 作家名 + 作品名 + 片段说明），口径 = docs/design/60-practice.md §8。
   */
  function seedPractice(project: ProjectContext, options: { workId?: string | null; excerptLabel?: string } = {}): {
    sampleId: string;
    workLine: string;
  } {
    const author = resolveAuthor(project.config.author_id)!;
    const workId = options.workId === undefined ? author.works[0]!.id : options.workId;
    const sample = createPracticeSample(project.db, {
      workId,
      excerptLabel: options.excerptLabel ?? "《受戒》节选",
      text: `${SAMPLE_QUOTE}${SAMPLE_TEXT_MARK}${SAMPLE_TEXT_MARK.repeat(40)}`,
    });
    updatePracticeSampleDraft(project.db, sample.id, `${DRAFT_QUOTE}${DRAFT_TEXT_MARK}${DRAFT_TEXT_MARK.repeat(40)}`);
    return {
      sampleId: sample.id,
      workLine: `作品：${workId === null ? PRACTICE_OTHER_WORK_LABEL : (resolveWork(author.id, workId)?.name ?? "")}`,
    };
  }

  it("注入：现读样本 id + 作家名 + 作品名 + 片段说明进本轮消息；范文与稿件零命中；指令语义不复述", async () => {
    const project = openPracticeProject();
    const { sampleId, workLine } = seedPractice(project);
    const author = resolveAuthor(project.config.author_id)!;
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({ message: "请点评我的仿写稿", context: { practice_sample_id: sampleId } }),
      ),
    );

    const request = env.requests[0]!;
    const whole = requestText(request);
    // 事实进本轮消息（样本 id / 作家名 / 作品名 / 片段说明）
    expect(whole).toContain(`练习样本：id=${sampleId}`);
    expect(whole).toContain(`作家：${author.name}`);
    expect(whole).toContain(workLine);
    expect(whole).toContain("片段说明：《受戒》节选");
    // 范文与用户稿正文零命中（它们走只读工具分页拉取，不进 prompt）
    expect(whole).not.toContain(SAMPLE_TEXT_MARK);
    expect(whole).not.toContain(DRAFT_TEXT_MARK);
    // 「提交工具」这类指令语义只活在练习内核提示词（system）里（下面正向命中），注入段不复述
    const systemPrompt = getCurrentSystemPrompt(request.messages);
    expect(systemPrompt).toContain("点评必须走提交工具");
    const userTexts = request.messages
      .filter((m) => m.role === "user")
      .map((m) => JSON.stringify(m.content))
      .join("\n");
    expect(userTexts).toContain("请点评我的仿写稿");
    expect(userTexts).toContain("当前聚焦"); // 注入是本轮用户消息的一部分
    expect(userTexts).not.toContain("点评必须走提交工具");
  });

  it("注入：样本不存在 → 该段静默省略（无空段标题残留），本轮照常完成；帧集零新增", async () => {
    openPracticeProject();
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const frames = await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({ message: "本轮问题", context: { practice_sample_id: "ps-missing" } }),
      ),
    );
    const last = frames.at(-1)!;
    expect(last.event).toBe("agent_end");
    expect((last.data as { stopReason?: string; errorMessage?: string }).stopReason).toBeUndefined();
    // 帧集零新增：全部帧名都在 docs/api/80-api-chat.md 的事件表里（注入不引入新帧）
    expect(frames.filter((f) => !DOCUMENTED_SSE_EVENTS.has(f.event))).toEqual([]);

    const userTexts = env.requests[0]!.messages
      .filter((m) => m.role === "user")
      .map((m) => JSON.stringify(m.content))
      .join("\n");
    expect(userTexts).toContain("本轮问题");
    expect(userTexts).not.toContain("当前聚焦"); // 唯一注入项被跳过 → 段标题不残留
    expect(userTexts).not.toContain("练习样本：");
  });

  it("注入：工作区未关联预置作家（author_id 缺失）→ 同样静默省略，不编造空作家名", async () => {
    const project = openPracticeProject();
    const { sampleId } = seedPractice(project);
    // 直改内存 config：模拟存量 / 坏值练习工作区（chat 组不做练习前置守卫，注入是可选项）
    project.config = { ...project.config, author_id: undefined };
    expect(getPracticeSample(project.db, sampleId)).not.toBeNull();

    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({ message: "本轮问题", context: { practice_sample_id: sampleId } }),
      ),
    );
    const userTexts = env.requests[0]!.messages
      .filter((m) => m.role === "user")
      .map((m) => JSON.stringify(m.content))
      .join("\n");
    expect(userTexts).toContain("本轮问题");
    expect(userTexts).not.toContain("当前聚焦");
    expect(userTexts).not.toContain("作家：");
  });

  it("注入：作品为「其他」+ 片段说明为空 → 作品行走 shared 兜底文案，且不给「片段说明」行", async () => {
    const project = openPracticeProject();
    const { sampleId } = seedPractice(project, { workId: null, excerptLabel: "" });
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({ message: "请点评我的仿写稿", context: { practice_sample_id: sampleId } }),
      ),
    );
    const injected = userMessageText(env.requests[0]!);
    expect(injected).toContain(`练习样本：id=${sampleId}`);
    expect(injected).toContain(`作品：${PRACTICE_OTHER_WORK_LABEL}`);
    expect(injected).not.toContain("片段说明"); // 链接断言：注入段里没有「片段说明」行（system 的工具描述不计）
  });

  // ============ 自由练习（点评与出题共用 `practice_free_piece_id` 触发） ============

  /** 自由练习稿里的独特长标记（断言「稿件一字不进 prompt」用） */
  const FREE_DRAFT_MARK = "自由稿独有标记3a5d";
  const FREE_DRAFT_QUOTE = "我的自由练习句。";

  /** 建一篇自由练习（含稿件），返回篇 id */
  function seedPiece(project: ProjectContext, options: { topic?: string; brief?: string } = {}): string {
    const piece = createPracticePiece(project.db, {
      topicSource: options.topic === undefined ? "ai" : "user",
      topic: options.topic,
      brief: options.brief,
    });
    updatePracticePieceDraft(project.db, piece.id, `${FREE_DRAFT_QUOTE}${FREE_DRAFT_MARK}${FREE_DRAFT_MARK.repeat(40)}`);
    return piece.id;
  }

  it("注入：待出题新篇 → 篇 id + 作家名 + 待出题说明进本轮消息；稿件零命中；指令语义不复述", async () => {
    const project = openPracticeProject();
    const pieceId = seedPiece(project);
    const author = resolveAuthor(project.config.author_id)!;
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({ message: "请出一道练习题目", context: { practice_free_piece_id: pieceId } }),
      ),
    );

    const request = env.requests[0]!;
    const userTexts = userMessageText(request);
    expect(userTexts).toContain(`自由练习：id=${pieceId}`);
    expect(userTexts).toContain(`作家：${author.name}`);
    expect(userTexts).toContain("题目：未出题");
    expect(userTexts).not.toContain("写作要求："); // brief 空 = 不注入该行
    expect(userTexts).not.toContain(FREE_DRAFT_MARK); // 用户稿不进 prompt（走 get_free_draft 分页拉取）
    expect(userTexts).toContain("请出一道练习题目");
    expect(userTexts).toContain("当前聚焦");
    // 指令语义只活在练习内核提示词（system）里，注入段不复述
    expect(getCurrentSystemPrompt(request.messages)).toContain("submit_practice_topic");
    expect(userTexts).not.toContain("submit_practice_topic");
  });

  it("注入：已出题的篇 → 题目 + 写作要求都进本轮消息（两行事实）", async () => {
    const project = openPracticeProject();
    const pieceId = seedPiece(project, { topic: "写一段雨夜独行", brief: "第一人称，400 字" });
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({ message: "请点评我的自由练习稿", context: { practice_free_piece_id: pieceId } }),
      ),
    );
    const injected = userMessageText(env.requests[0]!);
    expect(injected).toContain(`自由练习：id=${pieceId}`);
    expect(injected).toContain("题目：写一段雨夜独行");
    expect(injected).toContain("写作要求：第一人称，400 字");
    expect(injected).not.toContain(FREE_DRAFT_MARK);
  });

  it("注入：篇不存在 / 工作区未关联预置作家 → 同样静默省略（无空段标题残留），本轮照常完成", async () => {
    const project = openPracticeProject();
    const pieceId = seedPiece(project);
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({ message: "本轮问题", context: { practice_free_piece_id: "pf-missing" } }),
      ),
    );
    project.config = { ...project.config, author_id: undefined }; // 存量 / 坏值练习工作区
    scripted(env, [() => fauxAssistantMessage("收到")]);
    await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({ message: "本轮问题", context: { practice_free_piece_id: pieceId } }),
      ),
    );

    for (const request of env.requests) {
      const userTexts = userMessageText(request);
      expect(userTexts).toContain("本轮问题");
      expect(userTexts).not.toContain("当前聚焦"); // 唯一注入项被跳过 → 段标题不残留
      expect(userTexts).not.toContain("自由练习：");
      expect(userTexts).not.toContain("作家：");
    }
  });

  it("点评一轮：提交工具 details 随帧下发 + 落库一致；只读工具 details 仍不下发；帧集零新增", async () => {
    const project = openPracticeProject();
    const { sampleId } = seedPractice(project);
    const env = await createFauxEnv();
    scripted(env, [
      // 第一轮：先读范文与稿件（AUTO 只读工具，details 不下发）
      () =>
        fauxAssistantMessage([
          fauxToolCall("get_practice_sample", { sample_id: sampleId }),
          fauxToolCall("get_practice_draft", { sample_id: sampleId }),
        ]),
      // 第二轮：提交点评卡（AUTO 提交工具，details 随帧下发）
      () =>
        fauxAssistantMessage([
          fauxToolCall("submit_style_feedback", {
            sample_id: sampleId,
            dimensions: [
              {
                name: "句长节奏",
                sample_trait: "以短句推进",
                draft_trait: "长句偏多",
                sample_quotes: [SAMPLE_QUOTE],
                draft_quotes: [DRAFT_QUOTE],
                advice: "把超过三行的句子拆开",
              },
            ],
            summary: "语感已接近，节奏还需收紧",
          }),
        ]),
      () => fauxAssistantMessage("点评卡已提交。"),
    ]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const frames = await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({ message: "请点评我的仿写稿", context: { practice_sample_id: sampleId } }),
      ),
    );

    // 帧集零新增：全部帧名都在 docs/api/80-api-chat.md 的事件表里
    expect(frames.filter((f) => !DOCUMENTED_SSE_EVENTS.has(f.event))).toEqual([]);

    const ends = frames.filter((f) => f.event === "tool_execution_end");
    const sampleEnd = ends.find((f) => (f.data as { toolName: string }).toolName === "get_practice_sample")!;
    const submitEnd = ends.find((f) => (f.data as { toolName: string }).toolName === "submit_style_feedback")!;

    // 负控制：同类只读 AUTO 工具的 details 仍不下发（门控没收宽成「全放行」）
    const sampleResult = (sampleEnd.data as { result: Record<string, unknown> }).result;
    expect(Object.keys(sampleResult)).toEqual(["content"]);

    // 提交工具的 details 随帧下发（前端即时数据面）
    const submitResult = (submitEnd.data as { result: { details?: { saved: boolean; dimension_count: number; dropped_quotes: number } } })
      .result;
    expect(submitResult.details).toEqual({ saved: true, dimension_count: 1, dropped_quotes: 0 });

    // 落库（经提交工具写 feedback）+ 帧里 details 与库内容一致；范文与稿件一字未动
    const stored = getPracticeSample(project.db, sampleId)!;
    const card = stored.feedback as {
      dimensions: { name: string; sample_quotes: string[]; draft_quotes: string[] }[];
      summary?: string;
    };
    expect(card.dimensions.map((d) => d.name)).toEqual(["句长节奏"]);
    expect(card.dimensions[0]!.sample_quotes).toEqual([SAMPLE_QUOTE]); // 引用逐字命中，未被丢弃
    expect(card.dimensions[0]!.draft_quotes).toEqual([DRAFT_QUOTE]);
    expect(card.summary).toBe("语感已接近，节奏还需收紧");
    expect(submitResult.details!.dimension_count).toBe(card.dimensions.length);
    expect(submitResult.details!.dropped_quotes).toBe(0);
    expect(stored.text).toContain(SAMPLE_TEXT_MARK);
    expect(stored.draft).toContain(DRAFT_TEXT_MARK);
  });

  it("自由练习一轮：出题与点评的 details 随帧下发 + 落库一致（只读工具仍不下发）", async () => {
    const project = openPracticeProject();
    const pieceId = seedPiece(project);
    const env = await createFauxEnv();
    scripted(env, [
      // 第一轮：读风格说明与自由稿（AUTO 只读工具，details 不下发）
      () =>
        fauxAssistantMessage([
          fauxToolCall("get_style_notes", {}),
          fauxToolCall("get_free_draft", { piece_id: pieceId }),
        ]),
      // 第二轮：出题（写题目与写作要求，details 随帧下发）
      () =>
        fauxAssistantMessage([
          fauxToolCall("submit_practice_topic", {
            piece_id: pieceId,
            topic: "写一段雨夜独行",
            brief: "第一人称，400 字",
          }),
        ]),
      // 第三轮：自由练习点评（引用对风格说明与自由稿）
      () =>
        fauxAssistantMessage([
          fauxToolCall("submit_free_feedback", {
            piece_id: pieceId,
            dimensions: [
              {
                name: "句长节奏",
                sample_trait: "以短句推进",
                draft_trait: "长句偏多",
                sample_quotes: [resolveAuthor(project.config.author_id)!.styleNotes.slice(0, 8)],
                draft_quotes: [FREE_DRAFT_QUOTE],
                advice: "把超过三行的句子拆开",
              },
            ],
          }),
        ]),
      () => fauxAssistantMessage("已出题并点评。"),
    ]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const frames = await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({ message: "请点评我的自由练习稿", context: { practice_free_piece_id: pieceId } }),
      ),
    );
    expect(frames.filter((f) => !DOCUMENTED_SSE_EVENTS.has(f.event))).toEqual([]);

    const ends = frames.filter((f) => f.event === "tool_execution_end");
    const detailsOf = (toolName: string): unknown =>
      ends.find((f) => (f.data as { toolName: string }).toolName === toolName)!.data as {
        result: { details?: unknown };
      };

    // 负控制：只读工具的 details 仍不下发
    expect(Object.keys(detailsOf("get_style_notes").result)).toEqual(["content"]);
    // 出题 / 点评的 details 随帧下发（前端据此重拉该篇详情）
    expect(detailsOf("submit_practice_topic").result.details).toEqual({ saved: true, piece_id: pieceId });
    expect(detailsOf("submit_free_feedback").result.details).toEqual({
      saved: true,
      dimension_count: 1,
      dropped_quotes: 0,
    });

    // 落库与帧一致：题目 / 写作要求 / 卡都写了；用户稿一字未动
    const stored = getPracticePiece(project.db, pieceId)!;
    expect(stored.topic).toBe("写一段雨夜独行");
    expect(stored.brief).toBe("第一人称，400 字");
    const card = stored.feedback as { dimensions: { draft_quotes: string[] }[] };
    expect(card.dimensions[0]!.draft_quotes).toEqual([FREE_DRAFT_QUOTE]);
    expect(stored.draft).toContain(FREE_DRAFT_MARK);
  });

  it("自由练习点评：空串 / 纯空白引用一律丢弃（帧里的 dropped_quotes 与库里落盘一致）", async () => {
    const project = openPracticeProject();
    const pieceId = seedPiece(project);
    const env = await createFauxEnv();
    scripted(env, [
      () =>
        fauxAssistantMessage([
          fauxToolCall("submit_free_feedback", {
            piece_id: pieceId,
            dimensions: [
              {
                name: "句长节奏",
                sample_trait: "以短句推进",
                draft_trait: "长句偏多",
                // 依据侧两条空 / 纯空白 + 稿件侧一条逐字命中 + 一条纯空白
                sample_quotes: ["", "   "],
                draft_quotes: [FREE_DRAFT_QUOTE, "\n\t"],
                advice: "把超过三行的句子拆开",
              },
            ],
          }),
        ]),
      () => fauxAssistantMessage("点评完成。"),
    ]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const frames = await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({ message: "请点评我的自由练习稿", context: { practice_free_piece_id: pieceId } }),
      ),
    );
    const end = frames.find(
      (f) =>
        f.event === "tool_execution_end" &&
        (f.data as { toolName: string }).toolName === "submit_free_feedback",
    )!;
    const details = (
      end.data as { result: { details?: { dimension_count: number; dropped_quotes: number } } }
    ).result.details!;
    expect(details.dimension_count).toBe(1);
    expect(details.dropped_quotes).toBe(3);

    // 落盘与帧一致：空串 / 纯空白不进卡（`includes("")` 恒真会让无意义引用蒙过校验）
    const card = getPracticePiece(project.db, pieceId)!.feedback as {
      dimensions: { sample_quotes: string[]; draft_quotes: string[] }[];
    };
    expect(card.dimensions[0]!.sample_quotes).toEqual([]);
    expect(card.dimensions[0]!.draft_quotes).toEqual([FREE_DRAFT_QUOTE]);
  });
});

// ============ 会话用量下发（usage / speed；口径见 docs/design/20-context.md §2.1） ============

/** 速度用例的 faux 节流值（tokens/s）：与正文长度一起保证时长跨过 `SPEED_MIN_DURATION_MS` */
const SPEED_TEST_TOKENS_PER_SECOND = 100;

/** 速度用例的正文长度（字符）：faux 按 4 字符/token 估算 ⇒ 输出 token 数与节流后时长都够 */
const SPEED_TEST_TEXT_CHARS = 200;

describe("会话用量下发（usage / speed）", () => {
  it("turn_end / agent_end 带 usage；assistant 的 message_end 带 speed；历史响应与帧同源同值", async () => {
    openProject();
    const env = await createFauxEnv({ tokensPerSecond: SPEED_TEST_TOKENS_PER_SECOND });
    scripted(env, [() => fauxAssistantMessage("字".repeat(SPEED_TEST_TEXT_CHARS))]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const frames = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "写点什么" })));
    const sessionId = (frames.find((f) => f.event === "session")!.data as { session_id: string }).session_id;

    // speed：只挂 assistant 的 message_end（非 assistant 的 message_end 无该键）
    const messageEnds = frames.filter((f) => f.event === "message_end");
    const assistantEnd = messageEnds.find((f) => (f.data as { message: { role: string } }).message.role === "assistant");
    expect(assistantEnd).toBeDefined();
    const speed = (assistantEnd!.data as { speed: ChatSpeed }).speed;
    expect(speed.ms).toBeGreaterThanOrEqual(SPEED_MIN_DURATION_MS);
    expect(speed.outputTokens).toBeGreaterThan(0);
    expect(speed.tps).toBeCloseTo(speed.outputTokens / (speed.ms / 1000));
    for (const frame of messageEnds) {
      if ((frame.data as { message: { role: string } }).message.role !== "assistant") {
        expect((frame.data as { speed?: unknown }).speed).toBeUndefined();
      }
    }

    // usage：turn_end 与 agent_end 都带，数值自洽（faux 无价格 ⇒ cost 恒 0；faux 非订阅凭据）
    const turnEndUsage = (frames.find((f) => f.event === "turn_end")!.data as { usage: ChatUsage }).usage;
    const agentEndUsage = (frames.at(-1)!.data as { usage: ChatUsage }).usage;
    for (const usage of [turnEndUsage, agentEndUsage]) {
      expect(usage.output).toBeGreaterThan(0);
      expect(usage.total).toBe(usage.input + usage.output + usage.cacheRead + usage.cacheWrite);
      expect(usage.cost).toBe(0);
      expect(usage.subscription).toBe(false);
    }

    // 历史响应：同一 `sessionUsage()` 实现 ⇒ 与帧同值（历史不带 speed）
    const history = await (
      await app.request(`/api/v1/chat/sessions/${sessionId}/messages`, { headers: HOST_HEADERS })
    ).json();
    expect(history.data.usage).toEqual(agentEndUsage);
  });

  it("contextUsage 的 tokens/percent 为 null → 帧照发且字段为 null", async () => {
    openProject();
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("答")]);
    const app = buildApp(
      createChatRoutes({ runtimeFactory: withUnknownContextUsage(env.factory, env.model.contextWindow) }),
    );

    const frames = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "问" })));
    const expected = { tokens: null, percent: null, contextWindow: env.model.contextWindow };
    const turnEnd = frames.find((f) => f.event === "turn_end");
    expect(turnEnd!.data.contextUsage).toEqual(expected);
    const agentEnd = frames.at(-1)!;
    expect(agentEnd.event).toBe("agent_end");
    expect(agentEnd.data.contextUsage).toEqual(expected);
  });
});

// ============ 调试日志（配置文件 debug 段；关闭时零开销） ============

/** 写调试配置到临时创作根并生效（类别子集） */
function enableDebug(categories: string[] | null): void {
  const root = mkdtempSync(join(tmpRoot, "debug-root-"));
  tmpDirs.push(root);
  mkdirSync(join(root, ".ai-editor"), { recursive: true });
  writeFileSync(
    join(root, ".ai-editor", "config.json"),
    JSON.stringify({ debug: { enabled: true, ...(categories === null ? {} : { categories }) } }),
  );
  initDebugConfig(root);
}

describe("[chat]/[llm] 调试日志", () => {
  it("全关（无配置文件）→ 不调用 console.debug（零开销）", async () => {
    openProject();
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage([fauxToolCall("get_outline", {})]), () => fauxAssistantMessage("完成")]);
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});

    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "看下大纲" })));
    expect(debugSpy).not.toHaveBeenCalled();
  });

  it("chat 类别：turn/tool_call/tool_result/done 日志（不打印正文内容）", async () => {
    openProject();
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage([fauxToolCall("get_outline", {})]), () => fauxAssistantMessage("完成")]);
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    enableDebug(["chat"]);

    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "看下大纲" })));
    const lines = debugSpy.mock.calls.map((call) => call.map((part) => String(part)).join(" ")).join("\n");
    expect(lines).toContain("[chat] turn_start");
    expect(lines).toContain("tool_call tool=get_outline");
    expect(lines).toContain("tool_result tool=get_outline");
    expect(lines).toContain("[chat] done");
  });

  it("request 类别：模型 + 完整 messages JSON + 工具名（类别隔离：不打 [chat]）", async () => {
    openProject();
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    enableDebug(["request"]);

    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "完整提示词检查" })));
    const lines = debugSpy.mock.calls.map((call) => call.map((part) => String(part)).join(" ")).join("\n");
    expect(lines).toContain("[llm] request model=faux-1");
    expect(lines).toContain("request messages=");
    expect(lines).toContain("完整提示词检查"); // 不截断：用户原话出现在 messages JSON 里
    expect(lines).toContain("get_outline"); // 工具名列表
    expect(lines).not.toContain("[chat]");
  });

  it("usage 类别：assistant 消息的真实 usage tokens", async () => {
    openProject();
    const env = await createFauxEnv();
    scripted(env, [() => fauxAssistantMessage("统计一下")]);
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    enableDebug(["usage"]);

    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "帮我统计" })));
    const lines = debugSpy.mock.calls.map((call) => call.map((part) => String(part)).join(" ")).join("\n");
    expect(lines).toContain("[llm] usage input_tokens=");
    expect(lines).not.toContain("[chat]");
  });
});

describe("工具结果截断可观测性", () => {
  it("超上限的工具结果：截断 + 提示 + [usage] TOOL_RESULT_TOO_LARGE 日志", async () => {
    const project = openProject();
    // 大 outline（严格三层）：让 get_outline 的结果远超单条工具结果上限（TOOL_RESULT_MAX_TOKENS）
    // 必须显式 depth=3：缺省已改为 depth=1（只回卷 + 聚合，体量很小），不再能造出超限结果
    const bigTree = {
      id: "root",
      type: "root",
      schema_version: 1,
      children: Array.from({ length: 40 }, (_, v) => ({
        id: `vol-${v}`,
        type: "volume",
        title: `第${v + 1}卷今日方知我是我此生无悔入江湖长歌一曲天涯路`,
        updated_at: "2026-08-01T10:00:00Z",
        children: Array.from({ length: 6 }, (_, c) => ({
          id: `ch-${v}-${c}`,
          type: "chapter",
          title: `第${c + 1}章风雪夜归人千里孤坟无处话凄凉`,
          updated_at: "2026-08-01T10:00:00Z",
          children: Array.from({ length: 4 }, (_, s) => ({
            id: `sc-${v}-${c}-${s}`,
            type: "scene",
            title: `场景${s + 1}灵根测试失败被逐出师门流落街头`,
            updated_at: "2026-08-01T10:00:00Z",
          })),
        })),
      })),
    };
    writeFileSync(join(project.root, "outline.json"), JSON.stringify(bigTree));

    const env = await createFauxEnv();
    scripted(env, [
      () => fauxAssistantMessage([fauxToolCall("get_outline", { depth: 3 })]),
      () => fauxAssistantMessage("收到"),
    ]);
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    enableDebug(["usage", "chat"]);

    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const frames = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "看下大纲" })));
    const toolEnd = frames.find((f) => f.event === "tool_execution_end")!.data as {
      result: { content: Array<{ text: string }> };
    };
    expect(toolEnd.result.content[0]!.text).toContain("工具结果已截断");

    const lines = debugSpy.mock.calls.map((call) => call.map((part) => String(part)).join(" ")).join("\n");
    expect(lines).toContain("TOOL_RESULT_TOO_LARGE");
  });
});

// ============ 项目切换：释放运行时 + 中止在途流 + 清空提案 ============

describe("项目切换清理", () => {
  it("切项目 → 在途流被中止（provider signal aborted）+ 未确认提案作废", async () => {
    const project = openProject();
    const env = await createFauxEnv();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let providerSignal: AbortSignal | undefined;
    scripted(env, [
      async (_context, options) => {
        providerSignal = options?.signal as AbortSignal | undefined;
        await gate;
        return fauxAssistantMessage("迟到回复");
      },
    ]);
    defaultProposalStore.set(seedProposal(project, "prop_before_switch"));
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const pending = await app.request("/api/v1/chat", postChat({ message: "慢问题" }));
    const reader = pending.body!.getReader();
    await reader.read();
    await waitFor(() => env.requests.length >= 1);

    // 切换项目（create/open/close 全部经 setCurrentProject 单点）
    setCurrentProject(null);

    expect(providerSignal?.aborted).toBe(true);
    expect(defaultProposalStore.size()).toBe(0);

    release();
    await reader.cancel().catch(() => {});
  });
});

// ============ 剧情推演生成：接线（`context.deduction`） ============
//
// 契约：`docs/design/70-deduction.md` §3.1（走既有聊天链路、**每轮一个一次性会话**、落 `sessions/deduction`）、
// §3.4（注入段只给事实）、`docs/api/140-api-deduction.md`「生成」（开流前校验）、
// `docs/api/80-api-chat.md` 的 `context.deduction`。
//
// 断言分两层：**装配请求**（`purpose` / `toolContext.deduction` / 会话文件）与**装配结果**
// （工具面 / 内核提示词 / 会话目录）——只看请求会漏掉「传了但装配时没用上」这类缺陷。

/** 一次运行时装配的记录（断言推演接线用） */
interface DeductionAssembly {
  purpose: SessionPurpose | undefined;
  deduction: DeductionToolContext | undefined;
  sessionFile: string | undefined;
  /** 装配出的会话目录（推演必须是 `sessions/deduction`） */
  sessionDir: string;
  /** pi 侧会话文件（新会话 = 尚未落盘的路径；每轮推演必须换一个新的） */
  runtimeSessionFile: string | undefined;
  toolNames: string[];
}

/** faux 环境 + 装配记录；工厂与生产 `defaultRuntimeFactory` 同款（推演不注入 sessionManager，目录由 purpose 决定） */
async function createDeductionFauxEnv(): Promise<FauxEnv & { assemblies: DeductionAssembly[] }> {
  const { faux, modelRuntime, model } = await createFauxModel();
  const requests: TranscriptContext[] = [];
  const assemblies: DeductionAssembly[] = [];
  const factory: RuntimeFactory = async ({ target, sessionFile, purpose, deduction }) => {
    const useDeductionSessionsDir = purpose === "deduction" && sessionFile === undefined;
    const runtime = await createProjectRuntime({
      projectRoot: target.root,
      kind: target.kind,
      ...(purpose === undefined ? {} : { purpose }),
      toolContext: {
        db: target.db,
        outlineDir: target.root,
        projectId: target.projectId,
        ...(deduction === undefined ? {} : { deduction }),
      },
      ...(useDeductionSessionsDir ? {} : { sessionManager: openProjectSessionManager(target.root, sessionFile) }),
      modelRuntime,
      model,
    });
    assemblies.push({
      purpose,
      deduction,
      sessionFile,
      sessionDir: runtime.sessionManager.getSessionDir(),
      runtimeSessionFile: runtime.session.sessionFile,
      toolNames: runtime.session.getActiveToolNames(),
    });
    return runtime;
  };
  return { factory, faux, model, requests, assemblies };
}

// ============ 段落批注审稿接线（context.annotation_review，2026-12） ============

/** 装配快照：门控值 + 工具面（断言「工具只在这一轮存在」用） */
interface AnnotationAssembly {
  annotationReview: { chapterId: string; chapterText: string } | undefined;
  toolNames: string[];
  sessionFile: string | undefined;
}

/** faux 环境（额外记录每次装配的门控值与工具面） */
async function createAnnotationFauxEnv(): Promise<FauxEnv & { assemblies: AnnotationAssembly[] }> {
  const { faux, modelRuntime, model } = await createFauxModel();
  const requests: TranscriptContext[] = [];
  const assemblies: AnnotationAssembly[] = [];
  const factory: RuntimeFactory = async ({ target, sessionFile, annotationReview }) => {
    const runtime = await createProjectRuntime({
      projectRoot: target.root,
      kind: target.kind,
      toolContext: {
        db: target.db,
        outlineDir: target.root,
        projectId: target.projectId,
        ...(annotationReview === undefined ? {} : { annotationReview }),
      },
      modelRuntime,
      model,
      sessionManager: openProjectSessionManager(target.root, sessionFile),
    });
    assemblies.push({
      annotationReview,
      toolNames: runtime.session.getActiveToolNames(),
      sessionFile,
    });
    return runtime;
  };
  return { factory, faux, model, requests, assemblies };
}

describe("段落批注审稿接线（context.annotation_review）", () => {
  /** 小说项目 + 大纲（卷一 ch-1 / ch-2） + ch-1 的正文（工具校验 quote 用） */
  function openAnnotationProject(): ProjectContext {
    const project = openProject();
    writeOutlineFile(project.root, focusOutline());
    upsertDocument(project.db, {
      ownerKind: "chapter",
      ownerId: "ch-1",
      content: "[]",
      contentText: "他推开门，风灌了进来。",
      now: "2026-08-01T10:00:00Z",
    });
    return project;
  }

  it("审稿轮：装配带 annotationReview、工具面含 submit_annotations、注入段进本轮用户消息", async () => {
    openAnnotationProject();
    const env = await createAnnotationFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const frames = await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({ message: "审这一章", context: { annotation_review: { chapter_id: "ch-1" } } }),
      ),
    );
    expect(frames.at(-1)!.event).toBe("agent_end");

    const assembly = env.assemblies[0]!;
    expect(assembly.annotationReview).toEqual({ chapterId: "ch-1", chapterText: "他推开门，风灌了进来。" });
    expect(assembly.toolNames).toContain("submit_annotations");
    // 提案工具照常（审稿是普通聊天会话，不是一次性会话）
    expect(assembly.toolNames).toContain("propose_create_entity");

    const userTexts = userMessageText(env.requests[0]!);
    expect(userTexts).toContain("段落批注：");
    expect(userTexts).toContain("「第一章」");
    expect(userTexts).toContain("只锚定你确实读到的原句");
    expect(userTexts).toContain("当前聚焦"); // 注入走同一段「当前聚焦」
  });

  it("追问轮：同一会话不带该 context ⇒ 工具被拿掉、装配重建（同一会话文件）", async () => {
    openAnnotationProject();
    const env = await createAnnotationFauxEnv();
    scripted(env, [() => fauxAssistantMessage("意见如下"), () => fauxAssistantMessage("因为……")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const first = await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({ message: "审这一章", context: { annotation_review: { chapter_id: "ch-1" } } }),
      ),
    );
    const sessionId = (first.find((frame) => frame.event === "session")!.data as { session_id: string }).session_id;

    const second = await readSseFrames(
      await app.request("/api/v1/chat", postChat({ message: "为什么这段拖沓？", session_id: sessionId })),
    );
    expect(second.at(-1)!.event).toBe("agent_end");

    expect(env.assemblies).toHaveLength(2); // 门控值变了 ⇒ 必须重建（否则工具会留在追问轮）
    expect(env.assemblies[0]!.toolNames).toContain("submit_annotations");
    expect(env.assemblies[1]!.annotationReview).toBeUndefined();
    expect(env.assemblies[1]!.toolNames).not.toContain("submit_annotations");
    // 仍然是同一个会话（追问接在同一段历史后面：第二轮带上了第一轮建出的会话文件）
    expect(env.assemblies[0]!.sessionFile).toBeUndefined(); // 第一轮是新会话
    expect(env.assemblies[1]!.sessionFile).toBeDefined();
    expect(env.requests[1]!.messages.some((m) => m.role === "assistant")).toBe(true); // 第一轮回答在历史里
  });

  it("同一章改过正文后再审一次 → 仍重建运行时（门控键含正文快照）", async () => {
    const project = openAnnotationProject();
    const env = await createAnnotationFauxEnv();
    scripted(env, [() => fauxAssistantMessage("第一轮"), () => fauxAssistantMessage("第二轮")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const reviewBody = { message: "审这一章", context: { annotation_review: { chapter_id: "ch-1" } } };

    const first = await readSseFrames(await app.request("/api/v1/chat", postChat(reviewBody)));
    const sessionId = (first.find((frame) => frame.event === "session")!.data as { session_id: string }).session_id;

    // 作者改了这一章的正文：旧快照不能再拿去校验 quote
    upsertDocument(project.db, {
      ownerKind: "chapter",
      ownerId: "ch-1",
      content: "[]",
      contentText: "他推开门，风灌了进来。桌上多了一封信。",
      now: "2026-08-02T10:00:00Z",
    });

    await readSseFrames(await app.request("/api/v1/chat", postChat({ ...reviewBody, session_id: sessionId })));

    expect(env.assemblies).toHaveLength(2);
    expect(env.assemblies[0]!.annotationReview?.chapterText).toBe("他推开门，风灌了进来。");
    expect(env.assemblies[1]!.annotationReview?.chapterText).toContain("桌上多了一封信");
  });

  it("章不存在 → 404 OUTLINE_NODE_NOT_FOUND（开流前的 JSON 错误，不装配运行时）", async () => {
    openAnnotationProject();
    const env = await createAnnotationFauxEnv();
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const res = await app.request(
      "/api/v1/chat",
      postChat({ message: "审这一章", context: { annotation_review: { chapter_id: "ch-missing" } } }),
    );
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("OUTLINE_NODE_NOT_FOUND");
    expect(env.assemblies).toEqual([]);
  });

  it("卷 / 场 → 400 VALIDATION_ERROR（批注只能挂章）", async () => {
    openAnnotationProject();
    const env = await createAnnotationFauxEnv();
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    for (const chapterId of ["vol-1", "sc-focus"]) {
      const res = await app.request(
        "/api/v1/chat",
        postChat({ message: "审这一章", context: { annotation_review: { chapter_id: chapterId } } }),
      );
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
    }
    expect(env.assemblies).toEqual([]);
  });

  it("与 branch_from / deduction / completion 互斥（400 VALIDATION_ERROR）", async () => {
    openAnnotationProject();
    const env = await createAnnotationFauxEnv();
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));
    const review = { chapter_id: "ch-1" };

    const cases: { body: Record<string, unknown>; note: string }[] = [
      { body: { message: "x", session_id: "s-1", branch_from: "e-1", context: { annotation_review: review } }, note: "branch_from" },
      { body: { message: "x", context: { annotation_review: review, deduction: { session_id: "dd-1", params: { chapter_count: 2, labels: [null, null, null] } } } }, note: "deduction" },
      { body: { message: "x", context: { annotation_review: review, completion: { chapter_id: "ch-1", before_cursor: "" } } }, note: "completion" },
    ];
    for (const { body, note } of cases) {
      const res = await app.request("/api/v1/chat", postChat(body));
      expect(res.status, note).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code, note).toBe("VALIDATION_ERROR");
    }
    expect(env.assemblies).toEqual([]);
  });
});

describe("剧情推演生成接线（context.deduction）", () => {
  /** 小说项目 + 大纲（卷一 ch-1 / ch-2）+ 一条从 ch-1 起的推演 */
  function openDeductionProject(): { project: ProjectContext; sessionId: string } {
    const project = openProject();
    writeOutlineFile(project.root, focusOutline());
    const session = createDeductionSession(project.db, {
      name: "从第一章往下推",
      anchor: { kind: "outline", chapter_id: "ch-1" },
    });
    return { project, sessionId: session.id };
  }

  /** 一轮参数（三格标签全留空 = 让 AI 自定） */
  function roundParams(chapterCount = 2): DeductionParams {
    return { chapter_count: chapterCount, labels: [null, null, null] };
  }

  it("session_id 不存在 → 404 DEDUCTION_SESSION_NOT_FOUND（开流前的 JSON 错误，不是 SSE）", async () => {
    openProject();
    const env = await createDeductionFauxEnv();
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const res = await app.request(
      "/api/v1/chat",
      postChat({
        message: "开始推演",
        context: { deduction: { session_id: "dd-missing", params: roundParams() } },
      }),
    );

    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error.code).toBe("DEDUCTION_SESSION_NOT_FOUND");
    expect(env.assemblies).toEqual([]); // 校验失败不开流、不装配运行时
  });

  it("正常路径：purpose 与 toolContext.deduction 都进装配（工具面 / 内核提示词 / 会话目录随之改变）", async () => {
    const { project, sessionId } = openDeductionProject();
    const env = await createDeductionFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const frames = await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({
          message: "开始推演",
          context: { deduction: { session_id: sessionId, params: roundParams() } },
        }),
      ),
    );
    expect(frames.at(-1)!.event).toBe("agent_end");

    const assembly = env.assemblies[0]!;
    // ① 装配请求：purpose 与轮次上下文同进（缺一会被 agent 包的装配不变式挡住）
    expect(assembly.purpose).toBe("deduction");
    expect(assembly.deduction).toEqual({ sessionId, params: roundParams() });
    // ② 装配结果：工具面收窄到自动权限 + 提交工具（提案工具一件都不在）；内核提示词换成推演版
    expect(assembly.toolNames).toContain("submit_deduction_round");
    expect(assembly.toolNames.filter((name) => name.startsWith("propose_"))).toEqual([]);
    const systemPrompt = getCurrentSystemPrompt(env.requests[0]!.messages);
    expect(systemPrompt).toContain("剧情推演参谋");
    expect(systemPrompt).not.toContain("创作顾问");
    // ③ 会话落 `<项目根>/sessions/deduction`（pi 的会话发现不递归 ⇒ 不进聊天面板列表）
    expect(assembly.sessionDir).toBe(projectDeductionSessionsDir(project.root));
    // ④ 注入段进本轮用户消息：起点章（章号 · 标题）在、参数段在
    const userTexts = userMessageText(env.requests[0]!);
    expect(userTexts).toContain("起点：第1章 · 第一章");
    expect(userTexts).toContain("本轮参数：");
    expect(userTexts).toContain("当前聚焦"); // 注入是「当前聚焦」段的一部分
  });

  it("每轮一个新会话文件：连续两次请求装配出的会话文件不同，且都在 sessions/deduction 下", async () => {
    const { project, sessionId } = openDeductionProject();
    const env = await createDeductionFauxEnv();
    scripted(env, [() => fauxAssistantMessage("第一轮"), () => fauxAssistantMessage("第二轮")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    for (const message of ["第一轮推演", "第二轮推演"]) {
      await readSseFrames(
        await app.request(
          "/api/v1/chat",
          postChat({ message, context: { deduction: { session_id: sessionId, params: roundParams() } } }),
        ),
      );
    }

    expect(env.assemblies).toHaveLength(2);
    const [first, second] = env.assemblies;
    expect(first!.runtimeSessionFile).toBeDefined();
    expect(second!.runtimeSessionFile).toBeDefined();
    // 本轮的核心判据：两轮拿到的会话文件不同（同文件 = 上一轮的对话历史被带进新一轮）
    expect(first!.runtimeSessionFile).not.toBe(second!.runtimeSessionFile);
    // 两次都不续聊（不解析 session_id）且都落在推演子目录
    for (const assembly of env.assemblies) {
      expect(assembly.sessionFile).toBeUndefined();
      expect(assembly.sessionDir).toBe(projectDeductionSessionsDir(project.root));
      expect(assembly.runtimeSessionFile!.startsWith(projectDeductionSessionsDir(project.root))).toBe(true);
    }
    // 盘上确实是两份独立文件（每轮留档 = 审计「这一轮 AI 看到了什么、产出了什么」）
    const files = readdirSync(projectDeductionSessionsDir(project.root)).filter((name) => name.endsWith(".jsonl"));
    expect(files).toHaveLength(2);
  });

  it("parent_candidate_id 不属于该推演 → 400 VALIDATION_ERROR（开流前）", async () => {
    const { sessionId } = openDeductionProject();
    const env = await createDeductionFauxEnv();
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const res = await app.request(
      "/api/v1/chat",
      postChat({
        message: "接着某个候选往下推",
        context: { deduction: { session_id: sessionId, parent_candidate_id: "dc-other", params: roundParams() } },
      }),
    );

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    expect(env.assemblies).toEqual([]);
  });

  it("replace_round_id 必须是本推演的叶子轮：非叶子轮 → 400；叶子轮可重跑", async () => {
    const { project, sessionId } = openDeductionProject();
    const rootRound = insertDeductionRound(project.db, {
      sessionId,
      params: roundParams(),
      candidates: [
        { label: "走向一", chapters: [{ title: "章一", summary: "摘要一" }] },
        { label: "走向二", chapters: [{ title: "章二", summary: "摘要二" }] },
        { label: "走向三", chapters: [{ title: "章三", summary: "摘要三" }] },
      ],
    });
    const leafRound = insertDeductionRound(project.db, {
      sessionId,
      parentCandidateId: rootRound.candidates[0]!.id, // 首轮因此变成非叶子轮
      params: roundParams(),
      candidates: [
        { label: "走向甲", chapters: [{ title: "章甲", summary: "摘要甲" }] },
        { label: "走向乙", chapters: [{ title: "章乙", summary: "摘要乙" }] },
        { label: "走向丙", chapters: [{ title: "章丙", summary: "摘要丙" }] },
      ],
    });
    const env = await createDeductionFauxEnv();
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    const notLeaf = await app.request(
      "/api/v1/chat",
      postChat({
        message: "重跑首轮",
        context: { deduction: { session_id: sessionId, replace_round_id: rootRound.id, params: roundParams() } },
      }),
    );
    expect(notLeaf.status).toBe(400);
    expect((await notLeaf.json()).error.code).toBe("VALIDATION_ERROR");

    // 叶子轮可以重跑（校验通过 ⇒ 开流；真正的删旧写新在提交工具的事务里，这里只验接线）
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const leafFrames = await readSseFrames(
      await app.request(
        "/api/v1/chat",
        postChat({
          message: "重跑末轮",
          context: { deduction: { session_id: sessionId, replace_round_id: leafRound.id, params: roundParams() } },
        }),
      ),
    );
    expect(leafFrames.at(-1)!.event).toBe("agent_end"); // 真的开流并跑完（不是组装到一半就挂）
    expect(env.assemblies).toHaveLength(1);
    expect(env.assemblies[0]!.deduction?.replaceRoundId).toBe(leafRound.id);
  });

  it("普通聊天请求不带 purpose / deduction（行为不变：小说内核提示词 + 提案工具在，提交工具不在）", async () => {
    openProject();
    const env = await createDeductionFauxEnv();
    scripted(env, [() => fauxAssistantMessage("收到")]);
    const app = buildApp(createChatRoutes({ runtimeFactory: env.factory }));

    await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "普通问题" })));

    const assembly = env.assemblies[0]!;
    expect(assembly.purpose).toBeUndefined();
    expect(assembly.deduction).toBeUndefined();
    expect(assembly.toolNames).not.toContain("submit_deduction_round");
    expect(assembly.toolNames.some((name) => name.startsWith("propose_"))).toBe(true);
    expect(getCurrentSystemPrompt(env.requests[0]!.messages)).toContain("创作顾问");
  });
});

// ============ 内核提示词覆盖（DEBUG 批 T04） ============
//
// 契约：docs/design/20-context.md §1.1（覆盖只改 system prompt 文本；保存后释放运行时，下一轮生效）。
// 这条端到端用例是「sections 补丁在**同一会话**里生效」的唯一实证点：
// 若 pi 不把补丁落进会话文件，第二轮请求的 system prompt 会仍是内置文本——此时按 T04 卡片的降级口径
// 改成「新会话生效」并改调试页文案，**不要**让文档继续承诺「下一轮生效」。
describe("内核提示词覆盖", () => {
  it("同一会话：PUT 后下一轮请求的 system prompt = 覆盖文本（整份替换，不是追加）", async () => {
    openProject();
    const env = await createFauxEnv();
    const app = new Hono();
    app.onError(errorHandler());
    app.use("*", originCheckMiddleware());
    app.route("/api/v1/chat", createChatRoutes({ runtimeFactory: env.factory }));
    app.route("/api/v1/project", projectRoutes);

    scripted(env, [() => fauxAssistantMessage("第一轮")]);
    const first = await readSseFrames(await app.request("/api/v1/chat", postChat({ message: "第一轮" })));
    const sessionId = (first.find((f) => f.event === "session")!.data as { session_id: string }).session_id;

    const builtinPrompt = getCurrentSystemPrompt(env.requests[0]!.messages);
    expect(builtinPrompt).toContain("创作顾问"); // 内置小说版
    expect(builtinPrompt).not.toContain("OVERRIDE_PROMPT_TOKEN");

    // 覆盖经**端点**写入（无在途对话 ⇒ 200；写后释放运行时）
    const put = await app.request("/api/v1/project/prompts", {
      method: "PUT",
      headers: { ...HOST_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ enabled: true, prompts: { novel: "OVERRIDE_PROMPT_TOKEN 自定义小说提示词" } }),
    });
    expect(put.status).toBe(200);

    scripted(env, [() => fauxAssistantMessage("第二轮")]);
    await readSseFrames(
      await app.request("/api/v1/chat", postChat({ message: "第二轮", session_id: sessionId })),
    );

    const second = env.requests.at(-1)!;
    const prompt = getCurrentSystemPrompt(second.messages);
    expect(prompt).toContain("OVERRIDE_PROMPT_TOKEN");
    expect(prompt).not.toContain("创作顾问"); // 整份替换（不拼接内置）
    // 其余段不受影响（覆盖只换 preamble；本项目没写 AGENTS.md ⇒ 没有 project_context 段）
    expect(prompt).toContain("<cwd>");
  });
});
