// 检索编排的纯函数单测：实体分档 / 合并排序 / 截断 / 常量关系。
// 端点级用例在 `routes/search.test.ts`。
import { describe, expect, it } from "vitest";
import { MAX_MANUSCRIPT_SEARCH_HITS } from "@whispering233/ai-editor-tools";
import { SEARCH_LIMIT_MAX, type EntitySummary } from "@whispering233/ai-editor-shared";
import { entityMatchRank, mergeEntityHits } from "./search.js";

function entity(name: string, updatedAt = "2026-01-01T00:00:00Z"): EntitySummary {
  return {
    id: `char-${name}`,
    type: "character",
    name,
    summary: {},
    createdAt: updatedAt,
    updatedAt,
  };
}

describe("entityMatchRank：名称分档（两侧 lowercase，与 SQLite LIKE 的 ASCII 口径一致）", () => {
  it("全等 / 前缀 / 包含", () => {
    expect(entityMatchRank("林轩", "林轩")).toBe(0);
    expect(entityMatchRank("林轩子", "林轩")).toBe(1);
    expect(entityMatchRank("慕林轩", "林轩")).toBe(2);
  });

  it("大小写不敏感：`ALICE` 对 `alice` 仍是全等档", () => {
    expect(entityMatchRank("ALICE", "alice")).toBe(0);
    expect(entityMatchRank("ALICE2", "alice")).toBe(1);
    expect(entityMatchRank("xALICE", "alice")).toBe(2);
  });
});

describe("mergeEntityHits：精确 > 前缀 > 包含 → updatedAt 降序 → 名称码元", () => {
  it("分档优先于更新时间（旧的全等仍排在新的包含之前）", () => {
    const merged = mergeEntityHits(
      [
        entity("慕林轩", "2026-03-01T00:00:00Z"),
        entity("林轩子", "2026-02-01T00:00:00Z"),
        entity("林轩", "2026-01-01T00:00:00Z"),
      ],
      "林轩",
      10,
    );
    expect(merged.map((item) => item.name)).toEqual(["林轩", "林轩子", "慕林轩"]);
  });

  it("同档按 updatedAt 降序；同档同时刻按名称码元（平台无关，不用 localeCompare）", () => {
    const merged = mergeEntityHits(
      [
        entity("林轩b", "2026-01-01T00:00:00Z"),
        entity("林轩a", "2026-01-01T00:00:00Z"),
        entity("林轩c", "2026-02-01T00:00:00Z"),
      ],
      "林轩",
      10,
    );
    expect(merged.map((item) => item.name)).toEqual(["林轩c", "林轩a", "林轩b"]);
  });

  it("截前 limit 条；不修改入参数组", () => {
    const hits = [entity("林轩a"), entity("林轩b"), entity("林轩c")];
    const snapshot = [...hits];
    const merged = mergeEntityHits(hits, "林轩", 2);
    expect(merged).toHaveLength(2);
    expect(hits).toEqual(snapshot);
  });

  it("空命中 → 空数组", () => {
    expect(mergeEntityHits([], "林轩", 8)).toEqual([]);
  });
});

// 数值关系：API 的每组上限不能超过正文工具的单页上限，否则「请求 30 条只回 20 条」
describe("常量关系", () => {
  it("SEARCH_LIMIT_MAX <= MAX_MANUSCRIPT_SEARCH_HITS", () => {
    expect(SEARCH_LIMIT_MAX).toBeLessThanOrEqual(MAX_MANUSCRIPT_SEARCH_HITS);
  });
});
