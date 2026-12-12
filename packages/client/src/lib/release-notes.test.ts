import { describe, expect, it } from "vitest";
import { initiallyExpandedVersion } from "./release-notes";

const NOTES = [
  { version: "0.0.74", date: "2026-11-28", highlights: ["甲"] },
  { version: "0.0.73", date: "2026-11-26", highlights: [] },
  { version: "0.0.72", date: "2026-11-26", highlights: ["乙"] },
];

describe("initiallyExpandedVersion", () => {
  it("命中所装版本就展开它（不是恒展开第一条）", () => {
    expect(initiallyExpandedVersion(NOTES, "0.0.73")).toBe("0.0.73");
  });

  it("版本两侧写法不同也能命中（v 前缀归一）", () => {
    expect(initiallyExpandedVersion(NOTES, "v0.0.72")).toBe("0.0.72");
  });

  it("版本比 CHANGELOG 新（匹配不到）→ 展开第一条，而不是全折叠", () => {
    expect(initiallyExpandedVersion(NOTES, "0.0.99")).toBe("0.0.74");
  });

  it("拿不到 appVersion（非桌面形态 / 读失败）→ 展开第一条", () => {
    expect(initiallyExpandedVersion(NOTES, null)).toBe("0.0.74");
  });

  it("没有任何版本段 → null（界面显示占位，不炸）", () => {
    expect(initiallyExpandedVersion([], "0.0.74")).toBeNull();
  });
});