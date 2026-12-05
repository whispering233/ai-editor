// 提示词覆盖常量测试（契约见 docs/design/20-context.md §1.1）
import { describe, expect, expectTypeOf, it } from "vitest";
import { MAX_PROMPT_OVERRIDE_CHARS, PROMPT_KEY_LABELS, PROMPT_KEYS, PROMPT_KEYS_BY_KIND, type PromptKey } from "./prompt.js";
import { WORKSPACE_KINDS } from "./workspace.js";

describe("内核提示词键", () => {
  it("四键固定，顺序 = 调试页 Segmented 的顺序", () => {
    expect(PROMPT_KEYS).toEqual(["novel", "practice", "deduction", "completion"]);
    expectTypeOf<PromptKey>().toEqualTypeOf<"novel" | "practice" | "deduction" | "completion">();
  });

  it("每个键都有非空中文标签（用户语言，不出现 kind / purpose）", () => {
    expect(Object.keys(PROMPT_KEY_LABELS).sort()).toEqual([...PROMPT_KEYS].sort());
    for (const key of PROMPT_KEYS) {
      expect(PROMPT_KEY_LABELS[key].length).toBeGreaterThan(0);
      expect(PROMPT_KEY_LABELS[key]).not.toMatch(/novel|practice|deduction|completion/); // 标签必须是用户语言
    }
  });

  it("单项上限是正整数，且容得下内置提示词（千余字量级）", () => {
    expect(Number.isSafeInteger(MAX_PROMPT_OVERRIDE_CHARS)).toBe(true);
    expect(MAX_PROMPT_OVERRIDE_CHARS).toBeGreaterThan(2000);
  });

  it("适用键集按工作区收窄：每个 kind 都有非空集合，并集正好是 PROMPT_KEYS（不孤儿 / 不重复）", () => {
    expect(Object.keys(PROMPT_KEYS_BY_KIND).sort()).toEqual([...WORKSPACE_KINDS].sort());
    const all = Object.values(PROMPT_KEYS_BY_KIND).flat();
    expect([...all].sort()).toEqual([...PROMPT_KEYS].sort()); // 每个键恰好属于一个 kind
    for (const kind of WORKSPACE_KINDS) {
      expect(PROMPT_KEYS_BY_KIND[kind].length).toBeGreaterThan(0);
    }
    // 小说书能发起的会话：聊天 / 推演生成 / 行内补全；练习书只有练习聊天
    expect([...PROMPT_KEYS_BY_KIND.novel]).toEqual(["novel", "deduction", "completion"]);
    expect([...PROMPT_KEYS_BY_KIND.practice]).toEqual(["practice"]);
  });
});
