// 大纲树搜索的纯函数契约：匹配面（标题 / 摘要）、大小写、软删、类型收窄、路径与阅读序。
import { describe, expect, it } from "vitest";
import type { OutlineChapter, OutlineScene, OutlineVolume } from "@whispering233/ai-editor-shared";
import { matchOutlineNodes, OUTLINE_SEARCH_LIMIT } from "./outline-search";

const UPDATED = "2026-01-01T00:00:00.000Z";

function scene(id: string, title: string, extra: Partial<OutlineScene> = {}): OutlineScene {
  return { id, type: "scene", title, updatedAt: UPDATED, ...extra };
}
function chapter(
  id: string,
  title: string,
  children: OutlineScene[] = [],
  extra: Partial<OutlineChapter> = {},
): OutlineChapter {
  return { id, type: "chapter", title, updatedAt: UPDATED, children, ...extra };
}
function volume(
  id: string,
  title: string,
  children: OutlineChapter[] = [],
  extra: Partial<OutlineVolume> = {},
): OutlineVolume {
  return { id, type: "volume", title, updatedAt: UPDATED, children, ...extra };
}

const tree = [
  volume("vol-1", "第一卷 风起", [
    chapter("ch-1", "雨夜相遇", [scene("sc-1", "城门下的对峙")]),
    chapter("ch-2", "旧信", [], { summary: "主角读到父亲留下的信" }),
  ]),
  volume("vol-2", "第二卷 云涌", [chapter("ch-3", "Chapter One", [])]),
];

describe("matchOutlineNodes", () => {
  it("按标题命中卷 / 章 / 场，结果按阅读序（树序）", () => {
    expect(matchOutlineNodes(tree, "风起").map((h) => h.id)).toEqual(["vol-1"]);
    expect(matchOutlineNodes(tree, "雨夜").map((h) => [h.id, h.type])).toEqual([
      ["ch-1", "chapter"],
    ]);
    expect(matchOutlineNodes(tree, "对峙").map((h) => [h.id, h.type])).toEqual([
      ["sc-1", "scene"],
    ]);
    expect(matchOutlineNodes(tree, "第").map((h) => h.id)).toEqual(["vol-1", "vol-2"]);
  });

  it("按摘要命中，field 标记为 summary（标题命中的节点不重复出现）", () => {
    expect(matchOutlineNodes(tree, "父亲")).toEqual([
      {
        id: "ch-2",
        type: "chapter",
        title: "旧信",
        field: "summary",
        path: ["vol-1", "ch-2"],
      },
    ]);
  });

  it("大小写不敏感", () => {
    expect(matchOutlineNodes(tree, "chapter one").map((h) => h.id)).toEqual(["ch-3"]);
    expect(matchOutlineNodes(tree, "CHAPTER ONE").map((h) => h.id)).toEqual(["ch-3"]);
  });

  it("空查询 / 纯空白 → 空数组（不显示命中列表）", () => {
    expect(matchOutlineNodes(tree, "")).toEqual([]);
    expect(matchOutlineNodes(tree, "   ")).toEqual([]);
  });

  it("跳过软删节点及其子树", () => {
    const withDeleted = [
      volume("vol-1", "第一卷", [
        chapter("ch-1", "雨夜", [], { deleted: true }),
        chapter("ch-2", "晴日"),
      ]),
      volume("vol-2", "第二卷", [], { deleted: true }),
    ];
    expect(matchOutlineNodes(withDeleted, "第").map((h) => h.id)).toEqual(["vol-1"]);
    expect(matchOutlineNodes(withDeleted, "雨夜")).toEqual([]);
    expect(matchOutlineNodes(withDeleted, "晴日").map((h) => h.id)).toEqual(["ch-2"]);
  });

  it("types 收窄：写作 rail 只要卷 / 章，画布只要章", () => {
    expect(matchOutlineNodes(tree, "对峙", { types: ["volume", "chapter"] })).toEqual([]);
    expect(matchOutlineNodes(tree, "对峙", { types: ["chapter", "scene"] }).map((h) => h.id)).toEqual([
      "sc-1",
    ]);
    expect(matchOutlineNodes(tree, "雨夜", { types: ["chapter"] }).map((h) => h.id)).toEqual(["ch-1"]);
  });

  it("path 含祖先链与自身（跳转时据此展开折叠祖先）", () => {
    const hit = matchOutlineNodes(tree, "对峙")[0]!;
    expect(hit.path).toEqual(["vol-1", "ch-1", "sc-1"]);
  });

  it("命中上限常量是 UI 约定（纯函数返回全部命中）", () => {
    expect(OUTLINE_SEARCH_LIMIT).toBe(8);
    expect(matchOutlineNodes(tree, "第").length).toBeLessThan(OUTLINE_SEARCH_LIMIT);
  });
});
