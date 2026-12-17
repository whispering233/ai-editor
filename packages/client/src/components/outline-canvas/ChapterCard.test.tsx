import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { ReactFlowProvider, type NodeProps } from "@xyflow/react";
import {
  CANVAS_CARD_HEIGHT,
  CANVAS_CARD_HEIGHT_BASE,
  canvasCardHeight,
  type CanvasChapterCard,
} from "../../lib/outline-canvas-layout";
import { ChapterCard, type ChapterCardData, type ChapterCardNode } from "./ChapterCard";
import { CanvasFilterPanel } from "./CanvasFilterControl";
import { EMPTY_CANVAS_FILTER, type CanvasFilter } from "../../lib/outline-canvas-filter";

function card(over: Partial<CanvasChapterCard> = {}): CanvasChapterCard {
  return {
    id: "ch-1",
    title: "开端",
    volumeId: "vol-1",
    volumeLabel: "第1卷",
    chapterNumber: 3,
    chapterLabel: "第3章",
    sceneCount: 5,
    written: false,
    tags: [],
    ...over,
  };
}

function render(data: Partial<ChapterCardData> & { card: CanvasChapterCard }): string {
  const props = {
    id: data.card.id,
    data: { marks: [], reading: false, deduction: false, filtered: false, ...data },
    selected: false,
  } as unknown as NodeProps<ChapterCardNode>;
  return renderToString(
    <ReactFlowProvider>
      <ChapterCard {...props} />
    </ReactFlowProvider>,
  );
}

describe("ChapterCard 第三行（状态 + 剧情线标签）", () => {
  it("非草稿状态可见：修正中 / 定稿（定稿带 primary 圆点）", () => {
    expect(render({ card: card({ status: "revision" }) })).toContain("修正中");
    const final = render({ card: card({ status: "final" }) });
    expect(final).toContain("定稿");
    expect(final).toContain("bg-primary");
  });

  it("草稿 = 默认值不显示，且状态与标签全空时整行不渲染", () => {
    for (const status of ["draft", undefined] as const) {
      const html = render({ card: card({ status }) });
      expect(html).not.toContain("草稿");
      expect(html).not.toContain('data-lod="status"');
    }
  });

  it("标签最多 2 个，超出显示 +N；完整列表进 title", () => {
    const html = render({ card: card({ tags: ["伏笔", "转折", "高潮"] }) });
    expect(html.match(/bg-tag-/g)).toHaveLength(2);
    expect(html).toContain("+<!-- -->1");
    expect(html).toContain("#伏笔 #转折 #高潮");
  });

  it("title = 卷号·章号 章名 · 场数；data-written 供 far 档底色", () => {
    const html = render({ card: card({ written: true }) });
    expect(html).toContain("第1卷·第3章 开端 · 5 场");
    expect(html).toContain('data-written="true"');
    expect(render({ card: card() })).toContain('data-written="false"');
  });

  it("筛选未命中 → data-filtered=\"true\"（透明度钩子在 canvas-theme.css）", () => {
    expect(render({ card: card(), filtered: true })).toContain('data-filtered="true"');
    expect(render({ card: card() })).toContain('data-filtered="false"');
  });

  it("far 档章号角标 = 纯数字（无「第/章」；显隐与配色在 canvas-theme.css）", () => {
    expect(render({ card: card() })).toContain('<span data-lod="far-number">3</span>');
  });
});

describe("ChapterCard 高度两档（68 / 92）", () => {
  const TWO_ROWS = 62;
  const THREE_ROWS = 82;

  it("无状态无标签 → 68，只渲染章号 + 章名（第三行在 DOM 里都不存在）", () => {
    const html = render({ card: card() });
    expect(canvasCardHeight(card())).toBe(CANVAS_CARD_HEIGHT_BASE);
    expect(html).toContain('data-lod="head"');
    expect(html).toContain('data-lod="title"');
    expect(html).not.toContain('data-lod="status"');
    expect(CANVAS_CARD_HEIGHT_BASE).toBeGreaterThanOrEqual(TWO_ROWS);
    expect(CANVAS_CARD_HEIGHT_BASE).toBeLessThan(THREE_ROWS);
  });

  it("有状态或标签 → 92，第三行存在（三行装得下）", () => {
    for (const over of [{ status: "final" as const }, { tags: ["伏笔"] }]) {
      expect(canvasCardHeight(card(over))).toBe(CANVAS_CARD_HEIGHT);
      expect(render({ card: card(over) })).toContain('data-lod="status"');
    }
    expect(CANVAS_CARD_HEIGHT).toBeGreaterThanOrEqual(THREE_ROWS);
  });
});

function renderFilter(filter: CanvasFilter = EMPTY_CANVAS_FILTER): string {
  return renderToString(
    <CanvasFilterPanel
      filter={filter}
      volumeOptions={[
        { id: "vol-1", label: "第1卷" },
        { id: "vol-2", label: "第2卷" },
      ]}
      tagOptions={["伏笔", "复仇"]}
      onChange={() => {}}
    />,
  );
}

describe("CanvasFilterPanel · 窄屏不换行", () => {
  it("面板 = 固定宽单列（w-56 + flex-col），整体不出现 flex-wrap / flex-row", () => {
    const html = renderFilter();
    expect(html).toContain('<div class="flex w-56 flex-col gap-2">');
    expect(html).not.toContain("flex-wrap");
    expect(html).not.toContain("flex-row");
  });

  it("卷 / 标签两个长列表各自竖向滚动（高度有界 ⇒ 多了只滚、不折行撑破）", () => {
    const html = renderFilter();
    expect(html).toContain("max-h-40 flex-col gap-1 overflow-y-auto");
    expect(html).toContain("max-h-56 flex-col gap-1 overflow-y-auto");
    expect(html).not.toContain("whitespace-nowrap");
  });

  it("三维同处一个面板：卷在状态之上、状态在标签之上，「清除」在末", () => {
    const html = renderFilter();
    const order = ["卷", "状态", "剧情线标签", "清除"].map((label) => html.indexOf(`>${label}<`));
    expect(order.every((index) => index > -1)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("勾中的卷在复选框上显示为已选（面板只读 filter，改动经 onChange）", () => {
    const html = renderFilter({ statuses: [], tags: [], volumeIds: ["vol-2"] });
    const checked = [...html.matchAll(/ant-checkbox-checked/g)];
    expect(checked).toHaveLength(1);
    expect(html).toContain("第2卷");
  });

  it("无卷（全是直挂 root 的章）→ 不渲染卷段", () => {
    const html = renderToString(
      <CanvasFilterPanel
        filter={EMPTY_CANVAS_FILTER}
        volumeOptions={[]}
        tagOptions={[]}
        onChange={() => {}}
      />,
    );
    expect(html).not.toContain(">卷<");
  });
});