import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { GOAL_CARD_TWO_COLUMN_MIN_WIDTH } from "../../lib/writing-stats";
import { GoalCard } from "./goal-card";

type Globals = { window?: unknown };

const DAYS = [{ date: "2026-11-16", chars: 600 }];

function storeGoal(preference: unknown): void {
  (globalThis as unknown as Globals).window = {
    localStorage: {
      getItem: () => (preference === null ? null : JSON.stringify(preference)),
      setItem: () => undefined,
    },
  };
}

afterEach(() => {
  delete (globalThis as unknown as Globals).window;
});

function renderCard(days: { date: string; chars: number }[] = DAYS): string {
  return renderToString(
    <GoalCard days={days} today="2026-11-16" projectId="novel-1" />,
  ).replace(/<!--[^>]*-->/g, "");
}

function filledCells(html: string): number {
  return (html.match(/data-goal-cell="filled"/g) ?? []).length;
}

describe("今日目标卡 · 开启态", () => {
  it("标题 + 进度文案（今日 / 目标 / 连续天数）+ 开关", () => {
    storeGoal({ goal: 500, enabled: true, writingDays: [0, 1, 2, 3, 4, 5, 6] });
    const html = renderCard();
    expect(html).toContain("今日目标");
    expect(html).toContain("600 / 500 字 · 120%");
    expect(html).toContain("+100 字");
    expect(html).toContain("连续 1 天");
    expect(html).toContain('aria-label="每日目标"');
  });

  it("两个控件：目标输入框 + 写作日 Checkbox.Group", () => {
    storeGoal({ goal: 500, enabled: true, writingDays: [0, 1, 2, 3, 4, 5, 6] });
    const html = renderCard();
    expect(html).toContain('aria-label="每日目标字数"');
    expect(html).toContain("每日目标");
    expect(html).not.toContain("ant-segmented");
    expect(html).toContain('role="img"');
    expect(html).toContain("今日目标进度 120%");
    expect(filledCells(html)).toBe(100);
    expect(html).toContain("@container");
    expect(html).toContain(`@min-[${GOAL_CARD_TWO_COLUMN_MIN_WIDTH}px]`);
    expect(html).toContain("周一");
    expect(html).toContain("周日");
    expect(html).toContain("未勾的日子不计入连续天数");
    expect(html).not.toContain("ant-progress");
  });

  it("今日 0 字照常渲染 0 进度，不打 EmptyState", () => {
    storeGoal({ goal: 500, enabled: true, writingDays: [0, 1, 2, 3, 4, 5, 6] });
    const html = renderCard([]);
    expect(html).toContain("0 / 500 字 · 0%");
    expect(filledCells(html)).toBe(0);
    expect(html).not.toContain("ant-empty");
    expect(html).not.toContain("✓");
  });
});

describe("今日目标卡 · 关闭态", () => {
  it("只剩标题 + 「每日目标已关闭」，开关仍在；不渲染进度与控件", () => {
    storeGoal({ goal: 500, enabled: false, writingDays: [] });
    const html = renderCard();
    expect(html).toContain("今日目标");
    expect(html).toContain("每日目标已关闭");
    expect(html).toContain('aria-label="每日目标"');
    expect(html).not.toContain("连续");
    expect(html).not.toContain("未勾的日子不计入连续天数");
    expect(html).not.toContain("600 / 500 字");
    expect(html).not.toContain("data-goal-cell");
  });
});

describe("今日目标卡 · 达标态", () => {
  it("数字改主色 + 尾部 `✓`，超额网格封顶 100 格", () => {
    storeGoal({ goal: 500, enabled: true, writingDays: [0, 1, 2, 3, 4, 5, 6] });
    const html = renderCard();
    expect(html).toContain("text-primary");
    expect(html).toContain("✓");
    expect(filledCells(html)).toBe(100);
    expect(html).not.toContain("width:100%");
  });

  it("未达标：按 floor 填格且不出现 `✓`", () => {
    storeGoal({ goal: 1000, enabled: true, writingDays: [0, 1, 2, 3, 4, 5, 6] });
    const html = renderCard();
    expect(html).not.toContain("✓");
    expect(html).toContain("600 / 1,000 字 · 60%");
    expect(filledCells(html)).toBe(60);
  });
});
