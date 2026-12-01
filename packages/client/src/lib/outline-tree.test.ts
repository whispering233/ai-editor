// outline-tree 纯函数测试（S2.3 + 就地编辑 S2.4）：父节点过滤、子节点查找、
// 拖拽移动合法性（canMoveTo/isDescendant）、行内编辑提交判定
import { describe, expect, it } from "vitest";
import type { OutlineNode, OutlineTree } from "@whispering233/ai-editor-shared";
import {
  canMoveTo,
  chapterNodeExists,
  chapterNodeOptions,
  dropInsertOrder,
  editFailureRecovery,
  EMPTY_OUTLINE_FILTER,
  filterOutlineNodes,
  findNode,
  findNodeChildren,
  findNodePath,
  findNodePosition,
  findParentIdOf,
  flattenTree,
  initialCollapsedNodes,
  isDescendant,
  isNoopDrop,
  isOutlineFilterActive,
  numberOutline,
  OUTLINE_AUTO_COLLAPSE_NODE_LIMIT,
  parentOptionsForType,
  resolveDropPlan,
  ROOT_NODE_ID,
  ROOT_PARENT_OPTION,
  sameDragTarget,
  shouldCommitSummary,
  shouldCommitTitle,
  toggleFilterValue,
  visibleVolumeOptions,
  volumeChapterOptions,
  type DropInsert,
} from "./outline-tree";

/** 造树：卷1（章1（场1/场2）、章2）、卷2（章3） */
const tree: OutlineNode[] = [
  {
    id: "vol-1",
    type: "volume",
    title: "第一卷",
    updatedAt: "t0",
    children: [
      {
        id: "ch-1",
        type: "chapter",
        title: "第一章",
        updatedAt: "t0",
        children: [
          { id: "sc-1", type: "scene", title: "场景一", updatedAt: "t0" },
          { id: "sc-2", type: "scene", title: "场景二", updatedAt: "t0" },
        ],
      },
      { id: "ch-2", type: "chapter", title: "第二章", updatedAt: "t0" },
    ],
  },
  {
    id: "vol-2",
    type: "volume",
    title: "第二卷",
    updatedAt: "t0",
    children: [{ id: "ch-3", type: "chapter", title: "第三章", updatedAt: "t0" }],
  },
];

describe("parentOptionsForType（父节点按类型过滤）", () => {
  it("volume → 仅 root（严格三层：卷只能挂根）", () => {
    expect(parentOptionsForType(tree, "volume")).toEqual([ROOT_PARENT_OPTION]);
  });

  it("chapter → 全部 volume（不收集 root/chapter/scene；2026-09：章只挂卷）", () => {
    const options = parentOptionsForType(tree, "chapter");
    expect(options).toEqual([
      { id: "vol-1", label: "第一卷", depth: 1 },
      { id: "vol-2", label: "第二卷", depth: 1 },
    ]);
  });

  it("scene → 仅 chapter（不含 root、不含 volume）", () => {
    const options = parentOptionsForType(tree, "scene");
    expect(options).toEqual([
      { id: "ch-1", label: "第一章", depth: 2 },
      { id: "ch-2", label: "第二章", depth: 2 },
      { id: "ch-3", label: "第三章", depth: 2 },
    ]);
  });

  it("空树：chapter 空（无合法父）、scene 空、volume 仅 root", () => {
    expect(parentOptionsForType([], "chapter")).toEqual([]);
    expect(parentOptionsForType([], "scene")).toEqual([]);
    expect(parentOptionsForType([], "volume")).toEqual([ROOT_PARENT_OPTION]);
  });

  it("存量根级章仍可作场景父（读容忍：层级校验只看父自身 type）", () => {
    const flat: OutlineNode[] = [
      { id: "ch-9", type: "chapter", title: "根下章", updatedAt: "t0" },
      ...tree,
    ];
    const options = parentOptionsForType(flat, "scene");
    expect(options.map((o) => o.id)).toEqual(["ch-9", "ch-1", "ch-2", "ch-3"]);
  });
});

describe("findNodeChildren（move order 计算）", () => {
  it("root → 顶层 children", () => {
    expect(findNodeChildren(tree, ROOT_NODE_ID)?.map((n) => n.id)).toEqual(["vol-1", "vol-2"]);
  });

  it("卷 → 其章列表；未找到 → null", () => {
    expect(findNodeChildren(tree, "vol-1")?.map((n) => n.id)).toEqual(["ch-1", "ch-2"]);
    expect(findNodeChildren(tree, "vol-2")?.map((n) => n.id)).toEqual(["ch-3"]);
    expect(findNodeChildren(tree, "vol-999")).toBeNull();
  });

  it("scene（无 children）→ 空数组", () => {
    expect(findNodeChildren(tree, "sc-1")).toEqual([]);
  });
});

describe("findNode / isDescendant（拖拽「不能挂自己/后代」判定）", () => {
  it("findNode：按 id 查节点（含深层）；未找到 → null", () => {
    expect(findNode(tree, "vol-2")?.title).toBe("第二卷");
    expect(findNode(tree, "sc-1")?.title).toBe("场景一");
    expect(findNode(tree, "vol-999")).toBeNull();
  });

  it("isDescendant：target 在 node 子树中（含自身）→ true；无关/祖先 → false", () => {
    expect(isDescendant(tree, "vol-1", "ch-1")).toBe(true);
    expect(isDescendant(tree, "vol-1", "sc-2")).toBe(true);
    expect(isDescendant(tree, "vol-1", "vol-1")).toBe(true); // 含自身
    expect(isDescendant(tree, "ch-1", "vol-1")).toBe(false); // 祖先不是后代
    expect(isDescendant(tree, "vol-1", "vol-2")).toBe(false); // 无关节点
    expect(isDescendant(tree, "vol-999", "ch-1")).toBe(false); // node 不存在
  });
});

describe("findNodePath（根到节点祖先链，U4 跨页定位）", () => {
  it("深层节点 → [卷, 章, 场] 全链（含自身，不含 root）", () => {
    expect(findNodePath(tree, "sc-2")).toEqual(["vol-1", "ch-1", "sc-2"]);
    expect(findNodePath(tree, "ch-3")).toEqual(["vol-2", "ch-3"]);
  });

  it("顶层节点 → 仅自身", () => {
    expect(findNodePath(tree, "vol-1")).toEqual(["vol-1"]);
  });

  it("未找到 → null；空树 → null", () => {
    expect(findNodePath(tree, "sc-99")).toBeNull();
    expect(findNodePath([], "vol-1")).toBeNull();
  });
});

describe("canMoveTo（拖拽目标合法性，S2.4）", () => {
  const vol1 = findNode(tree, "vol-1")!;
  const vol2 = findNode(tree, "vol-2")!;
  const ch1 = findNode(tree, "ch-1")!;
  const sc1 = findNode(tree, "sc-1")!;

  it("scene → 仅 chapter 可接收（root/volume 拒绝）", () => {
    expect(canMoveTo(sc1, "ch-1", tree)).toBe(true);
    expect(canMoveTo(sc1, "ch-3", tree)).toBe(true);
    expect(canMoveTo(sc1, ROOT_NODE_ID, tree)).toBe(false);
    expect(canMoveTo(sc1, "vol-1", tree)).toBe(false);
  });

  it("chapter → 只能卷接收（root/scene 拒绝；2026-09 章只挂卷）", () => {
    expect(canMoveTo(ch1, ROOT_NODE_ID, tree)).toBe(false);
    expect(canMoveTo(ch1, "vol-2", tree)).toBe(true);
    expect(canMoveTo(ch1, "ch-3", tree)).toBe(false);
  });

  it("volume → 仅 root 可接收", () => {
    expect(canMoveTo(vol1, ROOT_NODE_ID, tree)).toBe(true);
    expect(canMoveTo(vol1, "vol-2", tree)).toBe(false);
  });

  it("不能挂到自己（拖动无意义）", () => {
    expect(canMoveTo(vol1, "vol-1", tree)).toBe(false);
    expect(canMoveTo(ch1, "ch-1", tree)).toBe(false);
  });

  it("不能挂到自己的后代（子树循环）", () => {
    expect(canMoveTo(vol1, "ch-1", tree)).toBe(false);
    expect(canMoveTo(vol1, "sc-1", tree)).toBe(false);
    expect(canMoveTo(ch1, "sc-1", tree)).toBe(false);
  });

  it("root 是 volume 的合法目标（顶层拖放区；章不再是）", () => {
    expect(canMoveTo(vol2, ROOT_NODE_ID, tree)).toBe(true);
    expect(canMoveTo(ch1, ROOT_NODE_ID, tree)).toBe(false);
    expect(canMoveTo(sc1, ROOT_NODE_ID, tree)).toBe(false);
  });
});

describe("shouldCommitTitle / shouldCommitSummary（行内编辑提交判定，S2.4）", () => {
  it("标题：非空且有变化才提交；空值/无变化不提交", () => {
    expect(shouldCommitTitle("第一章", "第一章改")).toBe(true);
    expect(shouldCommitTitle("第一章", " 第一章改 ")).toBe(true); // 首尾空白裁剪后比较
    expect(shouldCommitTitle("第一章", "第一章")).toBe(false); // 无变化
    expect(shouldCommitTitle("第一章", "   ")).toBe(false); // 空值
    expect(shouldCommitTitle("第一章", "")).toBe(false);
  });

  it("摘要：有变化才提交；允许清空（清除摘要）", () => {
    expect(shouldCommitSummary("旧摘要", "新摘要")).toBe(true);
    expect(shouldCommitSummary("旧摘要", "")).toBe(true); // 清空
    expect(shouldCommitSummary("旧摘要", "旧摘要")).toBe(false);
    expect(shouldCommitSummary(undefined, "")).toBe(false); // 本来就无摘要
    expect(shouldCommitSummary(undefined, "新增")).toBe(true);
  });
});

describe("editFailureRecovery（行内编辑失败恢复决策，S2.4 oracle 补丁）", () => {
  it("OUTLINE_NODE_NOT_FOUND → abandon（节点已不存在，放弃编辑并重拉树）", () => {
    expect(editFailureRecovery("OUTLINE_NODE_NOT_FOUND")).toBe("abandon");
  });

  it("其余错误（VALIDATION_ERROR/网络/未知）→ restore（恢复编辑态保留输入）", () => {
    expect(editFailureRecovery("VALIDATION_ERROR")).toBe("restore");
    expect(editFailureRecovery("CLIENT_NETWORK_ERROR")).toBe("restore");
    expect(editFailureRecovery("SOME_UNKNOWN")).toBe("restore");
    expect(editFailureRecovery(null)).toBe("restore");
  });
});

describe("flattenTree（大纲节点选择器选项，S3.6）", () => {
  it("树序遍历展开（卷→章→场），带深度（root=0、卷=1、章=2）", () => {
    const flat = flattenTree(tree);
    expect(flat.map((o) => o.id)).toEqual([
      "vol-1",
      "ch-1",
      "sc-1",
      "sc-2",
      "ch-2",
      "vol-2",
      "ch-3",
    ]);
    expect(flat[0]).toEqual({ id: "vol-1", label: "第一卷", depth: 0 });
    expect(flat[1].depth).toBe(1);
    expect(flat[2].depth).toBe(2);
  });

  it("空树 → 空数组", () => {
    expect(flattenTree([])).toEqual([]);
  });
});

describe("dropInsertOrder（拖拽插入位置 → order，S13.1）", () => {
 /** tree[0] = 卷1（children: [ch-1, ch-2]）——索引访问不做判别收窄，显式断言 */
  const children = ((tree[0] as { children?: OutlineNode[] }).children ?? []) as OutlineNode[];

  it("before = 目标 index；after = index + 1；end = children.length", () => {
    expect(dropInsertOrder(children, { kind: "before", nodeId: "ch-1" })).toBe(0);
    expect(dropInsertOrder(children, { kind: "after", nodeId: "ch-1" })).toBe(1);
    expect(dropInsertOrder(children, { kind: "before", nodeId: "ch-2" })).toBe(1);
    expect(dropInsertOrder(children, { kind: "after", nodeId: "ch-2" })).toBe(2);
    expect(dropInsertOrder(children, { kind: "end" })).toBe(2);
  });

  it("目标不在 children（异常/已移动）→ 回退末尾（服务端 clamp 兜底）", () => {
    expect(dropInsertOrder(children, { kind: "before", nodeId: "ghost" })).toBe(2);
    expect(dropInsertOrder(children, { kind: "after", nodeId: "ghost" })).toBe(2);
  });

  it("excludeId：剔除拖拽节点后计算（oracle M1 方案 B——同父重排不错位）", () => {
 // [ch-1, ch-2] 剔除 ch-2 后 = [ch-1]：after ch-1 → 1（= ch-2 当前 index → 原地）
    expect(dropInsertOrder(children, { kind: "after", nodeId: "ch-1" }, "ch-2")).toBe(1);
 // 剔除 ch-2 后 = [ch-1]：before ch-1 → 0（= 移到最前）
    expect(dropInsertOrder(children, { kind: "before", nodeId: "ch-1" }, "ch-2")).toBe(0);
 // 剔除 ch-1 后 = [ch-2]：after ch-2 → 1（末尾）
    expect(dropInsertOrder(children, { kind: "after", nodeId: "ch-2" }, "ch-1")).toBe(1);
 // 交叉父/锚点不在 children：剔除无效果（行为与不传一致）
    expect(dropInsertOrder(children, { kind: "before", nodeId: "ch-2" }, "ghost")).toBe(1);
    expect(dropInsertOrder(children, { kind: "end" }, "ch-1")).toBe(1);
  });
});

describe("sameDragTarget（dragover 高频去重，S13.1）", () => {
  it("同位置等价（含 null），不同位置不等价", () => {
    expect(sameDragTarget(null, null)).toBe(true);
    expect(
      sameDragTarget({ kind: "before", nodeId: "ch-1" }, { kind: "before", nodeId: "ch-1" }),
    ).toBe(true);
    expect(
      sameDragTarget({ kind: "after", nodeId: "ch-1" }, { kind: "after", nodeId: "ch-1" }),
    ).toBe(true);
    expect(sameDragTarget({ kind: "root-end" }, { kind: "root-end" })).toBe(true);
    expect(
      sameDragTarget({ kind: "inside", nodeId: "vol-1" }, { kind: "inside", nodeId: "vol-1" }),
    ).toBe(true);
    expect(sameDragTarget(null, { kind: "before", nodeId: "ch-1" })).toBe(false);
    expect(
      sameDragTarget({ kind: "before", nodeId: "ch-1" }, { kind: "after", nodeId: "ch-1" }),
    ).toBe(false);
    // 同一行：同级前后 ≠ 落为子级（三种落点互不等价）
    expect(
      sameDragTarget({ kind: "before", nodeId: "ch-1" }, { kind: "inside", nodeId: "ch-1" }),
    ).toBe(false);
    expect(
      sameDragTarget({ kind: "before", nodeId: "ch-1" }, { kind: "before", nodeId: "ch-2" }),
    ).toBe(false);
    expect(sameDragTarget({ kind: "root-end" }, { kind: "before", nodeId: "ch-1" })).toBe(false);
  });
});

describe("findParentIdOf / findNodePosition（拖拽目标父与原地判定，S13.1）", () => {
  it("findParentIdOf：深层/root 顶层/找不到", () => {
    expect(findParentIdOf(tree, "sc-1")).toBe("ch-1");
    expect(findParentIdOf(tree, "ch-1")).toBe("vol-1");
    expect(findParentIdOf(tree, "ch-3")).toBe("vol-2");
    expect(findParentIdOf(tree, "vol-1")).toBe(ROOT_NODE_ID);
    expect(findParentIdOf(tree, "ghost")).toBe(null);
  });

  it("findParentIdOf：root 直挂章（存量数据读容忍）", () => {
    const rootChapter: OutlineNode = {
      id: "ch-9",
      type: "chapter",
      title: "直挂章",
      updatedAt: "t0",
    };
    expect(findParentIdOf([rootChapter], "ch-9")).toBe(ROOT_NODE_ID);
    expect(findParentIdOf([rootChapter], "ghost")).toBe(null);
  });

  it("findNodePosition：父 + 兄弟序号", () => {
    expect(findNodePosition(tree, "ch-1")).toEqual({ parentId: "vol-1", index: 0 });
    expect(findNodePosition(tree, "ch-2")).toEqual({ parentId: "vol-1", index: 1 });
    expect(findNodePosition(tree, "ch-3")).toEqual({ parentId: "vol-2", index: 0 });
    expect(findNodePosition(tree, "vol-2")).toEqual({ parentId: ROOT_NODE_ID, index: 1 });
    expect(findNodePosition(tree, "sc-2")).toEqual({ parentId: "ch-1", index: 1 });
    expect(findNodePosition(tree, "ghost")).toBe(null);
  });
});

describe("isNoopDrop（原地放置判定，S13.1 oracle M1 方案 B 修订）", () => {
 // children [ch-1, ch-2] 在 vol-1 下；ch-1 index 0、ch-2 index 1；
 // order 语义 = 剔除拖拽节点后的插入位置（dropInsertOrder 第三参）——order === 当前 index 即原地
  it("同父且 order === 当前 index → 原地", () => {
    expect(isNoopDrop(tree, "ch-1", "vol-1", 0)).toBe(true);
    expect(isNoopDrop(tree, "ch-2", "vol-1", 1)).toBe(true);
  });

  it("同父但 order ≠ index → 移动；跨父 → 必然移动", () => {
    expect(isNoopDrop(tree, "ch-2", "vol-1", 0)).toBe(false); // 移到最前
    expect(isNoopDrop(tree, "ch-2", "vol-1", 2)).toBe(false);
    expect(isNoopDrop(tree, "ch-1", "vol-1", 1)).toBe(false);
    expect(isNoopDrop(tree, "ch-1", "vol-2", 0)).toBe(false); // 跨父
    expect(isNoopDrop(tree, "ch-2", ROOT_NODE_ID, 2)).toBe(false); // 跨父到 root
  });

  it("节点不存在 → false（无当前位置可判定）", () => {
    expect(isNoopDrop(tree, "ghost", "vol-1", 0)).toBe(false);
  });
});

/** 造树（拖拽落点）：卷1（章1（场1）、空章）、空卷、卷3（章3） */
const dropTree: OutlineNode[] = [
  {
    id: "vol-1",
    type: "volume",
    title: "第一卷",
    updatedAt: "t0",
    children: [
      {
        id: "ch-1",
        type: "chapter",
        title: "第一章",
        updatedAt: "t0",
        children: [{ id: "sc-1", type: "scene", title: "场景一", updatedAt: "t0" }],
      },
      { id: "ch-empty", type: "chapter", title: "空章", updatedAt: "t0" },
    ],
  },
  { id: "vol-empty", type: "volume", title: "空卷", updatedAt: "t0" },
  {
    id: "vol-3",
    type: "volume",
    title: "第三卷",
    updatedAt: "t0",
    children: [{ id: "ch-3", type: "chapter", title: "第三章", updatedAt: "t0" }],
  },
];

describe("resolveDropPlan（拖拽落点：父不合法 → 落为目标行子级末尾，2026-11）", () => {
  it("章 → 空卷：整行 = 追加为该卷子级末尾（上下半同判、行体不分区）", () => {
    const plan = {
      parentId: "vol-empty",
      insert: { kind: "end" },
      target: { kind: "inside", nodeId: "vol-empty" },
    };
    expect(resolveDropPlan(dropTree, "ch-1", "vol-empty", "before")).toEqual(plan);
    expect(resolveDropPlan(dropTree, "ch-1", "vol-empty", "after")).toEqual(plan);
  });

  it("章 → 折叠卷 / 非空卷：父（root）不合法 → 同样落为子级末尾（折叠只是 UI 态，父 id 能承载即可）", () => {
    expect(resolveDropPlan(dropTree, "ch-1", "vol-3", "before")).toEqual({
      parentId: "vol-3",
      insert: { kind: "end" },
      target: { kind: "inside", nodeId: "vol-3" },
    });
  });

  it("场 → 空章：落为章的子级末尾", () => {
    expect(resolveDropPlan(dropTree, "sc-1", "ch-empty", "after")).toEqual({
      parentId: "ch-empty",
      insert: { kind: "end" },
      target: { kind: "inside", nodeId: "ch-empty" },
    });
  });

  it("章 → 章行（跨卷）：走目标卷的同级前后（非 inside 后备）", () => {
    expect(resolveDropPlan(dropTree, "ch-1", "ch-3", "before")).toEqual({
      parentId: "vol-3",
      insert: { kind: "before", nodeId: "ch-3" },
      target: { kind: "before", nodeId: "ch-3" },
    });
  });

  it("卷 → 卷仍是同级前后（父 root 合法，不走 inside 后备）", () => {
    expect(resolveDropPlan(dropTree, "vol-3", "vol-1", "after")).toEqual({
      parentId: ROOT_NODE_ID,
      insert: { kind: "after", nodeId: "vol-1" },
      target: { kind: "after", nodeId: "vol-1" },
    });
  });

  it("非法落点 → null（场不能进卷、卷不能进章、目标 / 拖拽节点不在树、拖进自己子树）", () => {
    expect(resolveDropPlan(dropTree, "sc-1", "vol-empty", "before")).toBe(null);
    expect(resolveDropPlan(dropTree, "vol-3", "ch-1", "before")).toBe(null);
    expect(resolveDropPlan(dropTree, "ch-1", "ghost", "before")).toBe(null);
    expect(resolveDropPlan(dropTree, "ghost", "vol-empty", "before")).toBe(null);
    expect(resolveDropPlan(dropTree, "vol-1", "ch-1", "before")).toBe(null);
  });
});

describe("同父重排端到端模拟（oracle S1：dropInsertOrder → isNoopDrop → 服务端 remove-then-insert）", () => {
 /** 四兄弟 [a,b,c,d] 挂卷 vol-x 下（≥3 兄弟才能暴露 pre-removal 数组 off-by-one，oracle M1） */
  const four: OutlineNode[] = [
    { id: "a", type: "chapter", title: "A", updatedAt: "t0" },
    { id: "b", type: "chapter", title: "B", updatedAt: "t0" },
    { id: "c", type: "chapter", title: "C", updatedAt: "t0" },
    { id: "d", type: "chapter", title: "D", updatedAt: "t0" },
  ];
  const tree4 = [
    { id: "vol-x", type: "volume", title: "卷", updatedAt: "t0", children: four },
  ] as OutlineNode[];

 /**
 * 模拟完整拖放链（与 Outline.tsx handleDrop 同逻辑）：
 * 1) 锚点 = 拖拽节点自身 → 原地（handleDrop 提前拦截——剔除后锚点消失会误回退末尾）
 * 2) dropInsertOrder(children, insert, dragId)（剔除拖拽节点）
 * 3) isNoopDrop 判定 → 原地则返回原序
 * 4) 服务端语义：从 children 移除 dragId 后插入 order（越界 clamp）→ 断言最终顺序
 */
  function simulateDrop(dragId: string, insert: DropInsert): string[] {
    const children = (findNodeChildren(tree4, "vol-x") ?? []) as OutlineNode[];
    if (insert.kind !== "end" && insert.nodeId === dragId) {
      return children.map((n) => n.id); // 拖自己到自己前/后 = 原地
    }
    const order = dropInsertOrder(children, insert, dragId);
    if (isNoopDrop(tree4, dragId, "vol-x", order)) {
      return children.map((n) => n.id); // 原地放置 → 不发请求
    }
    const rest = children.filter((n) => n.id !== dragId);
    const clamped = Math.min(order, rest.length);
    const dragNode = children.find((n) => n.id === dragId)!;
    rest.splice(clamped, 0, dragNode);
    return rest.map((n) => n.id);
  }

  it("拖 B 到下方锚点（oracle M1 四 case 全部修正——修复前 [A,C,D,B] 错位）", () => {
    expect(simulateDrop("b", { kind: "after", nodeId: "c" })).toEqual(["a", "c", "b", "d"]);
    expect(simulateDrop("b", { kind: "before", nodeId: "d" })).toEqual(["a", "c", "b", "d"]);
    expect(simulateDrop("b", { kind: "before", nodeId: "c" })).toEqual(["a", "b", "c", "d"]); // 相邻 → noop
    expect(simulateDrop("b", { kind: "after", nodeId: "d" })).toEqual(["a", "c", "d", "b"]); // 末尾
  });

  it("拖 B 到上方锚点 / 顶端 / 空白末尾", () => {
    expect(simulateDrop("b", { kind: "before", nodeId: "a" })).toEqual(["b", "a", "c", "d"]);
    expect(simulateDrop("b", { kind: "after", nodeId: "a" })).toEqual(["a", "b", "c", "d"]); // 相邻 → noop
    expect(simulateDrop("b", { kind: "end" })).toEqual(["a", "c", "d", "b"]);
  });

  it("拖到自身前/后 → 原地；两端节点同样", () => {
    expect(simulateDrop("b", { kind: "before", nodeId: "b" })).toEqual(["a", "b", "c", "d"]);
    expect(simulateDrop("b", { kind: "after", nodeId: "b" })).toEqual(["a", "b", "c", "d"]);
    expect(simulateDrop("a", { kind: "after", nodeId: "a" })).toEqual(["a", "b", "c", "d"]);
    expect(simulateDrop("d", { kind: "before", nodeId: "d" })).toEqual(["a", "b", "c", "d"]);
  });
});

// ============ 章节点选项（锚点仅章：所有"选章"下拉共用） ============

/** 造树：卷1（章1（场1、软删场）、章2）、卷2（软删章3）、游离场（root 直挂） */
const chapterTree = (): OutlineTree => ({
  id: "root",
  type: "root",
  schemaVersion: 1,
  children: [
    {
      id: "vol-1",
      type: "volume",
      title: "第一卷",
      updatedAt: "t",
      children: [
        {
          id: "ch-1",
          type: "chapter",
          title: "第一章",
          updatedAt: "t",
          children: [
            { id: "sc-1", type: "scene", title: "场景一", updatedAt: "t" },
            { id: "sc-2", type: "scene", title: "软删场", updatedAt: "t", deleted: true },
          ],
        },
        { id: "ch-2", type: "chapter", title: "第二章", updatedAt: "t" },
      ],
    },
    {
      id: "vol-2",
      type: "volume",
      title: "第二卷",
      updatedAt: "t",
      children: [{ id: "ch-3", type: "chapter", title: "第三章", updatedAt: "t", deleted: true }],
    },
    { id: "sc-9", type: "scene", title: "游离场景", updatedAt: "t" },
  ],
});

describe("chapterNodeOptions / chapterNodeExists（卷/场景不承载锚点）", () => {
  it("只列章（卷/场景一律不入选项），depth 保留层级缩进", () => {
    expect(chapterNodeOptions(chapterTree())).toEqual([
      { id: "ch-1", label: "第一章", depth: 1 },
      { id: "ch-2", label: "第二章", depth: 1 },
    ]);
  });

  it("软删章跳过；空树 / 未加载 → 空数组", () => {
    expect(chapterNodeOptions(null)).toEqual([]);
    expect(
      chapterNodeOptions({ id: "root", type: "root", schemaVersion: 1, children: [] }),
    ).toEqual([]);
  });

  it("chapterNodeExists：章 → true；场景 / 卷 / 软删章 / 未知 id / 未加载 → false", () => {
    expect(chapterNodeExists(chapterTree(), "ch-1")).toBe(true);
    expect(chapterNodeExists(chapterTree(), "sc-1")).toBe(false);
    expect(chapterNodeExists(chapterTree(), "sc-9")).toBe(false);
    expect(chapterNodeExists(chapterTree(), "vol-1")).toBe(false);
    expect(chapterNodeExists(chapterTree(), "ch-3")).toBe(false);
    expect(chapterNodeExists(chapterTree(), "root")).toBe(false);
    expect(chapterNodeExists(chapterTree(), "ch-999")).toBe(false);
    expect(chapterNodeExists(null, "ch-1")).toBe(false);
  });
});

/** 造树：卷1（章1（场1）、章2）、卷2（章3）、存量根级章 ch-9（直挂 root） */
const numberTree = (): OutlineTree => ({
  id: "root",
  type: "root",
  schemaVersion: 1,
  children: [
    {
      id: "vol-1",
      type: "volume",
      title: "第一卷",
      updatedAt: "t",
      children: [
        {
          id: "ch-1",
          type: "chapter",
          title: "第一章",
          updatedAt: "t",
          children: [{ id: "sc-1", type: "scene", title: "场景一", updatedAt: "t" }],
        },
        { id: "ch-2", type: "chapter", title: "第二章", updatedAt: "t" },
      ],
    },
    {
      id: "vol-2",
      type: "volume",
      title: "第二卷",
      updatedAt: "t",
      children: [{ id: "ch-3", type: "chapter", title: "第三章", updatedAt: "t" }],
    },
    { id: "ch-9", type: "chapter", title: "旧根级章", updatedAt: "t" },
  ],
});

describe("volumeChapterOptions（新建推演的章之后分支）", () => {
  it("只列属于卷的可见章；存量直挂 root 的章不列", () => {
    expect(volumeChapterOptions(numberTree())).toEqual([
      { id: "ch-1", label: "第1章 第一章" },
      { id: "ch-2", label: "第2章 第二章" },
      { id: "ch-3", label: "第3章 第三章" },
    ]);
    expect(volumeChapterOptions(null)).toEqual([]);
  });

  it("软删卷 / 软删章不列（与 numberOutline 可见性同口径）", () => {
    const tree: OutlineTree = {
      id: "root",
      type: "root",
      schemaVersion: 1,
      children: [
        {
          id: "vol-1",
          type: "volume",
          title: "第一卷",
          updatedAt: "t",
          children: [
            { id: "ch-1", type: "chapter", title: "软删章", updatedAt: "t", deleted: true },
            { id: "ch-2", type: "chapter", title: "可见章", updatedAt: "t" },
          ],
        },
        {
          id: "vol-2",
          type: "volume",
          title: "软删卷",
          updatedAt: "t",
          deleted: true,
          children: [{ id: "ch-3", type: "chapter", title: "卷内章", updatedAt: "t" }],
        },
        { id: "ch-9", type: "chapter", title: "旧根级章", updatedAt: "t" },
      ],
    };
    expect(volumeChapterOptions(tree)).toEqual([{ id: "ch-2", label: "第1章 可见章" }]);
  });
});

describe("visibleVolumeOptions（新建推演的卷末分支）", () => {
  it("只列顶层可见卷；带可见章数；根级直挂章不产生卷", () => {
    expect(visibleVolumeOptions(numberTree())).toEqual([
      { id: "vol-1", label: "第1卷", title: "第一卷", chapterCount: 2 },
      { id: "vol-2", label: "第2卷", title: "第二卷", chapterCount: 1 },
    ]);
    expect(visibleVolumeOptions(null)).toEqual([]);
  });

  it("软删卷整卷跳过；软删章不计入可见章数；空卷 chapterCount = 0", () => {
    const tree: OutlineTree = {
      id: "root",
      type: "root",
      schemaVersion: 1,
      children: [
        {
          id: "vol-deleted",
          type: "volume",
          title: "软删卷",
          updatedAt: "t",
          deleted: true,
          children: [{ id: "ch-x", type: "chapter", title: "旧章", updatedAt: "t" }],
        },
        {
          id: "vol-1",
          type: "volume",
          title: "第一卷",
          updatedAt: "t",
          children: [{ id: "ch-1", type: "chapter", title: "软删章", updatedAt: "t", deleted: true }],
        },
      ],
    };
    expect(visibleVolumeOptions(tree)).toEqual([
      { id: "vol-1", label: "第1卷", title: "第一卷", chapterCount: 0 },
    ]);
  });
});

describe("numberOutline（展示口径编号：卷序 + 全局章序）", () => {
  it("卷序 1-based；章序全书连续（跨卷累计，含存量根级章）；场景不编号", () => {
    const { labels } = numberOutline(numberTree());
    expect(labels.get("vol-1")).toBe("第1卷");
    expect(labels.get("vol-2")).toBe("第2卷");
    expect(labels.get("ch-1")).toBe("第1章");
    expect(labels.get("ch-2")).toBe("第2章");
    expect(labels.get("ch-3")).toBe("第3章");
    expect(labels.get("ch-9")).toBe("第4章"); // 根级章参与全局章序（在卷 2 之后 = 第4章）
    expect(labels.has("sc-1")).toBe(false); // 场景不编号
  });

  it("chapterRows = 阅读序，带所属卷的 id 与卷号；根级章 volumeLabel 为空", () => {
    const { chapterRows } = numberOutline(numberTree());
    expect(chapterRows.map((r) => [r.chapter.id, r.volumeId, r.volumeLabel, r.chapterLabel])).toEqual([
      ["ch-1", "vol-1", "第1卷", "第1章"],
      ["ch-2", "vol-1", "第1卷", "第2章"],
      ["ch-3", "vol-2", "第2卷", "第3章"],
      ["ch-9", ROOT_NODE_ID, "", "第4章"],
    ]);
  });

  it("只计可见节点：软删卷整卷跳过、软删章不占号（删后重排）", () => {
    const softDeleted: OutlineTree = {
      id: "root",
      type: "root",
      schemaVersion: 1,
      children: [
        {
          id: "vol-1",
          type: "volume",
          title: "第一卷",
          updatedAt: "t",
          children: [
            { id: "ch-1", type: "chapter", title: "软删章", updatedAt: "t", deleted: true },
            { id: "ch-2", type: "chapter", title: "第二章", updatedAt: "t" },
          ],
        },
        {
          id: "vol-2",
          type: "volume",
          title: "软删卷",
          updatedAt: "t",
          deleted: true,
          children: [{ id: "ch-3", type: "chapter", title: "第三章", updatedAt: "t" }],
        },
        { id: "ch-9", type: "chapter", title: "旧根级章", updatedAt: "t" },
      ],
    };
    const { labels, chapterRows } = numberOutline(softDeleted);
    expect(labels.get("vol-1")).toBe("第1卷");
    expect(labels.has("ch-1")).toBe(false); // 软删章不占号
    expect(labels.get("ch-2")).toBe("第1章"); // 删后重排
    expect(labels.has("vol-2")).toBe(false); // 软删卷整卷跳过
    expect(labels.has("ch-3")).toBe(false);
    expect(labels.get("ch-9")).toBe("第2章");
    expect(chapterRows.map((r) => r.chapter.id)).toEqual(["ch-2", "ch-9"]);
  });

  it("软删卷在前不影响后续卷号重排（oracle P2-3）", () => {
    const tree: OutlineTree = {
      id: "root",
      type: "root",
      schemaVersion: 1,
      children: [
        {
          id: "vol-deleted",
          type: "volume",
          title: "软删卷",
          updatedAt: "t",
          deleted: true,
          children: [{ id: "ch-x", type: "chapter", title: "第九章", updatedAt: "t" }],
        },
        {
          id: "vol-1",
          type: "volume",
          title: "第一卷",
          updatedAt: "t",
          children: [{ id: "ch-1", type: "chapter", title: "第一章", updatedAt: "t" }],
        },
        {
          id: "vol-2",
          type: "volume",
          title: "第二卷",
          updatedAt: "t",
          children: [{ id: "ch-2", type: "chapter", title: "第二章", updatedAt: "t" }],
        },
      ],
    };
    const { labels } = numberOutline(tree);
    expect(labels.has("vol-deleted")).toBe(false);
    expect(labels.get("vol-1")).toBe("第1卷"); // 软删卷不占卷号
    expect(labels.get("vol-2")).toBe("第2卷");
    expect(labels.get("ch-1")).toBe("第1章");
    expect(labels.get("ch-2")).toBe("第2章");
  });

  it("畸形树（场景直挂卷 / 卷下套卷）：非章不编号、嵌套章不建行（严格三层前提回归锁）", () => {
    // 历史实现把「卷下的任意子节点」一律当章编号（sc-x → 第1章）；shared 可见章序只认 type === "chapter"。
    // **前提**：严格三层（卷→章）是数据契约（`assertCanHold` 写入侧单点）——本条只锁「手改 outline.json 的
    // 防御面」下客户端不产出错误编号（嵌套卷下的章不建行：shared 可见章序会递归、客户端行归属卷只认一层，
    // 两者在畸形树上刻意不同——客户端宁可不出行，也不给出无卷归属的错行）。
    const tree = {
      id: "root",
      type: "root",
      schemaVersion: 1,
      children: [
        {
          id: "vol-1",
          type: "volume",
          title: "第一卷",
          updatedAt: "t",
          children: [
            { id: "sc-x", type: "scene", title: "直挂卷的场景", updatedAt: "t" },
            {
              id: "vol-nested",
              type: "volume",
              title: "卷下套卷",
              updatedAt: "t",
              children: [{ id: "ch-1", type: "chapter", title: "第一章", updatedAt: "t" }],
            },
          ],
        },
      ],
    } as unknown as OutlineTree;
    const { labels, chapterRows } = numberOutline(tree);
    expect(labels.has("sc-x")).toBe(false);
    expect(labels.has("vol-nested")).toBe(false);
    expect(labels.has("ch-1")).toBe(false);
    expect(chapterRows).toEqual([]);
  });

  it("null 树 / 空树 → 空编号", () => {
    expect(numberOutline(null)).toEqual({ labels: new Map(), chapterRows: [] });
    expect(numberOutline({ id: "root", type: "root", schemaVersion: 1, children: [] })).toEqual({
      labels: new Map(),
      chapterRows: [],
    });
  });
});

describe("initialCollapsedNodes（千章书首屏只展开卷）", () => {
  /** 造树：一卷 + count-1 章（总节点数 = count） */
  const flatTree = (count: number): OutlineTree => ({
    id: "root",
    type: "root",
    schemaVersion: 1,
    children: [
      {
        id: "vol-only",
        type: "volume",
        title: "唯一卷",
        updatedAt: "t",
        children: Array.from({ length: count - 1 }, (_, i) => ({
          id: `ch-${i}`,
          type: "chapter",
          title: `第${i + 1}章`,
          updatedAt: "t",
        })),
      },
    ],
  });

  it("小树（≤ 阈值）→ 空集 = 全部展开（既有行为不变）", () => {
    expect(initialCollapsedNodes(null)).toEqual(new Set());
    expect(initialCollapsedNodes(flatTree(1))).toEqual(new Set());
    expect(initialCollapsedNodes(flatTree(OUTLINE_AUTO_COLLAPSE_NODE_LIMIT))).toEqual(new Set());
  });

  it("超过阈值 → 全部卷 id（章与场景收起）", () => {
    const collapsed = initialCollapsedNodes(flatTree(OUTLINE_AUTO_COLLAPSE_NODE_LIMIT + 1));
    expect(collapsed).toEqual(new Set(["vol-only"]));
  });

  it("只收卷、不收章/场景：多卷树里场景 id 不会进集合", () => {
    const collapsed = initialCollapsedNodes({
      id: "root",
      type: "root",
      schemaVersion: 1,
      children: [
        {
          id: "vol-a",
          type: "volume",
          title: "A",
          updatedAt: "t",
          children: [
            {
              id: "ch-a",
              type: "chapter",
              title: "A1",
              updatedAt: "t",
              children: [{ id: "sc-a", type: "scene", title: "场", updatedAt: "t" }],
            },
          ],
        },
        {
          id: "vol-b",
          type: "volume",
          title: "B",
          updatedAt: "t",
          children: Array.from({ length: 300 }, (_, i) => ({
            id: `ch-b-${i}`,
            type: "chapter" as const,
            title: `B${i}`,
            updatedAt: "t",
          })),
        },
      ],
    });
    expect(collapsed).toEqual(new Set(["vol-a", "vol-b"]));
    expect(collapsed.has("ch-a")).toBe(false);
    expect(collapsed.has("sc-a")).toBe(false);
  });
});

// ============ 树筛选（状态 / 剧情线标签；隐藏不重排，编号恒按全树） ============

/** 卷1（ch-1 草稿·主线（sc-1 主线 / sc-2 支线）、ch-2 定稿·支线、ch-del 软删·定稿·主线）+ 卷2（ch-3 定稿·主线） */
const FILTER_TREE: OutlineTree = {
  id: "root",
  type: "root",
  schemaVersion: 1,
  children: [
    {
      id: "vol-1",
      type: "volume",
      title: "第一卷",
      updatedAt: "t0",
      children: [
        {
          id: "ch-1",
          type: "chapter",
          title: "第一章",
          updatedAt: "t0",
          data: { status: "draft", tags: ["主线"] },
          children: [
            { id: "sc-1", type: "scene", title: "场景一", updatedAt: "t0", data: { tags: ["主线"] } },
            { id: "sc-2", type: "scene", title: "场景二", updatedAt: "t0", data: { tags: ["支线"] } },
          ],
        },
        {
          id: "ch-2",
          type: "chapter",
          title: "第二章",
          updatedAt: "t0",
          data: { status: "final", tags: ["支线"] },
        },
        {
          id: "ch-del",
          type: "chapter",
          title: "软删章",
          updatedAt: "t0",
          deleted: true,
          data: { status: "final", tags: ["主线"] },
        },
      ],
    },
    {
      id: "vol-2",
      type: "volume",
      title: "第二卷",
      updatedAt: "t0",
      children: [
        {
          id: "ch-3",
          type: "chapter",
          title: "第三章",
          updatedAt: "t0",
          data: { status: "final", tags: ["主线"] },
        },
      ],
    },
  ],
};

/** 树序全 id（含软删；用于「哪些行还在」的断言） */
function ids(nodes: readonly OutlineNode[]): string[] {
  return nodes.flatMap((node) => [node.id, ...(node.type === "scene" ? [] : ids(node.children ?? []))]);
}

describe("filterOutlineNodes（树筛选：隐藏不重排）", () => {
  it("命中节点连同祖先链保留：按状态筛「定稿」→ 卷留作容器、草稿章整枝丢弃", () => {
    const kept = filterOutlineNodes(FILTER_TREE.children, { statuses: ["final"], tags: [] });
    // vol-1 只留 ch-2（ch-1 草稿 → 连它的场景一并丢弃）；vol-2 留 ch-3
    expect(ids(kept)).toEqual(["vol-1", "ch-2", "vol-2", "ch-3"]);
  });

  it("祖先链不是命中项：标签命中场景时，它的章与卷一并保留（否则场景无处挂）", () => {
    const kept = filterOutlineNodes(FILTER_TREE.children, { statuses: [], tags: ["主线"] });
    // 命中：ch-1、sc-1、ch-3；祖先：vol-1、vol-2；ch-2（支线）与 sc-2（支线）整枝丢弃
    expect(ids(kept)).toEqual(["vol-1", "ch-1", "sc-1", "vol-2", "ch-3"]);
    // 未命中章被删掉时，其子节点不会「升级」成卷的子节点（结构不变）
    const vol1 = kept[0];
    expect(vol1.type === "volume" && vol1.children?.map((c) => c.id)).toEqual(["ch-1"]);
  });

  it("无命中 → 空树（整枝都不留，连容器也不留）", () => {
    expect(filterOutlineNodes(FILTER_TREE.children, { statuses: [], tags: ["不存在"] })).toEqual([]);
    expect(filterOutlineNodes(FILTER_TREE.children, { statuses: ["revision"], tags: [] })).toEqual([]);
    expect(filterOutlineNodes([], { statuses: ["draft"], tags: [] })).toEqual([]);
  });

  it("多条件交集：跨维度 AND（定稿 ∧ 主线 → 只剩 ch-3）", () => {
    const kept = filterOutlineNodes(FILTER_TREE.children, { statuses: ["final"], tags: ["主线"] });
    expect(ids(kept)).toEqual(["vol-2", "ch-3"]);
  });

  it("多条件交集：同维度 OR（草稿 ∨ 定稿 = 全部未删章；标签 主线 ∨ 支线 = 全部）", () => {
    expect(ids(filterOutlineNodes(FILTER_TREE.children, { statuses: ["draft", "final"], tags: [] }))).toEqual([
      "vol-1",
      "ch-1",
      "ch-2",
      "vol-2",
      "ch-3",
    ]);
    expect(ids(filterOutlineNodes(FILTER_TREE.children, { statuses: [], tags: ["主线", "支线"] }))).toEqual([
      "vol-1",
      "ch-1",
      "sc-1",
      "sc-2",
      "ch-2",
      "vol-2",
      "ch-3",
    ]);
  });

  it("没带该维度字段的节点不命中：按状态筛不会把卷 / 场景原样留下（否则整棵树都留着）", () => {
    const kept = filterOutlineNodes(FILTER_TREE.children, { statuses: ["draft"], tags: [] });
    expect(ids(kept)).toEqual(["vol-1", "ch-1"]);
  });

  it("软删节点不因筛选出现：命中条件（定稿·主线）也照样剔除，连其子树", () => {
    for (const filter of [
      { statuses: [], tags: ["主线"] },
      { statuses: ["final"], tags: [] },
      { statuses: ["final"], tags: ["主线"] },
    ]) {
      expect(ids(filterOutlineNodes(FILTER_TREE.children, filter))).not.toContain("ch-del");
    }
  });

  it("无筛选条件 → 原样返回（不复制整树，行为与不筛选完全一致）", () => {
    expect(filterOutlineNodes(FILTER_TREE.children, EMPTY_OUTLINE_FILTER)).toBe(FILTER_TREE.children);
    expect(isOutlineFilterActive(EMPTY_OUTLINE_FILTER)).toBe(false);
    expect(isOutlineFilterActive({ statuses: ["draft"], tags: [] })).toBe(true);
  });

  it("筛选不改编号：labels 恒按全树派生，筛掉的章不会让后面的章前移", () => {
    const labels = numberOutline(FILTER_TREE).labels;
    const kept = filterOutlineNodes(FILTER_TREE.children, { statuses: ["final"], tags: [] });
    expect(labels.get("ch-3")).toBe("第3章");
    // 反向守卫：对筛选结果重新编号会变成「第2章」（ch-2 成了第1章）⇒ 页面必须用全树 labels
    // （接线由 pages/outline-filter-wiring.test.ts 守）
    expect(numberOutline({ ...FILTER_TREE, children: kept }).labels.get("ch-3")).toBe("第2章");
  });
});

describe("toggleFilterValue（筛选值切换）", () => {
  it("勾选追加、取消移除，且不改原数组（按引用比较）", () => {
    const selected: readonly string[] = ["a"];
    expect(toggleFilterValue(selected, "b")).toEqual(["a", "b"]);
    expect(toggleFilterValue(selected, "a")).toEqual([]);
    expect(selected).toEqual(["a"]);
  });
});
