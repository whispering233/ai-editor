import { describe, expect, it } from "vitest";
import { PRACTICE_TOOLS } from "@whispering233/ai-editor-shared";
import { PRACTICE_KERNEL_PROMPT } from "./system-prompt.js";

function mentionedIdentifiers(prompt: string): string[] {
  return [...new Set(prompt.match(/[a-z]+(?:_[a-z]+)+/g) ?? [])];
}

describe("内核提示词 ↔ 工具名一致", () => {
  it("练习提示词提到的工具名必须 ⊆ 已注册的练习工具名（且全部练习工具都被点名）", () => {
    const mentioned = mentionedIdentifiers(PRACTICE_KERNEL_PROMPT);
    expect(mentioned.length).toBeGreaterThan(0);
    expect(mentioned.filter((name) => !(PRACTICE_TOOLS as readonly string[]).includes(name))).toEqual([]);
    expect([...mentioned].sort()).toEqual([...PRACTICE_TOOLS].sort());
  });
});
