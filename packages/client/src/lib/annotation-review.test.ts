// 批注审稿的刷新判定与行分组（docs/design/95-annotations.md §5）
//
// 这里盯的是「最易错但最难在浏览器里复现」的三条：
// - details 帧的 seq 去重（同一帧不得刷两次）
// - 帧归属（别的章的落库行不得刷本页）
// - 全部被跳过（details.created 为空）时只有本页正在审才刷
import { describe, expect, it } from "vitest";
import {
  annotationDetailsChapterId,
  annotationRows,
  shouldRefreshAnnotations,
} from "./annotation-review";

const base = {
  seq: 7,
  consumedSeq: 6,
  tool: "submit_annotations",
  signalChapterId: "ch-1",
  chapterId: "ch-1",
  reviewing: true,
};

describe("shouldRefreshAnnotations", () => {
  it("新帧 + 同一章 ⇒ 刷新", () => {
    expect(shouldRefreshAnnotations(base)).toBe(true);
  });

  it("同一帧已消费过 ⇒ 不刷（seq 去重）", () => {
    expect(shouldRefreshAnnotations({ ...base, consumedSeq: 7 })).toBe(false);
  });

  it("首帧（seq 为 null）⇒ 不刷", () => {
    expect(shouldRefreshAnnotations({ ...base, seq: null })).toBe(false);
  });

  it("别的工具 / 别的章的落库行 ⇒ 不刷", () => {
    expect(shouldRefreshAnnotations({ ...base, tool: "submit_style_feedback" })).toBe(false);
    expect(shouldRefreshAnnotations({ ...base, signalChapterId: "ch-2" })).toBe(false);
  });

  it("帧里没有落库行（全部被跳过）⇒ 只有本页正在审才刷", () => {
    expect(
      shouldRefreshAnnotations({ ...base, signalChapterId: null, reviewing: true }),
    ).toBe(true);
    expect(
      shouldRefreshAnnotations({ ...base, signalChapterId: null, reviewing: false }),
    ).toBe(false);
  });
});

describe("annotationDetailsChapterId", () => {
  it("取第一条落库行的章 id", () => {
    expect(annotationDetailsChapterId({ created: [{ chapterId: "ch-9" }], skipped: [] })).toBe("ch-9");
  });

  it("形状不认识 / 空行 / 非对象 ⇒ null（不改判据、不抛错）", () => {
    expect(annotationDetailsChapterId(null)).toBeNull();
    expect(annotationDetailsChapterId({ created: [] })).toBeNull();
    expect(annotationDetailsChapterId({ created: [{ chapterId: 1 }] })).toBeNull();
    expect(annotationDetailsChapterId("x")).toBeNull();
  });
});

describe("annotationRows", () => {
  const item = (id: string, status: "open" | "resolved" | "dismissed" = "open") => ({
    id,
    quote: `quote-${id}`,
    body: `body-${id}`,
    status,
  });

  it("orphan 一律沉底（保持各自相对顺序）", () => {
    const rows = annotationRows([item("a"), item("b"), item("c")], ["c"]);
    expect(rows.map((row) => row.id)).toEqual(["a", "b", "c"]);
    expect(rows.map((row) => row.orphan)).toEqual([false, false, true]);
  });

  it("没有 orphan 时顺序完全按服务端（open 优先已由后端排好）", () => {
    const rows = annotationRows([item("a"), item("b", "resolved")], []);
    expect(rows.map((row) => row.id)).toEqual(["a", "b"]);
  });
});
