// 批注锚点匹配测试（docs/design/95-annotations.md §4）
//
// 三条降级各一条真值：精确 → 归一空白 → orphan；外加两条边界：
// - 短引文（< ANNOTATION_QUOTE_MIN_MATCH_CHARS）一律 orphan（太短会命中多处，高亮到错段落更糟）
// - 归一命中的区间必须映射回**原文本偏移**（折叠掉多少空白就错多少位，这是最容易写错的一处）

import { describe, expect, it } from "vitest";
import { ANNOTATION_QUOTE_MIN_MATCH_CHARS } from "@whispering233/ai-editor-shared";
import { anchorAnnotations, findQuoteInBlock, normalizeWithIndex, quoteExistsInText } from "./annotation-anchor";

const blocks = [
  { blockId: "b1", text: "他推开门，风灌了进来。" },
  { blockId: "b2", text: "桌上的信还在原地，落款是三个月前的日期。" },
];

describe("findQuoteInBlock", () => {
  it("精确命中：给出块内区间，normalized = false", () => {
    expect(findQuoteInBlock("他推开门，风灌了进来。", "风灌了进来")).toEqual({
      from: 5,
      to: 10,
      normalized: false,
    });
  });

  it("空白不同（换行 / 空格）两个方向都命中，且区间映射回原文", () => {
    const squeeze = (value: string) => value.replace(/\s+/g, "");
    const text = "他推开门，\n风   灌了进来。";
    const hit = findQuoteInBlock(text, "风 灌了进来")!;
    expect(hit.normalized).toBe(true);
    // 切出来的原文片段（去掉空白）必须与引文（去掉空白）逐字相同——不是错位几个字符的另一个片断
    expect(squeeze(text.slice(hit.from, hit.to))).toBe(squeeze("风 灌了进来"));
  });

  it("引文含换行而正文没有 → 同样归一命中", () => {
    const hit = findQuoteInBlock("落款是三个月前的日期。", "落款是\n三个月前")!;
    expect(hit.normalized).toBe(true);
    expect("落款是三个月前的日期。".slice(hit.from, hit.to)).toBe("落款是三个月前");
  });

  it("短于最小匹配长度的引文一律 null（太短会命中多处）", () => {
    const short = "甲".repeat(ANNOTATION_QUOTE_MIN_MATCH_CHARS - 1);
    expect(findQuoteInBlock(`开头${short}结尾`, short)).toBeNull();
    // 恰好到下限则照常匹配
    const ok = "甲".repeat(ANNOTATION_QUOTE_MIN_MATCH_CHARS);
    expect(findQuoteInBlock(`开头${ok}结尾`, ok)).not.toBeNull();
  });

  it("正文里确实没有 → null（不去模糊猜）", () => {
    expect(findQuoteInBlock("他推开门，风灌了进来。", "他推开门，雨灌了进来")).toBeNull();
  });
});

describe("normalizeWithIndex", () => {
  it("空白全部去掉，且索引表指回原文", () => {
    const { text, indexMap } = normalizeWithIndex("甲   乙\n丙");
    expect(text).toBe("甲乙丙");
    expect(indexMap).toEqual([0, 4, 6, 7]); // 每个归一字符 → 原文下标 + 末尾哨兵
  });

  it("空串与纯空白：不产生前导空格", () => {
    expect(normalizeWithIndex("").text).toBe("");
    expect(normalizeWithIndex("   ").text).toBe("");
  });
});

describe("anchorAnnotations", () => {
  it("分别锚到各自块；找不到的进 orphanIds（顺序 = 入参顺序）", () => {
    const result = anchorAnnotations(
      [
        { id: "ann-1", quote: "风灌了进来" },
        { id: "ann-2", quote: "这段正文里根本没有" },
        { id: "ann-3", quote: "落款是三个月前" },
      ],
      blocks,
    );
    expect(result.hits.map((hit) => [hit.id, hit.blockId])).toEqual([
      ["ann-1", "b1"],
      ["ann-3", "b2"],
    ]);
    expect(result.orphanIds).toEqual(["ann-2"]);
  });

  it("同一条批注只画一处：跨两个块都能命中时取第一个块", () => {
    const duplicated = [
      { blockId: "b1", text: "重复出现的一句话" },
      { blockId: "b2", text: "重复出现的一句话" },
    ];
    const result = anchorAnnotations([{ id: "ann-1", quote: "重复出现的一句话" }], duplicated);
    expect(result.hits).toHaveLength(1);
    expect(result.hits[0]?.blockId).toBe("b1");
  });

  it("空批注列表 → 两个空数组（不抛错）", () => {
    expect(anchorAnnotations([], blocks)).toEqual({ hits: [], orphanIds: [] });
  });
});

describe("quoteExistsInText（抽屉 orphan 判定）", () => {
  it("在正文里 → true（精确或去空白归一后）", () => {
    expect(quoteExistsInText("他推开门，风灌了进来。", "风灌了进来")).toBe(true);
    expect(quoteExistsInText("他推开\n门，风灌了进来。", "他推开门")).toBe(true);
  });

  it("改过字 / 太短 → false（不进高亮，落 orphan 分组）", () => {
    expect(quoteExistsInText("他推开门，风灌了进来。", "他推开门，雨灌了进来")).toBe(false);
    expect(quoteExistsInText("他推开门", "他")).toBe(false);
  });
});
