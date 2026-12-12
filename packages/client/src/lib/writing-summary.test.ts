import { describe, expect, it } from "vitest";
import { CHAPTER_SUMMARY_MESSAGE, canRequestChapterSummary } from "./writing-summary";

describe("canRequestChapterSummary（按钮可点性）", () => {
  it("正文已落库且非空 → 可点", () => {
    expect(canRequestChapterSummary(1200)).toBe(true);
  });

  it("空章 / 正文未落库（charCount 0）→ 不可点（AI 读不到可摘的内容）", () => {
    expect(canRequestChapterSummary(0)).toBe(false);
  });
});

describe("CHAPTER_SUMMARY_MESSAGE（用户可见文案）", () => {
  it("是发给 AI 的一句普通用户消息（非空、提到「本章正文」与「摘要」）", () => {
    expect(CHAPTER_SUMMARY_MESSAGE.trim()).not.toBe("");
    expect(CHAPTER_SUMMARY_MESSAGE).toContain("本章正文");
    expect(CHAPTER_SUMMARY_MESSAGE).toContain("摘要");
  });
});