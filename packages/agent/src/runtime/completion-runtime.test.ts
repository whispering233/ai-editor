// 行内补全会话的装配契约（docs/design/90-inline-completion.md §3）
//
// 覆盖：
// - 工具白名单：`includeTools: []` = 零工具；不传白名单时集合与改动前逐项相同（正交，不是替换）
// - 会话目录：`sessionsDirOf` 的表里 completion → `sessions/completion`（不进聊天列表）
// - 装配结果：`purpose = "completion"` 的 system prompt 两次装配**逐字节相同**（前缀缓存的前提），
//   且用的是补全那份内核提示词（不是小说版——后者明写「不生成正文」）
// - 会话落盘：prompt 之后文件只出现在 `sessions/completion/`
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { fauxAssistantMessage, getCurrentTools } from "@earendil-works/pi-ai";
import { buildSessionProjection } from "@earendil-works/pi-coding-agent";
import type { ToolContext } from "@whispering233/ai-editor-tools";
import { listTools } from "@whispering233/ai-editor-tools";
import { type FauxModelEnv, offlineRuntime } from "../test-support/index.js";
import { sessionsDirOf } from "./paths.js";
import { createProjectRuntime, type ProjectRuntime } from "./project-runtime.js";
import { COMPLETION_KERNEL_PROMPT } from "./system-prompt.js";
import { createCustomTools } from "./tools.js";


function toolContextFor(projectRoot: string): ToolContext {
  return { db: {} as ToolContext["db"], outlineDir: projectRoot, projectId: "proj-completion-test" };
}

async function setupCompletionRuntime(options: {
  projectRoot: string;
  env: FauxModelEnv;
  agentDir: string;
}): Promise<ProjectRuntime> {
  return createProjectRuntime({
    projectRoot: options.projectRoot,
    kind: "novel",
    toolContext: toolContextFor(options.projectRoot),
    agentDir: options.agentDir,
    modelRuntime: options.env.modelRuntime,
    model: options.env.model,
    purpose: "completion",
  });
}

describe("工具白名单（includeTools）", () => {
  const toolContext = toolContextFor("/tmp/whitelist");

  it("空数组 = 零工具（行内补全会话）", () => {
    expect(createCustomTools({ toolContext, kind: "novel", includeTools: [] })).toEqual([]);
  });

  it("与既有三层过滤正交：传全集与不传白名单结果逐项相同", () => {
    const all = listTools().map((tool) => tool.name);
    const without = createCustomTools({ toolContext, kind: "novel" }).map((tool) => tool.name);
    const withAll = createCustomTools({ toolContext, kind: "novel", includeTools: all }).map((tool) => tool.name);
    expect(withAll).toEqual(without);
    expect(without.length).toBeGreaterThan(0);
  });

  it("只保留白名单里的工具（名字不在清单里的静默忽略，不报错）", () => {
    const picked = createCustomTools({
      toolContext,
      kind: "novel",
      includeTools: ["get_outline", "no_such_tool"],
    }).map((tool) => tool.name);
    expect(picked).toEqual(["get_outline"]);
  });
});

describe("会话目录映射", () => {
  it("completion → <root>/sessions/completion，chat → <root>/sessions", () => {
    const root = "/tmp/some-book";
    expect(sessionsDirOf(root, "completion")).toBe(join(resolve(root), "sessions", "completion"));
    expect(sessionsDirOf(root, "deduction")).toBe(join(resolve(root), "sessions", "deduction"));
    expect(sessionsDirOf(root, "chat")).toBe(join(resolve(root), "sessions"));
  });
});

describe("补全运行时的装配", () => {
  it("system prompt 两次装配逐字节相同，且是补全那份内核提示词", async () => {
    const { env, projectRoot, agentDir } = await offlineRuntime("ai-editor-completion-prefix-");

    const first = await setupCompletionRuntime({ projectRoot, env, agentDir });
    const second = await setupCompletionRuntime({ projectRoot, env, agentDir });
    try {
      const prompt = first.session.systemPrompt;
      expect(prompt).toBe(second.session.systemPrompt); // 前缀稳定性 = 缓存命中的前提
      expect(prompt).toContain(COMPLETION_KERNEL_PROMPT.slice(0, 20));
      // 不复用小说版：那句「不生成正文」会与本轮任务直接相反
      expect(prompt).not.toContain("不生成正文");
    } finally {
      first.dispose();
      second.dispose();
    }
  });

  it("工具声明为空，且会话文件只落在 sessions/completion", async () => {
    const { env, projectRoot, agentDir } = await offlineRuntime("ai-editor-completion-dir-");
    env.faux.setResponses([fauxAssistantMessage("他推开门。")]);

    const runtime = await setupCompletionRuntime({ projectRoot, env, agentDir });
    try {
      // 工具声明为空：投影里没有工具（= 前缀里省掉整块工具说明）
      const projection = buildSessionProjection([...runtime.session.sessionManager.getEntries()]);
      expect(getCurrentTools(projection.messages)).toEqual([]);

      await runtime.session.prompt("接着写");
      const completionDir = join(projectRoot, "sessions", "completion");
      const chatDir = join(projectRoot, "sessions");
      expect(readdirSync(completionDir).filter((name) => name.endsWith(".jsonl"))).toHaveLength(1);
      // 聊天目录里不带它（`sessions/` 下只有子目录，没有平铺的 jsonl）
      expect(readdirSync(chatDir).filter((name) => name.endsWith(".jsonl"))).toEqual([]);
      expect(existsSync(join(chatDir, "completion"))).toBe(true);
    } finally {
      runtime.dispose();
    }
  });
});
