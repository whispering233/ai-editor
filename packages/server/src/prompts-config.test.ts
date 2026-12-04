// 提示词覆盖文件单源测试（契约见 docs/design/20-context.md §1.1）
//
// 关注三件事：
// 1) **宽容读**：任何结构问题都整份忽略（回落内置）并报 invalid，绝不「用半份」；
// 2) **归一写**：空串 / 与内置逐字相同 → 不写该键（避免「假自定义」快照）；超限抛错；
// 3) **测试隔离**：函数收 `path` 参数，不靠改 HOME（范式同 `readConfiguredAgentDir`）。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BUILTIN_PROMPTS } from "@whispering233/ai-editor-agent";
import { MAX_PROMPT_OVERRIDE_CHARS } from "@whispering233/ai-editor-shared";
import {
  normalizePrompts,
  readPromptOverrides,
  readPromptsConfig,
  writePromptsConfig,
} from "./prompts-config.js";

const tmpDirs: string[] = [];

function mkTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "ai-editor-prompts-"));
  tmpDirs.push(dir);
  return dir;
}

/** 在临时目录写一份覆盖文件，返回路径 */
function writeFileAt(content: string): string {
  const path = join(mkTempDir(), "prompts.json");
  writeFileSync(path, content, "utf8");
  return path;
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("读取（宽容）", () => {
  it("文件缺失 → missing + 全内置", () => {
    const state = readPromptsConfig(join(mkTempDir(), "prompts.json"));
    expect(state).toEqual({ enabled: true, prompts: {}, fileStatus: "missing" });
  });

  it("正常文件：三键 + 未知键忽略 + version 可省略", () => {
    const path = writeFileAt(
      JSON.stringify({ prompts: { novel: "自定义小说", practice: "自定义练习", legacy: "忽略我" } }),
    );
    expect(readPromptsConfig(path)).toEqual({
      enabled: true, // 缺 enabled = 开
      prompts: { novel: "自定义小说", practice: "自定义练习" },
      fileStatus: "ok",
    });
  });

  it("空串 / 全空白 = 该项未覆盖（不是「覆盖成空提示词」）", () => {
    const path = writeFileAt(JSON.stringify({ prompts: { novel: "", practice: "   " } }));
    expect(readPromptsConfig(path).prompts).toEqual({});
  });

  it("enabled:false 保留文本但装配时全用内置", () => {
    const path = writeFileAt(JSON.stringify({ enabled: false, prompts: { novel: "自定义" } }));
    expect(readPromptsConfig(path).enabled).toBe(false);
    expect(readPromptsConfig(path).prompts).toEqual({ novel: "自定义" }); // 文本仍在（调试页要能显示/恢复）
    expect(readPromptOverrides(path)).toEqual({}); // 装配口径 = 忽略
  });

  it.each([
    ["坏 JSON", "{ not json"],
    ["顶层是数组", "[]"],
    ["version 不为 1", JSON.stringify({ version: 2, prompts: { novel: "x" } })],
    ["enabled 非布尔", JSON.stringify({ enabled: "yes", prompts: { novel: "x" } })],
    ["prompts 非对象", JSON.stringify({ prompts: "not-object" })],
    ["某项非字符串", JSON.stringify({ prompts: { novel: 42 } })],
  ])("%s → 整份忽略 + invalid（不静默用半份）", (_label, content) => {
    const state = readPromptsConfig(writeFileAt(content));
    expect(state.fileStatus).toBe("invalid");
    expect(state.prompts).toEqual({});
    expect(state.error).toBeTruthy();
    expect(readPromptOverrides(writeFileAt(content))).toEqual({});
  });
});

describe("归一写入", () => {
  it("trim、丢空、丢「与内置逐字相同」，并落 version + enabled + prompts", () => {
    const path = join(mkTempDir(), "nested", "prompts.json"); // 父目录自动创建
    const state = writePromptsConfig(
      {
        enabled: true,
        prompts: {
          novel: `  ${BUILTIN_PROMPTS.novel}  `, // 与内置一致（仅空白差异）→ 不写
          practice: "  自定义练习  ",
          deduction: "   ", // 空 → 不写
        },
      },
      path,
    );
    expect(state).toEqual({ enabled: true, prompts: { practice: "自定义练习" }, fileStatus: "ok" });
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({
      version: 1,
      enabled: true,
      prompts: { practice: "自定义练习" },
    });
  });

  it("整份写入 = 覆盖（旧键消失）", () => {
    const path = join(mkTempDir(), "prompts.json");
    writePromptsConfig({ enabled: true, prompts: { novel: "第一版", practice: "旧的" } }, path);
    const state = writePromptsConfig({ enabled: true, prompts: { novel: "第二版" } }, path);
    expect(state.prompts).toEqual({ novel: "第二版" });
  });

  it("超限抛 RangeError（路由层还会先按 zod 出 400）", () => {
    expect(() =>
      normalizePrompts({ enabled: true, prompts: { novel: "a".repeat(MAX_PROMPT_OVERRIDE_CHARS + 1) } }),
    ).toThrow(RangeError);
  });
});

describe("源码守卫：覆盖不得成为工具注册的输入", () => {
  it("prompts-config.ts 不 import tools 包（结构性边界，同 docs/design/20-context.md §1.1）", () => {
    const source = readFileSync(new URL("./prompts-config.ts", import.meta.url), "utf8");
    // 只看真正的模块引用（静态 import / 动态 import），不误伤注释里对该包的说明
    expect(source).not.toMatch(/from\s+["']@whispering233\/ai-editor-tools["']/);
    expect(source).not.toMatch(/import\(\s*["']@whispering233\/ai-editor-tools["']\s*\)/);
  });
});
