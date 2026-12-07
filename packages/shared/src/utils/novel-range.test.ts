// 章区间解析（docs/api/10-api-project.md「章区间范围」）
//
// 钉住四件事：只认可见章、编号不重编（切片不产生新编号）、to 早于 from 拒、范围内空拒。
import { describe, expect, it } from "vitest";
import { resolveNovelRange, volumeChaptersInRange } from "./novel-range";
import type { VisibleOutlineNumbering } from "./outline-numbering";

/** 两卷五章：vol-1[ch-1..ch-3] / vol-2[ch-4, ch-5] */
function numbering(): VisibleOutlineNumbering {
  const chapter = (id: string, n: number, volumeId: string, volumeLabel: string) => ({
    chapterId: id,
    chapterTitle: `第${n}章`,
    chapterNumber: n,
    chapterLabel: `第${n}章`,
    volumeId,
    volumeLabel,
    volumeTitle: volumeId === "vol-1" ? "第一卷" : "第二卷",
  });
  return {
    volumes: [
      { volumeId: "vol-1", volumeTitle: "第一卷", volumeLabel: "第1卷" },
      { volumeId: "vol-2", volumeTitle: "第二卷", volumeLabel: "第2卷" },
    ],
    chapters: [
      chapter("ch-1", 1, "vol-1", "第1卷"),
      chapter("ch-2", 2, "vol-1", "第1卷"),
      chapter("ch-3", 3, "vol-1", "第1卷"),
      chapter("ch-4", 4, "vol-2", "第2卷"),
      chapter("ch-5", 5, "vol-2", "第2卷"),
    ],
  };
}

describe("resolveNovelRange", () => {
  it("都不给 = 全书；只给起点 / 只给终点各取一半（含端点）", () => {
    expect([...resolveNovelRange(numbering(), {}).ok ? (resolveNovelRange(numbering(), {}) as { chapterIds: Set<string> }).chapterIds : []]).toEqual([
      "ch-1", "ch-2", "ch-3", "ch-4", "ch-5",
    ]);
    const fromOnly = resolveNovelRange(numbering(), { fromChapterId: "ch-3" });
    expect(fromOnly.ok && [...fromOnly.chapterIds]).toEqual(["ch-3", "ch-4", "ch-5"]);
    const toOnly = resolveNovelRange(numbering(), { toChapterId: "ch-2" });
    expect(toOnly.ok && [...toOnly.chapterIds]).toEqual(["ch-1", "ch-2"]);
  });

  it("中段：ch-2 → ch-4（跨卷）", () => {
    const result = resolveNovelRange(numbering(), { fromChapterId: "ch-2", toChapterId: "ch-4" });
    expect(result.ok && [...result.chapterIds]).toEqual(["ch-2", "ch-3", "ch-4"]);
  });

  it("不可见 / 不存在 / 卷 id ⇒ chapter_not_found（不静默忽略）", () => {
    for (const fromChapterId of ["ch-missing", "vol-1"]) {
      const result = resolveNovelRange(numbering(), { fromChapterId });
      expect(result.ok ? null : result.reason).toBe("chapter_not_found");
    }
  });

  it("to 早于 from ⇒ reversed", () => {
    const result = resolveNovelRange(numbering(), { fromChapterId: "ch-4", toChapterId: "ch-2" });
    expect(result.ok ? null : result.reason).toBe("reversed");
  });

  it("同一章 → 只含该章的合法区间（不是空区间）", () => {
    const result = resolveNovelRange(numbering(), { fromChapterId: "ch-3", toChapterId: "ch-3" });
    expect(result.ok && [...result.chapterIds]).toEqual(["ch-3"]);
  });
});

describe("volumeChaptersInRange", () => {
  it("只列命中章的卷；卷内顺序 = 阅读序", () => {
    const result = resolveNovelRange(numbering(), { fromChapterId: "ch-3", toChapterId: "ch-4" });
    if (!result.ok) throw new Error("expected ok");
    const byVolume = volumeChaptersInRange(numbering(), result.chapterIds);
    expect([...byVolume.keys()]).toEqual(["vol-1", "vol-2"]);
    expect(byVolume.get("vol-1")).toEqual(["ch-3"]);
    expect(byVolume.get("vol-2")).toEqual(["ch-4"]);
  });

  it("整卷落在区间外 ⇒ 该卷不出现", () => {
    const result = resolveNovelRange(numbering(), { fromChapterId: "ch-1", toChapterId: "ch-2" });
    if (!result.ok) throw new Error("expected ok");
    expect([...volumeChaptersInRange(numbering(), result.chapterIds).keys()]).toEqual(["vol-1"]);
  });
});
