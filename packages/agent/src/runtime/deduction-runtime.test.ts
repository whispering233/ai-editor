// K4 剧情推演会话装配：前缀稳定性 + 工具面收窄 + 用途/上下文不变式 + 会话目录
//
// 本卡的硬检查点（docs/design/70-deduction.md §3.2 / §3.3）：
// 1. **前缀稳定性**：同一 (projectRoot, kind, purpose) 连续装配两次，工具声明与 system prompt 逐字节相同
//    （任何动态文本都会让每一轮推演都付一次缓存 miss——这是本功能的主要成本杠杆）
// 2. 工具面：`deduction` 用途下没有任何提案工具，且含 `submit_deduction_round`；聊天用途下不含它
// 3. 不变式：`purpose === "deduction"` ⟺ `ToolContext.deduction` 已注入，不一致即装配错误
// 4. 会话文件落 `<项目根>/sessions/deduction`（子目录 ⇒ 不进聊天面板列表）
//
// 装配辅助（faux provider + 内存凭据 + 临时项目目录）与 project-runtime.test.ts 同形：
// 该夹具在本仓按文件各写一份（proposal-flow.test.ts / server 侧同样如此），不抽公共模块——
// `src/**/*.test.ts` 不进 typecheck，抽进 src 会把测试代码编进 dist。

import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fauxProvider, InMemoryCredentialStore, type Api, type Model } from "@earendil-works/pi-ai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { DEDUCTION_TOOLS, TOOL_PERMISSION } from "@whispering233/ai-editor-shared";
import { listTools, type ToolContext } from "@whispering233/ai-editor-tools";
import { projectDeductionSessionsDir } from "./paths.js";
import { createProjectRuntime, type ProjectRuntime } from "./project-runtime.js";
import { DEDUCTION_KERNEL_PROMPT } from "./system-prompt.js";
import { createCustomTools } from "./tools.js";

// ============ 夹具 ============

const tempDirs: string[] = [];

function mkTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
});

interface FauxEnv {
  modelRuntime: ModelRuntime;
  model: Model<Api>;
}

/** 离线模型环境：faux provider + 内存凭据（不联网、不读宿主 auth.json） */
async function createFauxEnv(): Promise<FauxEnv> {
  const faux = fauxProvider({ models: [{ id: "faux-1", name: "Faux 1", contextWindow: 128_000, maxTokens: 8192 }] });
  const credentials = new InMemoryCredentialStore();
  await credentials.modify(faux.provider.id, async () => ({ type: "api_key", key: "faux-key" }));
  const modelRuntime = await ModelRuntime.create({ credentials, modelsPath: null, refreshOnCreate: false });
  modelRuntime.registerNativeProvider(faux.provider);
  await modelRuntime.refresh({ allowNetwork: false });
  const model = modelRuntime.getModel(faux.provider.id, "faux-1");
  if (model === undefined) throw new Error("faux 模型未注册进 ModelRuntime");
  return { modelRuntime, model };
}

/** 聊天会话上下文（不带 `deduction`：普通聊天不得携带推演上下文） */
function chatToolContext(projectRoot: string): ToolContext {
  return { db: {} as ToolContext["db"], outlineDir: projectRoot, projectId: "proj-k4-deduction" };
}

/** 推演会话上下文（轮次身份来自服务端注入，不由模型传参） */
function deductionToolContext(projectRoot: string): ToolContext {
  return {
    ...chatToolContext(projectRoot),
    deduction: { sessionId: "dd-1", params: { chapter_count: 2, labels: [null, null, null] } },
  };
}

const NOVEL_SCOPE_TOOLS = () =>
  listTools().filter((def) => def.scope === "novel" || def.scope === "common");

/** 装配运行时（agent dir 与项目目录都隔离在临时目录） */
async function setupRuntime(options: {
  projectRoot: string;
  env: FauxEnv;
  agentDir: string;
  toolContext: ToolContext;
  purpose: "chat" | "deduction";
}): Promise<ProjectRuntime> {
  return createProjectRuntime({
    projectRoot: options.projectRoot,
    kind: "novel",
    purpose: options.purpose,
    toolContext: options.toolContext,
    agentDir: options.agentDir,
    modelRuntime: options.env.modelRuntime,
    model: options.env.model,
  });
}

// ============ 1. 前缀稳定性（本卡最重要的一条） ============

describe("前缀稳定性（缓存命中率的前提）", () => {
  it("同一 (projectRoot, kind, purpose) 连续装配两次：工具声明与 system prompt 逐字节相同", async () => {
    const env = await createFauxEnv();
    const projectRoot = mkTempDir("ai-editor-k4-prefix-");
    const agentDir = mkTempDir("ai-editor-k4-agentdir-");
    const toolContext = deductionToolContext(projectRoot);

    // ① 工具声明（name / description / parameters 三个字段就是 pi 打进前缀的全部内容）
    const first = createCustomTools({ toolContext, kind: "novel", purpose: "deduction" });
    const second = createCustomTools({ toolContext, kind: "novel", purpose: "deduction" });
    const serialize = (defs: typeof first) =>
      JSON.stringify(defs.map((def) => [def.name, def.description, def.parameters]));
    expect(first.length).toBeGreaterThan(0); // 断言不得空转
    expect(serialize(second)).toBe(serialize(first));

    // ② system prompt（两次独立装配：SessionManager / services 全部重建）
    const runtimeA = await setupRuntime({ projectRoot, env, agentDir, toolContext, purpose: "deduction" });
    const promptA = runtimeA.session.systemPrompt;
    runtimeA.dispose();
    const runtimeB = await setupRuntime({ projectRoot, env, agentDir, toolContext, purpose: "deduction" });
    const promptB = runtimeB.session.systemPrompt;
    runtimeB.dispose();

    expect(promptA).toContain(DEDUCTION_KERNEL_PROMPT);
    expect(promptB).toBe(promptA);
  });
});

// ============ 2. 工具面收窄 ============

describe("推演工具面", () => {
  it("purpose = deduction：只有自动权限工具（无任何提案工具），且含 submit_deduction_round", () => {
    const toolContext = deductionToolContext(mkTempDir("ai-editor-k4-tools-"));
    const names = createCustomTools({ toolContext, kind: "novel", purpose: "deduction" }).map((tool) => tool.name);

    // 期望集 = 小说工作区的 AUTO 工具（逐名对账，不用「长度相等」代替）；
    // 批注工具只属于审稿那一轮，推演运行时里不存在
    const expected = NOVEL_SCOPE_TOOLS()
      .filter((def) => def.permission === TOOL_PERMISSION.AUTO)
      .filter((def) => def.annotationExclusive !== true)
      .map((def) => def.name);
    expect(names).toEqual(expected);

    const permissionOf = new Map(listTools().map((def) => [def.name, def.permission]));
    expect(names.filter((name) => permissionOf.get(name) !== TOOL_PERMISSION.AUTO)).toEqual([]);
    expect(names.some((name) => name.startsWith("propose_"))).toBe(false);
    expect(names).toContain("submit_deduction_round");
    // 只读工具仍在（推演要按需查事实，不是把工具面关死）
    expect(names).toContain("get_outline");
    expect(names).toContain("get_chapter_text");
  });

  it("purpose = chat：不含 submit_deduction_round，提案工具照常注册", () => {
    const toolContext = chatToolContext(mkTempDir("ai-editor-k4-tools-chat-"));
    const names = createCustomTools({ toolContext, kind: "novel" }).map((tool) => tool.name);
    expect(names).not.toContain("submit_deduction_round");
    expect(names).toContain("propose_create_entity");
    expect(names).toEqual(
      NOVEL_SCOPE_TOOLS()
        .filter((def) => def.deductionExclusive !== true)
        .filter((def) => def.annotationExclusive !== true) // 批注工具只在审稿那一轮存在
        .map((def) => def.name),
    );
  });
});

// ============ 3. 用途 ↔ 推演上下文不变式 ============

describe("purpose 与 toolContext.deduction 必须同真同假", () => {
  it("purpose = deduction 但缺 toolContext.deduction → 抛错", () => {
    expect(() =>
      createCustomTools({
        toolContext: chatToolContext("/nonexistent-project"),
        kind: "novel",
        purpose: "deduction",
      }),
    ).toThrow(/缺少 toolContext\.deduction/);
  });

  it("toolContext.deduction 已注入但 purpose 不是 deduction（含缺省）→ 抛错", () => {
    const toolContext = deductionToolContext("/nonexistent-project");
    expect(() => createCustomTools({ toolContext, kind: "novel" })).toThrow(/purpose 不是 deduction/);
    expect(() => createCustomTools({ toolContext, kind: "novel", purpose: "chat" })).toThrow(
      /purpose 不是 deduction/,
    );
  });

  it("运行时装配在碰 SessionManager / 模型之前就失败（早失败）", async () => {
    const env = await createFauxEnv();
    const projectRoot = mkTempDir("ai-editor-k4-invariant-");
    const agentDir = mkTempDir("ai-editor-k4-agentdir2-");
    await expect(
      setupRuntime({ projectRoot, env, agentDir, toolContext: chatToolContext(projectRoot), purpose: "deduction" }),
    ).rejects.toThrow(/缺少 toolContext\.deduction/);
    await expect(
      setupRuntime({ projectRoot, env, agentDir, toolContext: deductionToolContext(projectRoot), purpose: "chat" }),
    ).rejects.toThrow(/purpose 不是 deduction/);
  });
});

// ============ 4. 会话目录 + 装配结果 ============

describe("推演会话装配", () => {
  it("会话目录 = <项目根>/sessions/deduction，工具面走推演版、提示词为推演内核", async () => {
    const env = await createFauxEnv();
    const projectRoot = mkTempDir("ai-editor-k4-runtime-");
    const agentDir = mkTempDir("ai-editor-k4-agentdir3-");

    const runtime = await setupRuntime({
      projectRoot,
      env,
      agentDir,
      toolContext: deductionToolContext(projectRoot),
      purpose: "deduction",
    });
    try {
      const expectedDir = join(projectRoot, "sessions", "deduction");
      expect(projectDeductionSessionsDir(projectRoot)).toBe(expectedDir);
      expect(runtime.sessionManager.getSessionDir()).toBe(expectedDir);

      const activeNames = runtime.session.getActiveToolNames();
      expect(activeNames).toContain("submit_deduction_round");
      expect(activeNames.some((name) => name.startsWith("propose_"))).toBe(false);

      const prompt = runtime.session.systemPrompt;
      expect(prompt).toContain("剧情推演参谋");
      expect(prompt).toContain("submit_deduction_round");
      expect(prompt).toContain("候选不是事实");
      // 小说聊天版要点不得泄漏（三份常量同层并列，不是叠加的）
      expect(prompt).toContain("不写正文、不改大纲、不提案");
      expect(prompt).not.toContain("创作顾问");
    } finally {
      runtime.dispose();
    }
  });

  it("推演内核提示词点名的工具必须 ⊆ 推演工具清单（防两处漂移）", () => {
    const mentioned = [...new Set(DEDUCTION_KERNEL_PROMPT.match(/[a-z]+(?:_[a-z]+)+/g) ?? [])];
    expect(mentioned.length).toBeGreaterThan(0); // 提示词必须点名工具，否则本断言空转
    expect(mentioned.filter((name) => !(DEDUCTION_TOOLS as readonly string[]).includes(name))).toEqual([]);
    expect(mentioned).toContain("submit_deduction_round");
  });
});