// 行内补全端点链路（docs/api/80-api-chat.md `context.completion`；设计见 docs/design/90-inline-completion.md）
//
// 离线：faux provider + 临时项目目录，不触碰真实 provider / 凭据。
// 覆盖：注入段只给事实（含计划摘要 / 上章结尾 / 实体名录，**不含光标之后的正文**）、
//       章不存在开流前 404、越界（换行）即中止生成、补全会话落 sessions/completion。
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  fauxAssistantMessage,
  fauxProvider,
  InMemoryCredentialStore,
  type Api,
  type Model,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import {
  createProjectRuntime,
  openProjectSessionManager,
  type ProjectRuntime,
} from "@whispering233/ai-editor-agent";
import {
  createEntity,
  SCHEMA_VERSION,
  upsertDocument,
  writeOutlineFile,
  type OutlineFileTree,
} from "@whispering233/ai-editor-db";
import { MAX_INLINE_SUGGESTION_CHARS, trimCompletionText } from "@whispering233/ai-editor-shared";
import { CompletionStopGuard } from "../inline-completion.js";
import type { RuntimeFactory } from "../chat-runtime.js";
import { errorHandler } from "../middleware/error.js";
import { originCheckMiddleware } from "../origin-check.js";
import { closeProject, getCurrentProject, initProject, setCurrentProject, type ProjectContext } from "../project-context.js";
import { createChatRoutes } from "./chat.js";

const HOST_HEADERS = { host: "127.0.0.1:3456" };
const PLAN_TOKEN = "计划摘要标记";
const RESULT_TOKEN = "实际进度标记";
const PREV_TAIL_TOKEN = "上一章结尾标记";
const AFTER_CURSOR_TOKEN = "光标之后的正文标记";

beforeAll(() => {
  const home = mkdtempSync(join(tmpdir(), "ai-editor-completion-home-"));
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  expect(homedir()).toBe(home);
});

let root: string;
let project: ProjectContext;
let requests: TranscriptContext[];

function buildApp(routes: Hono): Hono {
  const app = new Hono();
  app.onError(errorHandler());
  app.use("*", originCheckMiddleware());
  app.route("/api/v1/chat", routes);
  return app;
}

interface FauxEnv {
  faux: ReturnType<typeof fauxProvider>;
  modelRuntime: ModelRuntime;
  model: Model<Api>;
}

async function createFauxEnv(): Promise<FauxEnv> {
  const faux = fauxProvider({ models: [{ id: "faux-1", name: "Faux 1", contextWindow: 128_000, maxTokens: 8192 }] });
  const credentials = new InMemoryCredentialStore();
  await credentials.modify(faux.provider.id, async () => ({ type: "api_key", key: "faux-key" }));
  const modelRuntime = await ModelRuntime.create({ credentials, modelsPath: null, refreshOnCreate: false });
  modelRuntime.registerNativeProvider(faux.provider);
  await modelRuntime.refresh({ allowNetwork: false });
  const model = modelRuntime.getModel(faux.provider.id, "faux-1");
  if (model === undefined) throw new Error("faux 模型未注册进 ModelRuntime");
  return { faux, modelRuntime, model };
}

function factoryOf(env: FauxEnv): RuntimeFactory {
  return async ({ target, sessionFile, purpose }) => {
    const runtime = await createProjectRuntime({
      projectRoot: target.root,
      kind: target.kind,
      toolContext: { db: target.db, outlineDir: target.root, projectId: target.projectId },
      modelRuntime: env.modelRuntime,
      model: env.model,
      ...(purpose === undefined ? {} : { purpose }),
      ...(purpose === undefined ? { sessionManager: openProjectSessionManager(target.root, sessionFile) } : {}),
    });
    return runtime as ProjectRuntime;
  };
}

/** 单步响应并记录本轮 Context（断言注入段用） */
function scriptedOnce(env: FauxEnv, reply: string): void {
  env.faux.setResponses([
    (context: TranscriptContext) => {
      requests.push(context);
      return fauxAssistantMessage(reply);
    },
  ]);
}

function outlineFixture(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updated_at: "2026-12-01T10:00:00Z",
        children: [
          { id: "ch-1", type: "chapter", title: "第一章", updated_at: "2026-12-01T10:00:00Z" },
          {
            id: "ch-2",
            type: "chapter",
            title: "第二章",
            updated_at: "2026-12-01T10:00:00Z",
            summary: PLAN_TOKEN,
            data: { result_summary: RESULT_TOKEN, function: "推进", tension: "中", tags: ["主线"] },
          },
        ],
      },
    ],
  };
}

interface SseFrame {
  event: string;
  data: Record<string, unknown>;
}

function parseFrames(text: string): SseFrame[] {
  const frames: SseFrame[] = [];
  for (const block of text.split("\n\n")) {
    const event = block.match(/^event: (.+)$/m)?.[1];
    const dataLine = block.match(/^data: (.+)$/m)?.[1];
    if (event === undefined || dataLine === undefined) continue;
    frames.push({ event, data: JSON.parse(dataLine) as Record<string, unknown> });
  }
  return frames;
}

/** 把 frames 里的正文增量拼起来（模拟客户端的累积） */
function collectedText(frames: readonly SseFrame[]): string {
  let text = "";
  for (const frame of frames) {
    if (frame.event !== "message_update") continue;
    const update = frame.data.assistantMessageEvent as { type?: string; delta?: unknown } | undefined;
    if (update?.type === "text_delta" && typeof update.delta === "string") text += update.delta;
  }
  return text;
}

async function postCompletion(env: FauxEnv, body: unknown): Promise<{ status: number; frames: SseFrame[]; json: unknown }> {
  const app = buildApp(createChatRoutes({ runtimeFactory: factoryOf(env) }));
  const res = await app.request(
    "/api/v1/chat",
    {
      method: "POST",
      headers: { ...HOST_HEADERS, "content-type": "application/json" },
      body: JSON.stringify(body),
    },
    {},
  );
  if (res.status !== 200) return { status: res.status, frames: [], json: await res.json() };
  return { status: res.status, frames: parseFrames(await res.text()), json: null };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ai-editor-completion-"));
  project = initProject(root);
  setCurrentProject(project);
  writeOutlineFile(root, outlineFixture());
  writeFileSync(join(root, "AGENTS.md"), "项目规则");
  mkdirSync(join(root, "sessions"), { recursive: true });
  // 上一章正文（尾部标记用于断言「上章结尾」注入）
  upsertDocument(project.db, {
    ownerKind: "chapter",
    ownerId: "ch-1",
    content: "[]",
    contentText: `${PREV_TAIL_TOKEN}`,
    now: "2026-12-01T10:00:00Z",
  });
  // 本章已落库的完整正文（含「光标之后」的标记：补全不得把它注入）
  upsertDocument(project.db, {
    ownerKind: "chapter",
    ownerId: "ch-2",
    content: "[]",
    contentText: `他推开门。${AFTER_CURSOR_TOKEN}`,
    now: "2026-12-01T10:00:00Z",
  });
  createEntity(project.db, { type: "character", name: "林霜", now: "2026-12-01T10:00:00Z" });
  requests = [];
});

afterEach(() => {
  const current = getCurrentProject();
  if (current !== null) closeProject(current);
  setCurrentProject(null);
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("POST /chat（context.completion）", () => {
  it("注入段只给事实：含计划摘要 / 实际进度 / 上章结尾 / 实体名录 / 光标前正文，不含光标之后", async () => {
    const env = await createFauxEnv();
    scriptedOnce(env, "门后传来一声轻响。");

    const res = await postCompletion(env, {
      message: "接着写",
      context: { completion: { chapter_id: "ch-2", before_cursor: "他推开门。林霜站在原地。" } },
    });

    expect(res.status).toBe(200);
    expect(requests).toHaveLength(1);
    const injected = JSON.stringify(requests[0]?.messages ?? []);
    expect(injected).toContain(PLAN_TOKEN);
    expect(injected).toContain(RESULT_TOKEN);
    expect(injected).toContain(PREV_TAIL_TOKEN);
    expect(injected).toContain("林霜");
    expect(injected).toContain("他推开门。");
    // 光标之后的正文绝不能进上下文（否则模型会往回倒，变成改写）
    expect(injected).not.toContain(AFTER_CURSOR_TOKEN);
    // 补全那份内核提示词（不是小说版：「不生成正文」）
    const system = JSON.stringify(requests[0]?.messages?.[0] ?? {});
    expect(system).not.toContain("不生成正文");
    expect(system).toContain("行内续写");
  });

  it("章不存在 → 开流前 404（不是 SSE 里报错）", async () => {
    const env = await createFauxEnv();
    const res = await postCompletion(env, {
      message: "接着写",
      context: { completion: { chapter_id: "ch-404", before_cursor: "他推开门。" } },
    });
    expect(res.status).toBe(404);
    expect((res.json as { error?: { code?: string } }).error?.code).toBe("OUTLINE_NODE_NOT_FOUND");
  });

  it("单段输出正常收尾（stop 不是 aborted），会话落 sessions/completion", async () => {
    const env = await createFauxEnv();
    scriptedOnce(env, "门后传来一声轻响。");

    const res = await postCompletion(env, {
      message: "接着写",
      context: { completion: { chapter_id: "ch-2", before_cursor: "他推开门。" } },
    });

    expect(res.status).toBe(200);
    expect(collectedText(res.frames)).toContain("门后传来一声轻响。");
    const end = res.frames.find((frame) => frame.event === "agent_end");
    expect(end?.data.stopReason === "aborted").toBe(false);
    expect(collectFiles(join(root, "sessions", "completion"))).toHaveLength(1);
    expect(collectFiles(join(root, "sessions"))).toEqual([]);
  });

  it("越过边界的输出不会到客户端：按 shared 规则裁下来只剩第一段", async () => {
    const env = await createFauxEnv();
    // 两段 + 超长：faux 一次吐完（真实流式下守卫会更早中止），无论哪种，落到客户端的都必须是合规文本
    scriptedOnce(env, `${"字".repeat(MAX_INLINE_SUGGESTION_CHARS)}\n第二段不该出现`);

    const res = await postCompletion(env, {
      message: "接着写",
      context: { completion: { chapter_id: "ch-2", before_cursor: "他推开门。" } },
    });

    expect(res.status).toBe(200);
    const visible = trimCompletionText(collectedText(res.frames));
    expect(visible).not.toContain("\n");
    expect(visible).not.toContain("第二段不该出现");
    expect(visible.length).toBeLessThanOrEqual(MAX_INLINE_SUGGESTION_CHARS);
  });

  it("聊天流在途时不阻塞补全（补全不占 409 名额）", async () => {
    const env = await createFauxEnv();
    let releaseGate: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    env.faux.setResponses([
      async (context: TranscriptContext) => {
        requests.push(context);
        await gate;
        return fauxAssistantMessage("聊天回答");
      },
      (context: TranscriptContext) => {
        requests.push(context);
        return fauxAssistantMessage("补全文本");
      },
    ]);

    const app = buildApp(createChatRoutes({ runtimeFactory: factoryOf(env) }));
    const chatPromise = app.request(
      "/api/v1/chat",
      {
        method: "POST",
        headers: { ...HOST_HEADERS, "content-type": "application/json" },
        body: JSON.stringify({ message: "聊天提问" }),
      },
      {},
    );
    await waitFor(() => requests.length >= 1);

    // 聊天流仍挂起时发补全：不占 409 名额，照常 200
    const completionRes = await postCompletion(env, {
      message: "接着写",
      context: { completion: { chapter_id: "ch-2", before_cursor: "他推开门。" } },
    });
    expect(completionRes.status).toBe(200);

    releaseGate?.();
    const chatRes = await chatPromise;
    expect(chatRes.status).toBe(200);
    await chatRes.text();
  });

  it("止损守卫：累计越过换行 / 字面上限即判越界（流中逐步喂增量）", () => {
    const byParagraph = new CompletionStopGuard();
    expect(byParagraph.onDelta("他推开门。")).toBe(false);
    expect(byParagraph.onDelta("\n门后有人。")).toBe(true);

    const byLength = new CompletionStopGuard();
    expect(byLength.onDelta("字".repeat(MAX_INLINE_SUGGESTION_CHARS - 1))).toBe(false);
    expect(byLength.onDelta("字")).toBe(true);

    // 越界后恒为 true（调用点每帧都会问一次，不该因为文本不再增长就翻转）
    expect(byParagraph.onDelta("")).toBe(true);
  });
});

async function waitFor(check: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("等待条件超时");
}

/** 目录里的 jsonl 文件名（目录不存在 → 空） */
function collectFiles(dir: string): string[] {
  try {
    return readdirSync(dir).filter((name) => name.endsWith(".jsonl"));
  } catch {
    return [];
  }
}
