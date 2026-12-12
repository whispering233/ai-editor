import { describe, expect, it } from "vitest";
import { ANNOTATION_QUOTE_MIN_MATCH_CHARS } from "@whispering233/ai-editor-shared";
import { findQuoteInBlock, normalizeWithIndex, quoteExistsInText } from "./annotation-anchor";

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
    expect(indexMap).toEqual([0, 4, 6, 7]);
  });

  it("空串与纯空白：不产生前导空格", () => {
    expect(normalizeWithIndex("").text).toBe("");
    expect(normalizeWithIndex("   ").text).toBe("");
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
