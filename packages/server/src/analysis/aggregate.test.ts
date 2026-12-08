// 聚合与排序单测（口径：docs/design/80-text-analysis.md §4）
// 集成用例一律用「实体词典 + 实体词」构造确定性输入（不依赖 ICU 对某个词的具体切法）；
// 门槛公式单独测 `topicChapterGate`。

import { describe, expect, it } from "vitest";
import { analyzeChapterTexts, topicChapterGate } from "./aggregate.js";
import { buildEntityDictionary } from "@whispering233/ai-editor-shared";

describe("topicChapterGate（短书保护）", () => {
  it("min(章数, max(最小章数, 比例 × 章数))", () => {
    expect(topicChapterGate(0)).toBe(0);
    expect(topicChapterGate(1)).toBe(1); // 短书：门槛被章数夹逼，不清空榜单
    expect(topicChapterGate(2)).toBe(2);
    expect(topicChapterGate(10)).toBe(3); // ceil(0.5) = 1 → max(3, 1) = 3
    expect(topicChapterGate(100)).toBe(5); // ceil(5) = 5
    expect(topicChapterGate(1000)).toBe(50);
  });

  it("门槛可用配置覆盖（三个值整体替换）", () => {
    expect(topicChapterGate(1000, { minDocFreq: 5, minDocRatio: 0.1, minCount: 8 })).toBe(100);
    expect(topicChapterGate(3, { minDocFreq: 5, minDocRatio: 0.1, minCount: 8 })).toBe(3); // 短书保护优先
  });
});

describe("analyzeChapterTexts", () => {
  it("空输入 → 0 / 0 与两个空数组", () => {
    const payload = analyzeChapterTexts([], buildEntityDictionary([]));
    expect(payload).toEqual({
      summary: { chapters: 0, chars: 0 },
      words: [],
      keywords: { entities: [], plain: [] },
    });
  });

  it("次数 / 章数 / chars 与词条类型", () => {
    const dict = buildEntityDictionary([{ name: "词条" }, { name: "骨笛" }]);
    const payload = analyzeChapterTexts(["词条词条骨笛", "词条"], dict);
    expect(payload.summary).toEqual({ chapters: 2, chars: "词条词条骨笛".length + "词条".length });
    expect(payload.words).toEqual([
      { word: "词条", count: 3, chapters: 2, kind: "entity" },
      { word: "骨笛", count: 1, chapters: 1, kind: "entity" },
    ]);
  });

  it("同分按码元序（丙 < 乙 < 甲）", () => {
    const dict = buildEntityDictionary([{ name: "甲甲" }, { name: "乙乙" }, { name: "丙丙" }]);
    const payload = analyzeChapterTexts(["甲甲乙乙丙丙"], dict);
    expect(payload.words.map((word) => word.word)).toEqual(["丙丙", "乙乙", "甲甲"]);
  });

  it("主题词：专有词豁免门槛（只出现 1 次也上榜），普通词受门槛约束", () => {
    const dict = buildEntityDictionary([{ name: "沈停云" }]);
    const payload = analyzeChapterTexts(["沈停云来了，声音很好听。"], dict);
    expect(payload.keywords.entities).toEqual([{ word: "沈停云", count: 1, chapters: 1 }]);
    // 普通词门槛 = 章节门槛 + 次数门槛（单章出现 1 次的普通词不可能上榜）
    expect(payload.keywords.plain.every((word) => word.count >= 8)).toBe(true);
  });

  it("词频清单上限 500（词表更大时截断，按次数取前 500）", () => {
    const names = Array.from({ length: 600 }, (_, index) => `专有词${index}`);
    const dict = buildEntityDictionary(names.map((name) => ({ name })));
    const payload = analyzeChapterTexts([names.join("")], dict);
    expect(payload.words).toHaveLength(500);
    expect(payload.words[0]?.count).toBe(1);
  });

  it("主题词每组上限 20", () => {
    const names = Array.from({ length: 30 }, (_, index) => `角色${index}`);
    const dict = buildEntityDictionary(names.map((name) => ({ name })));
    const payload = analyzeChapterTexts([names.join("")], dict);
    expect(payload.keywords.entities).toHaveLength(20);
    expect(payload.keywords.plain).toHaveLength(0);
  });

  it("主题词按覆盖率排序（跨章多者在前，而不是次数多者）", () => {
    const dict = buildEntityDictionary([{ name: "贯穿" }, { name: "偶现" }]);
    // 「偶现」次数更多（5 次）但只在一章；「贯穿」各章一次、覆盖 2 章
    const payload = analyzeChapterTexts(["贯穿偶现偶现偶现", "贯穿"], dict);
    expect(payload.words.map((word) => word.word)).toEqual(["偶现", "贯穿"]); // 词频按次数
    expect(payload.keywords.entities.map((word) => word.word)).toEqual(["贯穿", "偶现"]); // 主题按覆盖率
  });
});
