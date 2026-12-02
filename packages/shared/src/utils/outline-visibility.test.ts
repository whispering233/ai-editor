// 大纲可见性单测（软删节点整棵子树过滤的唯一实现）
// 覆盖：软删章 / 软删卷连带整棵子树 / 未删节点不复制 / 叶子原样 / 顺序保持 / 不改原树。
import { describe, expect, it } from "vitest";
import { filterDeletedTree, isVisibleNode, stripDeletedNodes } from "./outline-visibility.js";

const T0 = "2026-11-01T00:00:00Z";

interface Node {
  id: string;
  type: string;
  title: string;
  updated_at: string;
  deleted?: boolean;
  children?: Node[];
}

function chapter(id: string, deleted = false): Node {
  const base: Node = { id, type: "chapter", title: id, updated_at: T0 };
  return deleted ? { ...base, deleted: true } : base;
}

describe("stripDeletedNodes / filterDeletedTree", () => {
  it("软删节点整棵丢弃（子树自身的 deleted 可能仍是 undefined）；卷内章与根级直挂章都保留", () => {
    const tree: Node = {
      id: "root",
      type: "root",
      title: "root",
      updated_at: T0,
      children: [
        {
          id: "vol-1",
          type: "volume",
          title: "卷一",
          updated_at: T0,
          children: [chapter("ch-1"), chapter("ch-2", true)],
        },
        {
          id: "vol-2",
          type: "volume",
          title: "卷二（已删）",
          updated_at: T0,
          deleted: true,
          // 软删只打在被删节点上：子章自身 deleted 仍缺省
          children: [chapter("ch-3")],
        },
        chapter("ch-4"),
      ],
    };
    const filtered = filterDeletedTree(tree);
    expect(filtered.children?.map((node) => node.id)).toEqual(["vol-1", "ch-4"]);
    expect(filtered.children?.[0].children?.map((node) => node.id)).toEqual(["ch-1"]);
    // 原树不被修改（过滤是复制，不是就地删）
    expect(tree.children?.map((node) => node.id)).toEqual(["vol-1", "vol-2", "ch-4"]);
    expect(tree.children?.[1].children?.map((node) => node.id)).toEqual(["ch-3"]);
  });

  it("叶子节点原样返回（未删 + 无 children 不复制）；顺序保持", () => {
    const a = chapter("a");
    const b = chapter("b");
    const out = stripDeletedNodes([a, b]);
    expect(out.map((node) => node.id)).toEqual(["a", "b"]);
    expect(out[0]).toBe(a);
    expect(out[1]).toBe(b);
  });

  it("空数组 / 全软删 → 空数组", () => {
    expect(stripDeletedNodes([])).toEqual([]);
    expect(stripDeletedNodes([chapter("x", true)])).toEqual([]);
  });
});

describe("isVisibleNode", () => {
  it("undefined / null 不可见", () => {
    expect(isVisibleNode(undefined)).toBe(false);
    expect(isVisibleNode(null)).toBe(false);
  });

  it("deleted 缺省或 false 可见，deleted: true 不可见", () => {
    expect(isVisibleNode({ id: "ch-1" })).toBe(true);
    expect(isVisibleNode({ id: "ch-1", deleted: false })).toBe(true);
    expect(isVisibleNode({ id: "ch-1", deleted: true })).toBe(false);
  });

  it("不校验 type（类型判定留给调用点的判别联合收窄）", () => {
    expect(isVisibleNode({ id: "vol-1", type: "volume", deleted: false })).toBe(true);
  });
});
