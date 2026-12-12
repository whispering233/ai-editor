import { describe, expect, it } from "vitest";
import {
  INLINE_SUGGESTION_AUTO_COOLDOWN_MS,
  INLINE_SUGGESTION_BEFORE_CHARS,
  INLINE_SUGGESTION_FIRST_TOKEN_MS,
  INLINE_SUGGESTION_IDLE_MS,
  INLINE_SUGGESTION_MAX_ENTITIES,
  INLINE_SUGGESTION_PREV_TAIL_CHARS,
  MAX_INLINE_SUGGESTION_CHARS,
} from "./inline-suggestion.js";

describe("行内补全常量", () => {
  it("字面上限 = 一个自然段的合理长度（100–400 之间）", () => {
    expect(MAX_INLINE_SUGGESTION_CHARS).toBe(240);
    expect(MAX_INLINE_SUGGESTION_CHARS).toBeGreaterThanOrEqual(100);
    expect(MAX_INLINE_SUGGESTION_CHARS).toBeLessThanOrEqual(400);
  });

  it("光标前上界 > 字面上限（否则长章里只发得出很短的上下文）", () => {
    expect(INLINE_SUGGESTION_BEFORE_CHARS).toBe(2000);
    expect(INLINE_SUGGESTION_BEFORE_CHARS).toBeGreaterThan(MAX_INLINE_SUGGESTION_CHARS);
  });

  it("上章结尾与实体名录都是「小注入」量级", () => {
    expect(INLINE_SUGGESTION_PREV_TAIL_CHARS).toBe(300);
    expect(INLINE_SUGGESTION_PREV_TAIL_CHARS).toBeLessThan(INLINE_SUGGESTION_BEFORE_CHARS);
    expect(INLINE_SUGGESTION_MAX_ENTITIES).toBe(20);
    expect(Number.isSafeInteger(INLINE_SUGGESTION_MAX_ENTITIES)).toBe(true);
  });

  it("空闲阈值与冷却都是正毫秒，且冷却 > 空闲（否则冷却形同虚设）", () => {
    expect(INLINE_SUGGESTION_IDLE_MS).toBe(4000);
    expect(INLINE_SUGGESTION_AUTO_COOLDOWN_MS).toBe(8000);
    expect(INLINE_SUGGESTION_AUTO_COOLDOWN_MS).toBeGreaterThan(INLINE_SUGGESTION_IDLE_MS);
    expect(INLINE_SUGGESTION_FIRST_TOKEN_MS).toBeGreaterThan(INLINE_SUGGESTION_IDLE_MS * 2);
    expect(INLINE_SUGGESTION_FIRST_TOKEN_MS).toBeGreaterThanOrEqual(40000);
  });
});
