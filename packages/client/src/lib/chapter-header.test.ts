// 页头折叠判据（契约 = docs/ui/DESIGN.md `writing-page`「页头按正文列宽折叠」）。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chapterHeaderDensity, WRITING_HEADER_FOLD_MIN_WIDTH } from "./chapter-header";

describe("chapterHeaderDensity", () => {
  it("未测到宽度（首帧）→ compact（宁可先少两枚，也不闪一帧裁切）", () => {
    expect(chapterHeaderDensity(null)).toBe("compact");
  });

  it("阈值两侧：340 = full，339 = compact（严格小于才折叠）", () => {
    expect(WRITING_HEADER_FOLD_MIN_WIDTH).toBe(340);
    expect(chapterHeaderDensity(WRITING_HEADER_FOLD_MIN_WIDTH)).toBe("full");
    expect(chapterHeaderDensity(WRITING_HEADER_FOLD_MIN_WIDTH - 1)).toBe("compact");
    expect(chapterHeaderDensity(2000)).toBe("full");
  });

  it("DESIGN.md 登记同值（改阈值必须同步文档）", () => {
    const design = readFileSync(
      new URL("../../../../docs/ui/DESIGN.md", import.meta.url),
      "utf8",
    );
    expect(design).toContain("`WRITING_HEADER_FOLD_MIN_WIDTH`（340");
  });
});
