import { describe, expect, it } from "vitest";
import { buildDeductionMarks, type DeductionTreeLike } from "@whispering233/ai-editor-shared";
import {
  deductionMarkTitle,
  deductionMenuLabel,
  isDeductionMarkHost,
  nextDeductionNodes,
  toggledDeductionNodes,
} from "./deduction";

const TREE: DeductionTreeLike = {
  children: [
    {
      id: "vol-1",
      type: "volume",
      title: "第一卷",
      children: [
        { id: "ch-1", type: "chapter", title: "雪夜出走" },
        { id: "ch-2", type: "chapter", title: "旧盟友" },
      ],
    },
    {
      id: "vol-2",
      type: "volume",
      title: "第二卷",
      children: [{ id: "ch-3", type: "chapter", title: "入城" }],
    },
  ],
};

describe("toggledDeductionNodes（提交基底 = 可见标记，防失效 id 锁死——oracle F1 回归）", () => {
  const RAW_WITH_STALE = ["ch-1", "ch-2"];
  const TREE_WITH_DELETED: DeductionTreeLike = {
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        children: [
          { id: "ch-1", type: "chapter", title: "软删章", deleted: true },
          { id: "ch-2", type: "chapter", title: "旧盟友" },
        ],
      },
      {
        id: "vol-2",
        type: "volume",
        title: "第二卷",
        children: [{ id: "ch-3", type: "chapter", title: "入城" }],
      },
    ],
  };

  it("新增标记：输出不含失效 id（盘上收敛为可见标记 + 新标记）", () => {
    const marks = buildDeductionMarks(TREE_WITH_DELETED, RAW_WITH_STALE);
    expect(marks.map((m) => m.nodeId)).toEqual(["ch-2"]);
    expect(toggledDeductionNodes(marks, "ch-3")).toEqual(["ch-2", "ch-3"]);
  });

  it("移出标记：同样不含失效 id（软删章自身无入口，只可能从可见标记移出）", () => {
    const marks = buildDeductionMarks(TREE_WITH_DELETED, RAW_WITH_STALE);
    expect(toggledDeductionNodes(marks, "ch-2")).toEqual([]);
  });

  it("全部标记失效 → 基底为空（首次标记即把盘上失效 id 收敛掉）", () => {
    const marks = buildDeductionMarks(TREE_WITH_DELETED, ["ch-1", "ghost", "sc-x"]);
    expect(marks).toEqual([]);
    expect(toggledDeductionNodes(marks, "ch-3")).toEqual(["ch-3"]);
  });
});

describe("nextDeductionNodes（切换标记）", () => {
  it("未标记 → 追加（已标记元素的相对顺序不变）", () => {
    expect(nextDeductionNodes(["ch-3"], "ch-1")).toEqual(["ch-3", "ch-1"]);
    expect(nextDeductionNodes([], "ch-2")).toEqual(["ch-2"]);
  });

  it("已标记 → 移除，其余顺序不变", () => {
    expect(nextDeductionNodes(["ch-1", "ch-3", "ch-2"], "ch-3")).toEqual(["ch-1", "ch-2"]);
    expect(nextDeductionNodes(["ch-1"], "ch-1")).toEqual([]);
  });

  it("纯函数：不改动入参数组", () => {
    const current = ["ch-1"];
    nextDeductionNodes(current, "ch-2");
    nextDeductionNodes(current, "ch-1");
    expect(current).toEqual(["ch-1"]);
  });
});

describe("isDeductionMarkHost（仅章，§15 不变式 1）", () => {
  it("chapter → true", () => {
    expect(isDeductionMarkHost("chapter")).toBe(true);
  });

  it("volume / scene → false（卷太粗、场景太碎）", () => {
    expect(isDeductionMarkHost("volume")).toBe(false);
    expect(isDeductionMarkHost("scene")).toBe(false);
  });
});

describe("deductionMenuLabel（入口文案按当前状态切换）", () => {
  it("未标记 → 标记推演边界；已标记 → 移出推演边界", () => {
    expect(deductionMenuLabel(false)).toBe("标记推演边界");
    expect(deductionMenuLabel(true)).toBe("移出推演边界");
  });
});

describe("deductionMarkTitle（徽标 hover 完整语义）", () => {
  it("单标记 = 文案（第N章），不附 k / N", () => {
    const [mark] = buildDeductionMarks(TREE, ["ch-2"]);
    expect(mark.label).toBe("推演边界");
    expect(deductionMarkTitle(mark, 1)).toBe("推演边界（第2章）");
  });

  it("多标记 = 文案（第N章）· 第 k / 共 N 个推演边界（k = 标记序号）", () => {
    const marks = buildDeductionMarks(TREE, ["ch-1", "ch-3"]);
    expect(marks.map((m) => m.label)).toEqual(["边界起点", "边界终点"]);
    expect(deductionMarkTitle(marks[0], marks.length)).toBe(
      "边界起点（第1章） · 第 1 / 共 2 个推演边界",
    );
    expect(deductionMarkTitle(marks[1], marks.length)).toBe(
      "边界终点（第3章） · 第 2 / 共 2 个推演边界",
    );
  });
});
