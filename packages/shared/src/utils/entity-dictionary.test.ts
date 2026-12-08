// 实体词典单测（口径：docs/design/80-text-analysis.md §3.2）
// 只测纯函数：入典条件、最长优先、元字符转义、空词典退化、匹配的 ASCII 边界与 lastIndex 归零。

import { describe, expect, it } from "vitest";
import {
  buildEntityDictionary,
  escapeRegExpLiteral,
  findEntityMatches,
} from "./entity-dictionary.js";

describe("buildEntityDictionary", () => {
  it("收 name 与 alias、去重、单字不入典、空条目剔除", () => {
    const dict = buildEntityDictionary([
      { name: "沈停云" },
      { name: "沈停云" }, // 重复
      { name: "顾明", alias: "小明" },
      { name: "顾明", alias: "  小明  " }, // 去空白后重复
      { name: "甲" }, // 单字不入典
      { name: "   " }, // 空白剔除
      { name: "" },
    ]);
    expect(dict.words).toEqual(["沈停云", "小明", "顾明"]);
    expect(dict.wordSet.has("甲")).toBe(false);
    expect(dict.matcher).not.toBeNull();
  });

  it("最长优先：有「词条」与「词条等级」时，文本里的「词条等级」整词命中", () => {
    const dict = buildEntityDictionary([{ name: "词条" }, { name: "词条等级" }]);
    const matches = [..."词条等级提升".matchAll(dict.matcher!)].map((m) => m[0]);
    expect(matches).toEqual(["词条等级"]);
  });

  it("正则元字符按字面匹配（名字里的 . / ( ) 不得被当成模式）", () => {
    const dict = buildEntityDictionary([{ name: "A.B" }, { name: "x(y)" }]);
    expect([..."A.B AxB x(y)".matchAll(dict.matcher!)].map((m) => m[0])).toEqual(["A.B", "x(y)"]);
    expect(escapeRegExpLiteral("A.B")).toBe("A\\.B");
  });

  it("空词典 → words 为空、matcher 为 null（调用方直接走分词器）", () => {
    const dict = buildEntityDictionary([]);
    expect(dict.words).toEqual([]);
    expect(dict.matcher).toBeNull();
    expect(dict.wordSet.size).toBe(0);
  });

  it("同长度词条按码元序（平台无关的稳定顺序）", () => {
    const dict = buildEntityDictionary([{ name: "乙乙" }, { name: "甲甲" }, { name: "丙丙" }]);
    // 码元序：丙 U+4E19 < 乙 U+4E59 < 甲 U+7532（写死期望，不用 localeCompare 推）
    expect(dict.words).toEqual(["丙丙", "乙乙", "甲甲"]);
  });
});

describe("findEntityMatches", () => {
  it("最长优先 + ASCII 边界（Ann 不命中 Anna）", () => {
    const dict = buildEntityDictionary([{ name: "顾明" }, { name: "顾明远" }, { name: "Ann" }]);
    expect(findEntityMatches("顾明远 Ann Anna", dict)).toEqual([
      { word: "顾明远", from: 0, to: 3 },
      { word: "Ann", from: 4, to: 7 },
    ]);
  });

  it("alias 与含符号名字按字面匹配", () => {
    const dict = buildEntityDictionary([{ name: "沈停云", alias: "小明" }, { name: "A.B" }]);
    expect(findEntityMatches("小明与 A.B 和 AxB", dict)).toEqual([
      { word: "小明", from: 0, to: 2 },
      { word: "A.B", from: 4, to: 7 },
    ]);
  });

  it("连续调用结果一致，且不推进共享 matcher 的 lastIndex", () => {
    const dict = buildEntityDictionary([{ name: "顾明" }]);
    const text = "顾明来了顾明";
    const first = findEntityMatches(text, dict);
    expect(first).toEqual([
      { word: "顾明", from: 0, to: 2 },
      { word: "顾明", from: 4, to: 6 },
    ]);
    expect(findEntityMatches(text, dict)).toEqual(first);
    expect(dict.matcher!.lastIndex).toBe(0);
  });

  it("外部把 lastIndex 推到中间，函数仍从文本开头扫描", () => {
    const dict = buildEntityDictionary([{ name: "顾明" }]);
    dict.matcher!.lastIndex = 2;
    expect(findEntityMatches("顾明来了顾明", dict)).toHaveLength(2);
    expect(dict.matcher!.lastIndex).toBe(0);
  });

  it("空词典 → 无命中", () => {
    expect(findEntityMatches("abc", buildEntityDictionary([]))).toEqual([]);
  });
});
