// 行内补全输出规则（shared 纯函数，服务端止损与客户端显示共用）
import { describe, expect, it } from "vitest";
import { INLINE_SUGGESTION_BEFORE_CHARS, MAX_INLINE_SUGGESTION_CHARS } from "../constants/inline-suggestion.js";
import { isCompletionOverflow, trimCompletionText } from "./inline-suggestion.js";

describe("trimCompletionText", () => {
  it("不跨段：只留第一段（换行之后整段丢弃）", () => {
    expect(trimCompletionText("他推开门。\n门后有人。")).toBe("他推开门。");
    expect(trimCompletionText("他推开门。\r\n门后有人。")).toBe("他推开门。");
  });

  it("超字面上限：优先截在句末，而不是把句子砍半", () => {
    const long = "他推开门。".repeat(Math.ceil(MAX_INLINE_SUGGESTION_CHARS / 5) + 5);
    const trimmed = trimCompletionText(long);
    expect(trimmed.length).toBeLessThanOrEqual(MAX_INLINE_SUGGESTION_CHARS);
    expect(trimmed.endsWith("。")).toBe(true);
  });

  it("没有句末标点时硬截到上限（不留半句以外的垃圾）", () => {
    const trimmed = trimCompletionText("字".repeat(MAX_INLINE_SUGGESTION_CHARS + 50));
    expect(trimmed.length).toBe(MAX_INLINE_SUGGESTION_CHARS);
  });

  it("剥掉整段包裹的引号（内部引号不动），并去掉尾随空白", () => {
    expect(trimCompletionText("“他推开门。”")).toBe("他推开门。");
    expect(trimCompletionText('"他推开门。"')).toBe("他推开门。");
    expect(trimCompletionText("「他说“走”。」")).toBe("他说“走”。");
    expect(trimCompletionText("  他推开门。  ")).toBe("他推开门。");
  });

  it("空串 / 纯空白 → 空串（调用方据此判定「没有可用提议」）", () => {
    expect(trimCompletionText("")).toBe("");
    expect(trimCompletionText("  \n ")).toBe("");
  });
});

describe("isCompletionOverflow", () => {
  it("出现换行即越界（不跨段是硬边界）", () => {
    expect(isCompletionOverflow("他推开门。\n")).toBe(true);
  });

  it("到字面上限即越界", () => {
    expect(isCompletionOverflow("字".repeat(MAX_INLINE_SUGGESTION_CHARS))).toBe(true);
    expect(isCompletionOverflow("字".repeat(MAX_INLINE_SUGGESTION_CHARS - 1))).toBe(false);
  });

  it("光标前上界与输出上界是两个概念（前者远大于后者）", () => {
    expect(INLINE_SUGGESTION_BEFORE_CHARS).toBeGreaterThan(MAX_INLINE_SUGGESTION_CHARS);
  });
});
