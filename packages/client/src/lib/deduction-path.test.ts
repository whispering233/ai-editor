// 推演树派生测试（lib/deduction-path）：父指针成链、未选中的轮、断链降级、当前展示轮次、起点文案。
// 数据形状 = `GET /deduction/sessions/:id` 的 `rounds`（createdAt 升序；树由 `parentCandidateId` 重建）。
import { describe, expect, it } from "vitest";
import type {
  DeductionCandidate,
  DeductionChapter,
  DeductionRound,
  OutlineTree,
} from "@whispering233/ai-editor-shared";
import {
  buildDeductionPath,
  deductionAnchorMeta,
  viewedPathLevel,
} from "./deduction-path";

/** 一条章骨架（`ord` = 候选内序号 0-based） */
function chapter(ord: number, title: string): DeductionChapter {
  return { ord, title, summary: "" };
}

/** 一条候选（三条对照之一） */
function candidate(id: string, label: string): DeductionCandidate {
  return { id, ord: 0, label, chapters: [chapter(0, `${label} 的第一章`)] };
}

/** 一轮（`selectedCandidateId` = 该轮当前选中；`parentCandidateId` = 从哪个候选继续） */
function round(
  id: string,
  parentCandidateId: string | null,
  selectedCandidateId: string | null,
  candidates: DeductionCandidate[],
  createdAt: string,
): DeductionRound {
  return {
    id,
    parentCandidateId,
    selectedCandidateId,
    candidates,
    params: { chapter_count: 1, labels: [null, null, null] },
    createdAt,
  };
}

/** 根轮（三条候选 dc-1a / dc-1b / dc-1c） */
function rootRound(selectedCandidateId: string | null = "dc-1a"): DeductionRound {
  return round(
    "dr-1",
    null,
    selectedCandidateId,
    [candidate("dc-1a", "走向 A"), candidate("dc-1b", "走向 B"), candidate("dc-1c", "走向 C")],
    "2026-11-01T00:00:00Z",
  );
}

describe("buildDeductionPath", () => {
  it("父指针成链：根轮 → 选中候选的下游轮 → 未选的末轮（末轮 = 链尾）", () => {
    const rounds = [
      rootRound("dc-1b"),
      round(
        "dr-2",
        "dc-1b",
        "dc-2a",
        [candidate("dc-2a", "续走向 A"), candidate("dc-2b", "续走向 B")],
        "2026-11-01T01:00:00Z",
      ),
      round(
        "dr-3",
        "dc-2a",
        null,
        [candidate("dc-3a", "更深 A"), candidate("dc-3b", "更深 B")],
        "2026-11-01T02:00:00Z",
      ),
    ];
    const path = buildDeductionPath(rounds);
    expect(path.levels.map((level) => level.round.id)).toEqual(["dr-1", "dr-2", "dr-3"]);
    expect(path.levels.map((level) => level.selected?.label ?? null)).toEqual([
      "走向 B",
      "续走向 A",
      null,
    ]);
    expect(path.leafRoundId).toBe("dr-3");
  });

  it("未选中的轮：路径停在该轮（不猜一条继续往下），末轮 = 该轮", () => {
    const rounds = [rootRound(null)];
    const path = buildDeductionPath(rounds);
    expect(path.levels).toHaveLength(1);
    expect(path.levels[0].selected).toBeNull();
    expect(path.leafRoundId).toBe("dr-1");
  });

  it("选中候选没有下游：链到该轮为止；无轮次 → 空路径", () => {
    const path = buildDeductionPath([rootRound("dc-1a")]);
    expect(path.levels).toHaveLength(1);
    expect(path.levels[0].selected?.id).toBe("dc-1a");
    expect(path.leafRoundId).toBe("dr-1");
    expect(buildDeductionPath([])).toEqual({ levels: [], leafRoundId: null });
  });

  it("断链降级（parent 指向不存在的候选）：未到达的轮次接在链尾，不从界面消失", () => {
    const rounds = [
      rootRound(null),
      // 父候选 dc-gone 在整棵树里都不存在（上游轮次被删）⇒ 孤儿轮
      round(
        "dr-2",
        "dc-gone",
        null,
        [candidate("dc-2a", "孤儿 A"), candidate("dc-2b", "孤儿 B")],
        "2026-11-01T01:00:00Z",
      ),
    ];
    const path = buildDeductionPath(rounds);
    expect(path.levels.map((level) => level.round.id)).toEqual(["dr-1", "dr-2"]);
    expect(path.levels.map((level) => level.selected)).toEqual([null, null]);
    expect(path.leafRoundId).toBe("dr-2");
  });

  it("断链降级（根轮缺失）：以最早一条轮次当链首，继续沿选中链走", () => {
    const rounds = [
      round(
        "dr-2",
        "dc-gone",
        "dc-2a",
        [candidate("dc-2a", "孤儿 A"), candidate("dc-2b", "孤儿 B")],
        "2026-11-01T01:00:00Z",
      ),
      round(
        "dr-3",
        "dc-2a",
        null,
        [candidate("dc-3a", "更深 A")],
        "2026-11-01T02:00:00Z",
      ),
    ];
    const path = buildDeductionPath(rounds);
    expect(path.levels.map((level) => level.round.id)).toEqual(["dr-2", "dr-3"]);
    expect(path.levels[0].selected?.label).toBe("孤儿 A");
    expect(path.leafRoundId).toBe("dr-3");
  });

  it("selectedCandidateId 指不到候选（坏引用）：该级记未选，链停在那里", () => {
    const rounds = [
      round(
        "dr-1",
        null,
        "dc-missing",
        [candidate("dc-1a", "走向 A")],
        "2026-11-01T00:00:00Z",
      ),
      round(
        "dr-2",
        "dc-1a",
        null,
        [candidate("dc-2a", "续走向 A")],
        "2026-11-01T01:00:00Z",
      ),
    ];
    const path = buildDeductionPath(rounds);
    // dr-1 的选中坏引用 ⇒ 链断在 dr-1，dr-2 走不到 → 降级接尾（顺序仍是 createdAt）
    expect(path.levels.map((level) => level.round.id)).toEqual(["dr-1", "dr-2"]);
    expect(path.levels[0].selected).toBeNull();
    expect(path.leafRoundId).toBe("dr-2");
  });
});

describe("viewedPathLevel", () => {
  const path = buildDeductionPath([
    rootRound("dc-1a"),
    round(
      "dr-2",
      "dc-1a",
      null,
      [candidate("dc-2a", "续走向 A")],
      "2026-11-01T01:00:00Z",
    ),
  ]);

  it("缺省 / 未知轮次 id → 末轮（回看位置失效不炸页面）", () => {
    expect(viewedPathLevel(path, null)?.round.id).toBe("dr-2");
    expect(viewedPathLevel(path, "dr-gone")?.round.id).toBe("dr-2");
  });

  it("命中的轮次 → 该级（回看历史轮）", () => {
    expect(viewedPathLevel(path, "dr-1")?.round.id).toBe("dr-1");
  });

  it("无轮次 → null", () => {
    expect(viewedPathLevel(buildDeductionPath([]), null)).toBeNull();
  });
});

/** 大纲树：卷1（ch-1 雪夜出走 / ch-2 旧盟友） */
const OUTLINE: OutlineTree = {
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
        { id: "ch-1", type: "chapter", title: "雪夜出走", updatedAt: "t" },
        { id: "ch-2", type: "chapter", title: "旧盟友", updatedAt: "t" },
      ],
    },
  ],
};

describe("deductionAnchorMeta", () => {
  it("起点章在大纲里：`起点 · 第N章 章名`（章号 = numberOutline 的展示编号）", () => {
    expect(deductionAnchorMeta({ kind: "outline", chapter_id: "ch-2" }, OUTLINE)).toEqual({
      text: "起点 · 第2章 旧盟友",
      broken: false,
    });
  });

  it("起点章已软删 / 找不到 / 大纲未加载 → `起点已失效`（生成禁用）", () => {
    const broken = { text: "起点已失效", broken: true };
    expect(deductionAnchorMeta({ kind: "outline", chapter_id: "ch-9" }, OUTLINE)).toEqual(broken);
    expect(deductionAnchorMeta({ kind: "outline", chapter_id: "ch-1" }, null)).toEqual(broken);
  });

  it("volume 起点：非空卷 = 卷末；空卷 = 卷首（暂无章）；卷已软删 / 找不到 → 起点已失效", () => {
    expect(deductionAnchorMeta({ kind: "volume", volume_id: "vol-1" }, OUTLINE)).toEqual({
      text: "起点 · 第1卷 卷末",
      broken: false,
    });
    const empty: OutlineTree = {
      ...OUTLINE,
      children: [{ ...OUTLINE.children[0]!, children: [] }],
    };
    expect(deductionAnchorMeta({ kind: "volume", volume_id: "vol-1" }, empty)).toEqual({
      text: "起点 · 第1卷 卷首（暂无章）",
      broken: false,
    });
    const broken = { text: "起点已失效", broken: true };
    expect(deductionAnchorMeta({ kind: "volume", volume_id: "vol-404" }, OUTLINE)).toEqual(broken);
    expect(deductionAnchorMeta({ kind: "volume", volume_id: "vol-1" }, null)).toEqual(broken);
  });

  it("draft 起点：章标题在那份副大纲里（不在本页数据面），只陈述起点性质", () => {
    expect(deductionAnchorMeta({ kind: "draft", draft_id: "df-1", chapter_id: "ch-x" }, OUTLINE)).toEqual({
      text: "起点 · 副大纲生成章",
      broken: false,
    });
  });
});