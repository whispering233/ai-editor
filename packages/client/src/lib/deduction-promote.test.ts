// 提升的结果面（`lib/deduction-promote`）单测：契约 = DESIGN.md `deduction-page`「提升的反馈」+
// `docs/api/140-api-deduction.md`「POST /deduction/drafts/:id/promote」（六条语义，尤其幂等命中不是 409）。
//
// 覆盖：结果条视图的数据来源（`promoted[]` 链序 + `nodes` 章标题 + 大纲树的编号 / 卷名）、
// 树里缺章时编号降级为 `null`（不编造）、失败码 → 人话与处置分支、按钮禁用理由、确认文案的纯追加语义。
import { describe, expect, it } from "vitest";
import type {
  DeductionPromoteRes,
  DeductionPromotedEntry,
  OutlineNode,
  OutlineTree,
} from "@whispering233/ai-editor-shared";
import { ApiError } from "./api";
import {
  PROMOTE_CONFIRM,
  promoteBlockedReason,
  promoteFailure,
  promoteResultView,
} from "./deduction-promote";

/** 落地章节点（promote 响应的 `nodes` = 大纲节点投影，客户端只用 id / title） */
function node(id: string, title: string): OutlineNode {
  return { id, type: "chapter", title, updatedAt: "t" };
}

function entry(
  draftId: string,
  name: string,
  createdNodeIds: string[],
  volumeId = "vol-1",
): DeductionPromotedEntry {
  return { draftId, name, createdNodeIds, volumeId };
}

/** 提升后的大纲树：起点章 → 落地章 → 既有章 */
const TREE: OutlineTree = {
  id: "root",
  type: "root",
  schemaVersion: 1,
  children: [
    {
      id: "vol-1",
      type: "volume",
      title: "第一卷 风起",
      updatedAt: "t",
      children: [
        { id: "ch-1", type: "chapter", title: "序章", updatedAt: "t" },
        { id: "ch-new1", type: "chapter", title: "雪夜出走", updatedAt: "t" },
        { id: "ch-new2", type: "chapter", title: "旧盟友", updatedAt: "t" },
        { id: "ch-2", type: "chapter", title: "收束", updatedAt: "t" },
      ],
    },
  ],
};

function res(
  promoted: DeductionPromotedEntry[],
  nodes: OutlineNode[],
  alreadyPromoted = false,
): DeductionPromoteRes {
  return { alreadyPromoted, promoted, nodes };
}

describe("promoteResultView：结果条的数据来源", () => {
  it("单段：章标题取 `nodes`、编号 / 卷名取大纲树（不拿 id 拼标题）", () => {
    const view = promoteResultView(
      res(
        [entry("df-1", "下一卷", ["ch-new1", "ch-new2"])],
        [node("ch-new1", "雪夜出走"), node("ch-new2", "旧盟友")],
      ),
      TREE,
    );
    expect(view.volumeTitle).toBe("第一卷 风起");
    expect(view.segments.map((segment) => [segment.draftId, segment.name, segment.chapterCount])).toEqual([
      ["df-1", "下一卷", 2],
    ]);
    expect(view.chapters).toEqual([
      { id: "ch-new1", label: "第2章", title: "雪夜出走" },
      { id: "ch-new2", label: "第3章", title: "旧盟友" },
    ]);
  });

  it("链式：段序 = `promoted[]` 顺序（链首 → 本 draft），清单按链序拼接", () => {
    const view = promoteResultView(
      res(
        [entry("df-up", "上游", ["ch-new1"]), entry("df-tail", "下游", ["ch-new2"])],
        [node("ch-new1", "雪夜出走"), node("ch-new2", "旧盟友")],
      ),
      TREE,
    );
    expect(view.segments.map((segment) => segment.name)).toEqual(["上游", "下游"]);
    expect(view.segments.map((segment) => segment.chapterCount)).toEqual([1, 1]);
    expect(view.chapters.map((chapter) => chapter.id)).toEqual(["ch-new1", "ch-new2"]);
  });

  it("幂等命中（alreadyPromoted = true）：视图与首次提升完全一致（不当错误、不加负面措辞）", () => {
    const promoted = [entry("df-1", "下一卷", ["ch-new1"])];
    const nodes = [node("ch-new1", "雪夜出走")];
    expect(promoteResultView(res(promoted, nodes, true), TREE)).toEqual(
      promoteResultView(res(promoted, nodes, false), TREE),
    );
  });

  it("大纲树还没重拉回来：编号降级为 null（标题仍在，行仍可点）", () => {
    const view = promoteResultView(
      res([entry("df-1", "下一卷", ["ch-new1"])], [node("ch-new1", "雪夜出走")]),
      null,
    );
    expect(view.volumeTitle).toBeNull();
    expect(view.chapters).toEqual([{ id: "ch-new1", label: null, title: "雪夜出走" }]);
  });

  it("卷 id 为空（幂等命中但章已不在树里）：卷名 null，不渲染假卷", () => {
    const view = promoteResultView(res([entry("df-1", "下一卷", [], "")], []), TREE);
    expect(view.volumeTitle).toBeNull();
    expect(view.chapters).toEqual([]);
  });
});

describe("promoteFailure：错误码 → 人话与处置分支", () => {
  it("DEDUCTION_ANCHOR_BROKEN → 指路分支（起点失效）", () => {
    const failure = promoteFailure(
      new ApiError("DEDUCTION_ANCHOR_BROKEN", "链上任一环锚点解析失败"),
    );
    expect(failure.kind).toBe("anchor");
    expect(failure.message).toBe("起点已失效：副大纲已被删除 / 起点章已被彻底删除");
  });

  it("OUTLINE_ANCESTOR_DELETED → 指路分支（起点所在卷在回收站）", () => {
    expect(promoteFailure(new ApiError("OUTLINE_ANCESTOR_DELETED", "x"))).toEqual({
      kind: "ancestor",
      message: "起点所在卷已在回收站",
    });
  });

  it("其它服务端错误 → 重试分支（透传 message）", () => {
    expect(promoteFailure(new ApiError("VALIDATION_ERROR", "参数不合法"))).toEqual({
      kind: "other",
      message: "参数不合法",
    });
  });

  it("网络层失败（非 ApiError）→ 重试分支 + 固定文案", () => {
    expect(promoteFailure(new TypeError("fetch failed"))).toEqual({
      kind: "other",
      message: "提升失败，请重试",
    });
  });
});

describe("promoteBlockedReason：两个入口同一判据", () => {
  const base = { loaded: true, promoted: false, anchorBroken: false };

  it("详情未到 / 已提升 / 起点失效各自给理由，其余可点", () => {
    expect(promoteBlockedReason(base)).toBeNull();
    expect(promoteBlockedReason({ ...base, loaded: false })).toBe("副大纲还没加载完");
    expect(promoteBlockedReason({ ...base, promoted: true })).toBe("已提升，内容已冻结");
    expect(promoteBlockedReason({ ...base, anchorBroken: true })).toBe("起点已失效，无法提升");
  });
});

describe("PROMOTE_CONFIRM：确认文案必须说清纯追加", () => {
  it("说明「之后追加」且「不删除任何既有章节」", () => {
    expect(PROMOTE_CONFIRM.title).toContain("提升为主大纲");
    expect(PROMOTE_CONFIRM.description).toContain("追加");
    expect(PROMOTE_CONFIRM.description).toContain("不删除任何既有章节");
  });
});