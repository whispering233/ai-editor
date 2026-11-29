// 可见章集合单测（文本分析的章范围；口径：docs/design/80-text-analysis.md §2）
// 覆盖：卷内章 / 根级章 / 软删章 / 软删卷连带整棵子树 / 场景不参与。

import { describe, expect, it } from "vitest";
import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { visibleChapterIds } from "./chapters.js";

const T0 = "2026-11-01T00:00:00Z";
function chapter(id: string, deleted = false) {
  const base = { id, type: "chapter" as const, title: id, updated_at: T0 };
  return deleted ? { ...base, deleted: true } : base;
}

describe("visibleChapterIds", () => {
  it("卷内章 + 根级直挂章都收；软删章与软删卷的子树不收；场景不收", () => {
    const tree: OutlineFileTree = {
      id: "root",
      type: "root",
      schema_version: 1,
      children: [
        {
          id: "vol-1",
          type: "volume",
          title: "卷一",
          updated_at: T0,
          children: [
            { ...chapter("ch-1"), children: [{ id: "sc-1", type: "scene", title: "场", updated_at: T0 }] },
            chapter("ch-2", true), // 软删章
          ],
        },
        chapter("ch-3"), // 存量根级章
        {
          id: "vol-2",
          type: "volume",
          title: "卷二（已删）",
          updated_at: T0,
          deleted: true,
          // 软删只打在被删节点上：子章自身的 deleted 可能仍是 undefined
          children: [chapter("ch-4")],
        },
      ],
    };
    expect(visibleChapterIds(tree)).toEqual(["ch-1", "ch-3"]);
  });

  it("空树 → 空数组", () => {
    expect(visibleChapterIds({ id: "root", type: "root", schema_version: 1, children: [] })).toEqual([]);
  });
});
