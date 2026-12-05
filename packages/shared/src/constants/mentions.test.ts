// 人物正文提及常量（2026-12）：默认 / 上限 / 摘录 / 词典最小词长。
import { describe, expect, it } from "vitest";
import {
  MENTION_DEFAULT_CHAPTER_LIMIT,
  MENTION_MAX_CHAPTER_LIMIT,
  MENTION_SNIPPETS_PER_CHAPTER,
  MENTION_SNIPPET_CONTEXT_CHARS,
  MIN_ENTITY_WORD_LENGTH,
} from "./mentions.js";

describe("人物正文提及常量", () => {
  it("默认页大小不超过上限，且都是正数", () => {
    expect(MENTION_DEFAULT_CHAPTER_LIMIT).toBeGreaterThan(0);
    expect(MENTION_MAX_CHAPTER_LIMIT).toBeGreaterThanOrEqual(MENTION_DEFAULT_CHAPTER_LIMIT);
    expect(MENTION_SNIPPETS_PER_CHAPTER).toBeGreaterThan(0);
    expect(MENTION_SNIPPET_CONTEXT_CHARS).toBeGreaterThan(0);
  });

  it("实体词典最小词长 = 2（分析词典与提及索引共用）", () => {
    expect(MIN_ENTITY_WORD_LENGTH).toBe(2);
  });
});