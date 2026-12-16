import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CanvasPlotEdge } from "./outline-canvas-edges";
import {
  CANVAS_CARD_GAP,
  CANVAS_CARD_WIDTH,
  layoutCanvasChapters,
  type CanvasChapterCard,
} from "./outline-canvas-layout";
import {
  applyCanvasFilter,
  canvasTagOptions,
  canvasVolumeOptions,
  EMPTY_CANVAS_FILTER,
  isCanvasFilterActive,
  matchCanvasChapterFilter,
  type CanvasFilter,
} from "./outline-canvas-filter";

function card(over: Partial<CanvasChapterCard> = {}): CanvasChapterCard {
  return {
    id: "ch-1",
    title: "开端",
    volumeId: "vol-1",
    volumeLabel: "第1卷",
    chapterNumber: 1,
    chapterLabel: "第1章",
    sceneCount: 0,
    written: false,
    tags: [],
    ...over,
  };
}

const draft = card({ id: "draft", status: "draft", tags: ["伏笔"] });
const revision = card({ id: "revision", status: "revision", tags: ["复仇"] });
const final = card({ id: "final", status: "final", tags: ["伏笔", "复仇"] });
const noStatus = card({ id: "no-status", tags: [] });
const secondVolume = card({ id: "vol-2-ch", volumeId: "vol-2", volumeLabel: "第2卷" });

function filter(over: Partial<CanvasFilter> = {}): CanvasFilter {
  return { statuses: [], tags: [], volumeIds: [], ...over };
}

describe("matchCanvasChapterFilter", () => {
  it.each([
    ["空筛不限制任何卡（缺省状态也不受约束）", [[draft, EMPTY_CANVAS_FILTER, true], [revision, EMPTY_CANVAS_FILTER, true], [final, EMPTY_CANVAS_FILTER, true], [noStatus, EMPTY_CANVAS_FILTER, true]]],
    ["单状态只命中该状态；缺省状态按草稿算", [[final, filter({ statuses: ["final"] }), true], [revision, filter({ statuses: ["final"] }), false], [noStatus, filter({ statuses: ["draft"] }), true], [noStatus, filter({ statuses: ["final"] }), false]]],
    ["双状态为 OR（草稿 + 定稿都命中，修正中不命中）", [[draft, filter({ statuses: ["draft", "final"] }), true], [final, filter({ statuses: ["draft", "final"] }), true], [revision, filter({ statuses: ["draft", "final"] }), false]]],
    ["单标签命中含该标签的卡", [[draft, filter({ tags: ["伏笔"] }), true], [final, filter({ tags: ["伏笔"] }), true], [revision, filter({ tags: ["伏笔"] }), false], [noStatus, filter({ tags: ["伏笔"] }), false]]],
    ["双标签为 OR（任一命中即可）", [[draft, filter({ tags: ["伏笔", "复仇"] }), true], [revision, filter({ tags: ["伏笔", "复仇"] }), true], [final, filter({ tags: ["伏笔", "复仇"] }), true], [noStatus, filter({ tags: ["伏笔", "复仇"] }), false]]],
    ["状态 + 标签为 AND（两个维度都要命中）", [[final, filter({ statuses: ["final"], tags: ["复仇"] }), true], [revision, filter({ statuses: ["final"], tags: ["复仇"] }), false], [card({ status: "final", tags: ["过渡"] }), filter({ statuses: ["final"], tags: ["复仇"] }), false]]],
  ])("%s", (_title, cases) => {
    for (const [candidate, active, expected] of cases) expect(matchCanvasChapterFilter(candidate, active)).toBe(expected);
  });
});

describe("matchCanvasChapterFilter · 卷维度", () => {
  it.each([
    ["按卷命中：本卷的卡命中，他卷 / 直挂 root 的卡不命中", [[draft, filter({ volumeIds: ["vol-1"] }), true], [secondVolume, filter({ volumeIds: ["vol-1"] }), false], [card({ volumeId: "", volumeLabel: "" }), filter({ volumeIds: ["vol-1"] }), false]]],
    ["多卷为 OR（选两卷就命中两卷的卡）", [[draft, filter({ volumeIds: ["vol-1", "vol-2"] }), true], [secondVolume, filter({ volumeIds: ["vol-1", "vol-2"] }), true], [card({ volumeId: "vol-3", volumeLabel: "第3卷" }), filter({ volumeIds: ["vol-1", "vol-2"] }), false]]],
    ["卷 + 状态 + 标签 = AND（三维都要命中）", [[final, filter({ volumeIds: ["vol-1"], statuses: ["final"], tags: ["复仇"] }), true], [card({ status: "final", tags: ["过渡"] }), filter({ volumeIds: ["vol-1"], statuses: ["final"], tags: ["复仇"] }), false], [card({ volumeId: "vol-2", status: "final", tags: ["复仇"] }), filter({ volumeIds: ["vol-1"], statuses: ["final"], tags: ["复仇"] }), false]]],
  ])("%s", (_title, cases) => {
    for (const [candidate, active, expected] of cases) expect(matchCanvasChapterFilter(candidate, active)).toBe(expected);
  });
});

describe("canvasTagOptions", () => {
  it("去重 + 使用次数降序 + 同频字典序", () => {
    const cards = [
      card({ id: "a", tags: ["alpha", "beta"] }),
      card({ id: "b", tags: ["beta", "beta"] }),
      card({ id: "c", tags: ["beta", "gamma"] }),
    ];
    expect(canvasTagOptions(cards)).toEqual(["beta", "alpha", "gamma"]);
  });

  it("无标签 → 空池", () => {
    expect(canvasTagOptions([card(), card({ id: "b" })])).toEqual([]);
  });
});

describe("canvasVolumeOptions", () => {
  it("按阅读序去重：同一卷只出一项，直挂 root 的章不出项", () => {
    const cards = [
      card({ id: "a", volumeId: "vol-1", volumeLabel: "第1卷" }),
      card({ id: "b", volumeId: "vol-1", volumeLabel: "第1卷" }),
      card({ id: "c", volumeId: "", volumeLabel: "" }),
      card({ id: "d", volumeId: "vol-2", volumeLabel: "第2卷" }),
    ];
    expect(canvasVolumeOptions(cards)).toEqual([
      { id: "vol-1", label: "第1卷" },
      { id: "vol-2", label: "第2卷" },
    ]);
  });

  it("全是直挂 root 的章 → 空选项（面板不渲染卷段）", () => {
    expect(canvasVolumeOptions([card({ volumeId: "", volumeLabel: "" })])).toEqual([]);
  });
});

describe("isCanvasFilterActive", () => {
  it("任一维度有条件即激活", () => {
    expect(isCanvasFilterActive(EMPTY_CANVAS_FILTER)).toBe(false);
    expect(isCanvasFilterActive(filter({ statuses: ["draft"] }))).toBe(true);
    expect(isCanvasFilterActive(filter({ tags: ["伏笔"] }))).toBe(true);
    expect(isCanvasFilterActive(filter({ volumeIds: ["vol-1"] }))).toBe(true);
  });
});

describe("applyCanvasFilter", () => {
  const edge = (id: string, source: string, target: string): CanvasPlotEdge => ({
    id,
    source,
    target,
    label: "",
  });
  const cards = [draft, revision, final];
  const edges = [
    edge("e1", "draft", "final"),
    edge("e2", "revision", "final"),
    edge("e3", "draft", "revision"),
  ];

  it("不筛时命中全部卡、保留全部连线", () => {
    const result = applyCanvasFilter(cards, edges, EMPTY_CANVAS_FILTER);
    expect([...result.matchedIds]).toEqual(["draft", "revision", "final"]);
    expect(result.edges).toEqual(edges);
  });

  it("端点被筛掉的连线不画，命中卡之间的连线保留", () => {
    const result = applyCanvasFilter(cards, edges, filter({ statuses: ["draft", "final"] }));
    expect([...result.matchedIds]).toEqual(["draft", "final"]);
    expect(result.edges.map((e) => e.id)).toEqual(["e1"]);
  });

  it("命中 0 张卡时连线全空", () => {
    const result = applyCanvasFilter(cards, edges, filter({ tags: ["不存在"] }));
    expect(result.matchedIds.size).toBe(0);
    expect(result.edges).toEqual([]);
  });

  it("按卷筛选：命中集只含本卷的卡（阅读序不变），跨卷连线不画", () => {
    const volumeEdges = [...edges, edge("e4", "draft", "vol-2-ch")];
    const result = applyCanvasFilter(
      [...cards, secondVolume],
      volumeEdges,
      filter({ volumeIds: ["vol-1"] }),
    );
    expect([...result.matchedIds]).toEqual(["draft", "revision", "final"]);
    expect(result.edges.map((e) => e.id)).toEqual(["e1", "e2", "e3"]);
  });

  it("不重排：未命中卡仍占原网格位（筛选不参与摆位，只改透明度）", () => {
    const volumeCards = [draft, secondVolume, final];
    const { matchedIds } = applyCanvasFilter(
      volumeCards,
      [],
      filter({ volumeIds: ["vol-1"] }),
    );
    expect(matchedIds.has("vol-2-ch")).toBe(false);
    expect(layoutCanvasChapters(volumeCards, {})["vol-2-ch"]).toEqual({
      x: CANVAS_CARD_WIDTH + CANVAS_CARD_GAP,
      y: 0,
    });
  });
});

describe("画布筛选接线（不持久化 / 不重排）", () => {
  const page = readFileSync(new URL("../pages/OutlineCanvas.tsx", import.meta.url), "utf8");

  it("摆位 / 节点集只吃全量 cards，筛选只决定 filtered 与可见连线", () => {
    expect(page).toContain("layoutCanvasChapters(cards, saved.nodes)");
    expect(page).toContain("filtered: !matchedIds.has(card.id)");
    expect(page).not.toMatch(/cards\.filter\(/);
  });

  it("筛选条件不落盘、不入 URL：页面里 setFilter 只接组件态", () => {
    const writes = [...page.matchAll(/writeCanvasState\(/g)];
    expect(writes).toHaveLength(2);
    const filterLines = page
      .split("\n")
      .filter((line) => /filter|Filter/.test(line) && /localStorage|location|history\.|navigate/.test(line));
    expect(filterLines).toEqual([]);
  });

  it("筛选判定模块与控件本身不碰存储 / URL / 路由", () => {
    for (const file of ["outline-canvas-filter.ts", "../components/outline-canvas/CanvasFilterControl.tsx"]) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      expect(source).not.toMatch(/localStorage\.|sessionStorage\.|window\.location|history\.\w|navigate\(/);
    }
  });
});
