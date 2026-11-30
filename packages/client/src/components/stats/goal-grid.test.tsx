// 今日目标 10×10 网格 SSR 走查（`react-dom/server`，仓内无 jsdom）：
// 恒 100 格、已填格数随字数变化、百分比可 > 100、容器带可读摘要。
// 契约依据 = DESIGN.md「码字统计页」→「今日目标」；口径 = lib/writing-goal.ts。
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GOAL_GRID_CELLS } from "../../lib/writing-goal";
import { GoalGrid } from "./goal-grid";

/** 已填格数（`data-goal-cell` 是网格唯一的测试锚点） */
function filledCells(html: string): number {
  return (html.match(/data-goal-cell="filled"/g) ?? []).length;
}

function cellCount(html: string): number {
  return (html.match(/data-goal-cell="(filled|empty)"/g) ?? []).length;
}

function render(chars: number, goal: number): string {
  return renderToString(<GoalGrid chars={chars} goal={goal} />).replace(/<!--[^>]*-->/g, "");
}

describe("今日目标网格", () => {
  it("恒 100 格；0 字全空，aria-label 给 0%", () => {
    const html = render(0, 500);
    expect(cellCount(html)).toBe(GOAL_GRID_CELLS);
    expect(filledCells(html)).toBe(0);
    expect(html).toContain('role="img"');
    expect(html).toContain("今日目标进度 0%");
    expect(html).not.toContain("bg-heat-3");
  });

  it("50% → 50 格；floor 不虚报", () => {
    const html = render(250, 500);
    expect(filledCells(html)).toBe(50);
    expect(html).toContain("今日目标进度 50%");
    expect(html.match(/bg-heat-3/g)).toHaveLength(50);
  });

  it("达标 / 超额 → 满格，百分比可 > 100", () => {
    expect(filledCells(render(500, 500))).toBe(GOAL_GRID_CELLS);
    const over = render(600, 500);
    expect(filledCells(over)).toBe(GOAL_GRID_CELLS);
    expect(over).toContain("今日目标进度 120%");
  });

  it("目标非法 / 非正字数防御为 0 格", () => {
    expect(filledCells(render(100, 0))).toBe(0);
    expect(filledCells(render(-1, 500))).toBe(0);
  });
});
