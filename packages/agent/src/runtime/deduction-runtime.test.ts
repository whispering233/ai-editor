import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEDUCTION_TOOLS, TOOL_PERMISSION } from "@whispering233/ai-editor-shared";
import { listTools, type ToolContext } from "@whispering233/ai-editor-tools";
import { type FauxModelEnv, offlineRuntime, tempDir } from "../test-support/index.js";
import { projectDeductionSessionsDir } from "./paths.js";
import { createProjectRuntime, type ProjectRuntime } from "./project-runtime.js";
import { DEDUCTION_KERNEL_PROMPT } from "./system-prompt.js";
import { createCustomTools } from "./tools.js";

function chatToolContext(projectRoot: string): ToolContext {
  return { db: {} as ToolContext["db"], outlineDir: projectRoot, projectId: "proj-k4-deduction" };
}

function deductionToolContext(projectRoot: string): ToolContext {
  return {
    ...chatToolContext(projectRoot),
    deduction: { sessionId: "dd-1", params: { chapter_count: 2, labels: [null, null, null] } },
  };
}

const NOVEL_SCOPE_TOOLS = () =>
  listTools().filter((def) => def.scope === "novel" || def.scope === "common");

async function setupRuntime(options: {
  projectRoot: string;
  env: FauxModelEnv;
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

describe("前缀稳定性（缓存命中率的前提）", () => {
  it("同一 (projectRoot, kind, purpose) 连续装配两次：工具声明与 system prompt 逐字节相同", async () => {
    const { env, projectRoot, agentDir } = await offlineRuntime("ai-editor-k4-prefix-");
    const toolContext = deductionToolContext(projectRoot);

    const first = createCustomTools({ toolContext, kind: "novel", purpose: "deduction" });
    const second = createCustomTools({ toolContext, kind: "novel", purpose: "deduction" });
    const serialize = (defs: typeof first) =>
      JSON.stringify(defs.map((def) => [def.name, def.description, def.parameters]));
    expect(first.length).toBeGreaterThan(0);
    expect(serialize(second)).toBe(serialize(first));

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

describe("推演工具面", () => {
  it("purpose = deduction：只有自动权限工具（无任何提案工具），且含 submit_deduction_round", () => {
    const toolContext = deductionToolContext(tempDir("ai-editor-k4-tools-"));
    const names = createCustomTools({ toolContext, kind: "novel", purpose: "deduction" }).map((tool) => tool.name);

    const expected = NOVEL_SCOPE_TOOLS()
      .filter((def) => def.permission === TOOL_PERMISSION.AUTO)
      .filter((def) => def.annotationExclusive !== true)
      .map((def) => def.name);
    expect(names).toEqual(expected);

    const permissionOf = new Map(listTools().map((def) => [def.name, def.permission]));
    expect(names.filter((name) => permissionOf.get(name) !== TOOL_PERMISSION.AUTO)).toEqual([]);
    expect(names.some((name) => name.startsWith("propose_"))).toBe(false);
    expect(names).toContain("submit_deduction_round");
    expect(names).toContain("get_outline");
    expect(names).toContain("get_chapter_text");
  });

  it("purpose = chat：不含 submit_deduction_round，提案工具照常注册", () => {
    const toolContext = chatToolContext(tempDir("ai-editor-k4-tools-chat-"));
    const names = createCustomTools({ toolContext, kind: "novel" }).map((tool) => tool.name);
    expect(names).not.toContain("submit_deduction_round");
    expect(names).toContain("propose_create_entity");
    expect(names).toEqual(
      NOVEL_SCOPE_TOOLS()
        .filter((def) => def.deductionExclusive !== true)
        .filter((def) => def.annotationExclusive !== true)
        .map((def) => def.name),
    );
  });
});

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
    const { env, projectRoot, agentDir } = await offlineRuntime("ai-editor-k4-invariant-");
    await expect(
      setupRuntime({ projectRoot, env, agentDir, toolContext: chatToolContext(projectRoot), purpose: "deduction" }),
    ).rejects.toThrow(/缺少 toolContext\.deduction/);
    await expect(
      setupRuntime({ projectRoot, env, agentDir, toolContext: deductionToolContext(projectRoot), purpose: "chat" }),
    ).rejects.toThrow(/purpose 不是 deduction/);
  });
});

describe("推演会话装配", () => {
  it("会话目录 = <项目根>/sessions/deduction，工具面走推演版、提示词为推演内核", async () => {
    const { env, projectRoot, agentDir } = await offlineRuntime("ai-editor-k4-runtime-");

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
      expect(prompt).toContain("不写正文、不改大纲、不提案");
      expect(prompt).not.toContain("创作顾问");
    } finally {
      runtime.dispose();
    }
  });

  it("推演内核提示词点名的工具必须 ⊆ 推演工具清单（防两处漂移）", () => {
    const mentioned = [...new Set(DEDUCTION_KERNEL_PROMPT.match(/[a-z]+(?:_[a-z]+)+/g) ?? [])];
    expect(mentioned.length).toBeGreaterThan(0);
    expect(mentioned.filter((name) => !(DEDUCTION_TOOLS as readonly string[]).includes(name))).toEqual([]);
    expect(mentioned).toContain("submit_deduction_round");
  });
});