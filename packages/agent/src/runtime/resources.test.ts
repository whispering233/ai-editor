// 资源加载选项：内核提示词选取（内置 / 覆盖）与「只改文本、不改工具面」
//
// 契约：docs/design/20-context.md §1.1（覆盖是可选整份替换，缺键回落内置）、
// docs/design/70-deduction.md §3.2（推演那份与聊天版并列、不拼接）。
// 这里只测**纯装配产物**（`ResourceLoaderOptions`），不建 pi 运行时——运行时的装配断言在
// `project-runtime.test.ts` / `deduction-runtime.test.ts`。
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildResourceLoaderOptions, composeSystemPrompt, LOGLINE_TITLE } from "./resources.js";
import { BUILTIN_PROMPTS } from "./system-prompt.js";

const tmpDirs: string[] = [];

function mkTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "ai-editor-resources-"));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("内核提示词的选取", () => {
  it("无覆盖 = 内置：聊天按 kind 取，推演按 purpose 取", () => {
    const root = mkTempDir();
    expect(buildResourceLoaderOptions(root, "novel").systemPrompt).toBe(BUILTIN_PROMPTS.novel);
    expect(buildResourceLoaderOptions(root, "practice").systemPrompt).toBe(BUILTIN_PROMPTS.practice);
    expect(buildResourceLoaderOptions(root, "novel", "deduction").systemPrompt).toBe(BUILTIN_PROMPTS.deduction);
  });

  it("有覆盖 = 整份替换；未覆盖的键回落内置（不是空串、不拼接内置）", () => {
    const root = mkTempDir();
    const overrides = { novel: "OVERRIDE_NOVEL_TOKEN", deduction: "OVERRIDE_DEDUCTION_TOKEN" };

    const novel = buildResourceLoaderOptions(root, "novel", "chat", overrides).systemPrompt;
    expect(novel).toBe("OVERRIDE_NOVEL_TOKEN");
    expect(novel).not.toContain(BUILTIN_PROMPTS.novel.slice(0, 8)); // 整份替换，不是追加

    // 推演覆盖只在 purpose = deduction 时生效（同一工作区的聊天仍走 novel 覆盖）
    expect(buildResourceLoaderOptions(root, "novel", "deduction", overrides).systemPrompt).toBe(
      "OVERRIDE_DEDUCTION_TOKEN",
    );
    expect(buildResourceLoaderOptions(root, "novel", "chat", overrides).systemPrompt).toBe("OVERRIDE_NOVEL_TOKEN");

    // 未给 practice 覆盖 → 回落内置
    expect(buildResourceLoaderOptions(root, "practice", "chat", overrides).systemPrompt).toBe(
      BUILTIN_PROMPTS.practice,
    );
  });

  it("覆盖不改变其余资源收窄项（扩展 / 技能 / 提示词模板仍全关、AGENTS.md 仍只认项目根）", () => {
    const root = mkTempDir();
    const options = buildResourceLoaderOptions(root, "novel", "chat", { novel: "X" });
    expect(options.noExtensions).toBe(true);
    expect(options.noSkills).toBe(true);
    expect(options.noPromptTemplates).toBe(true);
    // 空项目根 → 没有任何 AGENTS.md（不向上遍历、不读 agent dir）
    expect(options.agentsFilesOverride?.({ agentsFiles: [] })?.agentsFiles).toEqual([]);
  });
});

describe("书级故事字段（2026-12）：内核提示词之后的固定段", () => {
  const dir = mkTempDir();
  const kernel = BUILTIN_PROMPTS.novel;

  it("前提非空 ⇒ 在内核提示词之后追加；内核原文一字不改", () => {
    const prompt = buildResourceLoaderOptions(dir, "novel", "chat", undefined, "", "一个铸剑师的故事").systemPrompt!;
    expect(prompt.startsWith(kernel)).toBe(true);
    expect(prompt).toContain("一个铸剑师的故事");
    expect(prompt.indexOf("一个铸剑师的故事")).toBeGreaterThan(kernel.length);
  });

  it("一句话主线 + 前提都有 ⇒ 次序固定「内核 → 一句话主线 → 故事前提」", () => {
    const prompt = buildResourceLoaderOptions(dir, "novel", "chat", undefined, "铸剑师找回了师门", "一个铸剑师的故事")
      .systemPrompt!;
    const loglineAt = prompt.indexOf("铸剑师找回了师门");
    const premiseAt = prompt.indexOf("一个铸剑师的故事");
    expect(prompt.startsWith(kernel)).toBe(true);
    expect(loglineAt).toBeGreaterThan(kernel.length);
    expect(premiseAt).toBeGreaterThan(loglineAt);
    // 只有一条线时另一段（含标题）整段不出现
    expect(composeSystemPrompt(kernel, "只有主线", "")).toBe(`${kernel}\n\n${LOGLINE_TITLE}\n只有主线`);
  });

  it("两字段都为空 / 只有空白 ⇒ 与内核原文**逐字节相同**（不留空标题行）", () => {
    const none = buildResourceLoaderOptions(dir, "novel").systemPrompt;
    // 绝对断言（不能只比「两次装配相等」：两侧都追加标题时那条相对断言仍会通过）
    expect(none).toBe(kernel);
    expect(buildResourceLoaderOptions(dir, "novel", "chat", undefined, "", "").systemPrompt).toBe(kernel);
    expect(buildResourceLoaderOptions(dir, "novel", "chat", undefined, "   \n ", "   \n ").systemPrompt).toBe(kernel);
  });

  it("同一份内容两次装配逐字节相同（前缀稳定性：缓存不因装配抖动而失效）", () => {
    const once = composeSystemPrompt(kernel, "同一份主线", "同一份前提");
    const twice = composeSystemPrompt(kernel, "同一份主线", "同一份前提");
    expect(once).toBe(twice);
    expect(once.split("\n")).toEqual(twice.split("\n"));
  });
});
