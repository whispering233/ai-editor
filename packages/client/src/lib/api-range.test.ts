import { describe, expect, it } from "vitest";
import { novelRangeQuery } from "./api";

describe("novelRangeQuery", () => {
  it("都不给 ⇒ 空串（调用方据此不带 query）", () => {
    expect(novelRangeQuery(undefined)).toBe("");
    expect(novelRangeQuery({})).toBe("");
  });

  it("只给起点 / 只给终点 / 都给", () => {
    expect(novelRangeQuery({ fromChapterId: "ch-1" })).toBe("?from_chapter_id=ch-1");
    expect(novelRangeQuery({ toChapterId: "ch-3" })).toBe("?to_chapter_id=ch-3");
    expect(novelRangeQuery({ fromChapterId: "ch-1", toChapterId: "ch-3" })).toBe(
      "?from_chapter_id=ch-1&to_chapter_id=ch-3",
    );
  });

  it("章 id 做 URL 编码（不拼裸值）", () => {
    expect(novelRangeQuery({ fromChapterId: "ch 1&x" })).toBe("?from_chapter_id=ch%201%26x");
  });
});
