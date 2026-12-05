// 书级提示词覆盖文件单源测试（契约见 docs/design/20-context.md §1.1）
//
// 关注四件事：
// 1) **宽容读**：任何结构问题都整份忽略（回落内置）并报 invalid，绝不「用半份」；越界键只忽略该项；
// 2) **归一写**：空串 / 与内置逐字相同 → 不写该键（避免「假自定义」快照）；零覆盖 → 删文件；超限抛错；
// 3) **按工作区收窄**：小说书三份 / 练习书一份（shared `PROMPT_KEYS_BY_KIND` 唯一派生）；
// 4) **测试隔离**：函数收 `root` 参数，不靠改 HOME / 真实工作区。
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BUILTIN_PROMPTS } from "@whispering233/ai-editor-agent";
import { MAX_PROMPT_OVERRIDE_CHARS } from "@whispering233/ai-editor-shared";
import {
  bookPromptsPath,
  normalizePrompts,
  promptKeysFor,
  readBookPromptOverrides,
  readBookPrompts,
  readLegacyPrompts,
  writeBookPrompts,
} from "./prompts-config.js";

const tmpDirs: string[] = [];

function mkTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "ai-editor-prompts-"));
  tmpDirs.push(dir);
  return dir;
}

/** 在临时目录写一份覆盖文件，返回目录 */
function dirWithContent(content: string): string {
  const dir = mkTempDir();
  writeFileSync(join(dir, "prompts.json"), content, "utf8");
  return dir;
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("适用键集（按工作区）", () => {
  it("小说三份 / 练习一份；派生自 shared PROMPT_KEYS_BY_KIND", () => {
    expect([...promptKeysFor("novel")]).toEqual(["novel", "deduction", "completion"]);
    expect([...promptKeysFor("practice")]).toEqual(["practice"]);
  });
});

describe("读取（宽容）", () => {
  it("文件缺失 → missing + 全内置", () => {
    expect(readBookPrompts(mkTempDir(), "novel")).toEqual({ enabled: true, prompts: {}, fileStatus: "missing" });
  });

  it("正常文件：只收本书适用的键 + 未知键忽略 + version 可省略", () => {
    const dir = dirWithContent(
      JSON.stringify({ prompts: { novel: "自定义小说", practice: "练习键（小说书不适用）", legacy: "忽略我" } }),
    );
    expect(readBookPrompts(dir, "novel")).toEqual({
      enabled: true, // 缺 enabled = 开
      prompts: { novel: "自定义小说" }, // practice 越界（忽略但不判坏）、legacy 未知
      fileStatus: "ok",
    });
    // 同一份文件在练习书里则只认 practice
    expect(readBookPrompts(dir, "practice").prompts).toEqual({ practice: "练习键（小说书不适用）" });
  });

  it("空串 / 全空白 = 该项未覆盖（不是「覆盖成空提示词」）", () => {
    const dir = dirWithContent(JSON.stringify({ prompts: { novel: "", deduction: "   " } }));
    expect(readBookPrompts(dir, "novel").prompts).toEqual({});
  });

  it("enabled:false 保留文本但装配时全用内置", () => {
    const dir = dirWithContent(JSON.stringify({ enabled: false, prompts: { novel: "自定义" } }));
    expect(readBookPrompts(dir, "novel").enabled).toBe(false);
    expect(readBookPrompts(dir, "novel").prompts).toEqual({ novel: "自定义" }); // 文本仍在（调试页要能显示/恢复）
    expect(readBookPromptOverrides(dir, "novel")).toEqual({}); // 装配口径 = 忽略
  });

  it.each([
    ["坏 JSON", "{ not json"],
    ["顶层是数组", "[]"],
    ["version 不为 1", JSON.stringify({ version: 2, prompts: { novel: "x" } })],
    ["enabled 非布尔", JSON.stringify({ enabled: "yes", prompts: { novel: "x" } })],
    ["prompts 非对象", JSON.stringify({ prompts: "not-object" })],
    ["适用键的值非字符串", JSON.stringify({ prompts: { novel: 42 } })],
  ])("%s → 整份忽略 + invalid（不静默用半份）", (_label, content) => {
    const state = readBookPrompts(dirWithContent(content), "novel");
    expect(state.fileStatus).toBe("invalid");
    expect(state.prompts).toEqual({});
    expect(state.error).toBeTruthy();
    expect(readBookPromptOverrides(dirWithContent(content), "novel")).toEqual({});
  });
});

describe("归一写入", () => {
  it("trim、丢空、丢「与内置逐字相同」，并落 version + enabled + prompts", () => {
    const dir = mkTempDir();
    const state = writeBookPrompts(
      dir,
      {
        enabled: true,
        prompts: {
          novel: `  ${BUILTIN_PROMPTS.novel}  `, // 与内置一致（仅空白差异）→ 不写
          deduction: "  自定义推演  ",
          completion: "   ", // 空 → 不写
        },
      },
      "novel",
    );
    expect(state).toEqual({ enabled: true, prompts: { deduction: "自定义推演" }, fileStatus: "ok" });
    expect(JSON.parse(readFileSync(bookPromptsPath(dir), "utf8"))).toEqual({
      version: 1,
      enabled: true,
      prompts: { deduction: "自定义推演" },
    });
  });

  it("整份写入 = 覆盖（旧键消失）；越界键被丢弃（路由层另有一道 400）", () => {
    const dir = mkTempDir();
    writeBookPrompts(dir, { enabled: true, prompts: { novel: "第一版", deduction: "旧的" } }, "novel");
    const state = writeBookPrompts(dir, { enabled: true, prompts: { novel: "第二版", practice: "越界" } }, "novel");
    expect(state.prompts).toEqual({ novel: "第二版" });
  });

  it("归一后一份覆盖也不剩 → 删掉文件（回到 missing，不留空文件进包/点亮 dirty）", () => {
    const dir = mkTempDir();
    writeBookPrompts(dir, { enabled: true, prompts: { novel: "先写一份" } }, "novel");
    expect(existsSync(bookPromptsPath(dir))).toBe(true);
    const state = writeBookPrompts(dir, { enabled: true, prompts: { novel: "  " } }, "novel");
    expect(state).toEqual({ enabled: true, prompts: {}, fileStatus: "missing" });
    expect(existsSync(bookPromptsPath(dir))).toBe(false);
  });

  it("超限抛 RangeError（路由层还会先按 zod 出 400）", () => {
    expect(() =>
      normalizePrompts({ enabled: true, prompts: { novel: "a".repeat(MAX_PROMPT_OVERRIDE_CHARS + 1) } }, ["novel"]),
    ).toThrow(RangeError);
  });
});

describe("旧本机配置（已退役，只读导入源）", () => {
  it("只返回本书适用、非空、且与内置不同的文本（不搬 enabled）", () => {
    const dir = mkTempDir();
    const path = join(dir, "prompts.json");
    writeFileSync(
      path,
      JSON.stringify({
        enabled: false, // 旧开关不参与导入
        prompts: {
          novel: "  旧小说文本  ",
          practice: "练习键（小说书不适用）",
          deduction: BUILTIN_PROMPTS.deduction, // 与内置相同 → 不算可导入
          completion: "   ",
        },
      }),
      "utf8",
    );
    expect(readLegacyPrompts("novel", path)).toEqual({ novel: "旧小说文本" });
    expect(readLegacyPrompts("practice", path)).toEqual({ practice: "练习键（小说书不适用）" });
  });

  it("文件缺失 / 坏 JSON → 无可用内容（不影响开书）", () => {
    const dir = mkTempDir();
    expect(readLegacyPrompts("novel", join(dir, "absent.json"))).toEqual({});
    const bad = join(dir, "bad.json");
    writeFileSync(bad, "{ nope", "utf8");
    expect(readLegacyPrompts("novel", bad)).toEqual({});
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
