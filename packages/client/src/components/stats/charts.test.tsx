import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GOAL_GRID_CELLS } from "../../lib/writing-goal";
import { GoalGrid } from "./goal-grid";
import { YearHeatmap } from "./year-heatmap";
import { MonthCalendar } from "./month-calendar";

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
});

const days = new Map([
  ["2025-11-16", 50],
  ["2025-12-01", 200],
  ["2026-06-01", 500],
  ["2026-11-15", 1000],
]);

function renderHeatmap(selectedDate = "2026-11-15"): string {
  return renderToString(
    <YearHeatmap
      charsByDate={days}
      today="2026-11-15"
      selectedDate={selectedDate}
      onSelectDate={() => undefined}
    />,
  ).replace(/<!--[^>]*-->/g, "");
}

describe("年度热力", () => {
  it("标题 + 图例（少 → 多）+ 活跃天数", () => {
    const html = renderHeatmap();
    expect(html).toContain("码字热力 · 近 365 天");
    expect(html).toContain(">少<");
    expect(html).toContain(">多<");
    expect(html).toContain("活跃 4 天");
  });

  it("近 365 天 = 365 个可点格子（53 列 × 7 行），首日 = today-364、末日 = today", () => {
    const html = renderHeatmap();
    expect(html.match(/<button/g) ?? []).toHaveLength(365);
    expect(html).toContain('title="2025-11-16 · 50 字"');
    expect(html).toContain('title="2026-11-15 · 1,000 字"');
    expect(html).toContain("overflow-x-auto");
  });

  it("0 档 = surface-muted（bg-accent）；正档用 GitHub 绿阶 heat-1..4；选中格有描边", () => {
    const html = renderHeatmap("2026-11-15");
    expect(html).toContain("bg-accent");
    expect(html).toContain("bg-heat-1");
    expect(html).toContain("bg-heat-2");
    expect(html).toContain("bg-heat-3");
    expect(html).toContain("bg-heat-4");
    expect(html).toMatch(/bg-heat-4[^"]*ring-1 ring-primary/);
  });
});

const monthDays = new Map([
  ["2026-11-05", 1234],
  ["2026-11-06", 100],
  ["2026-11-15", 500],
]);

function renderCalendar(
  selectedDate: string,
  { year = 2026, monthIndex = 10 }: { year?: number; monthIndex?: number } = {},
): string {
  return renderToString(
    <MonthCalendar
      year={year}
      monthIndex={monthIndex}
      charsByDate={monthDays}
      today="2026-11-15"
      selectedDate={selectedDate}
      onMonthChange={() => undefined}
      onSelectDate={() => undefined}
    />,
  ).replace(/<!--[^>]*-->/g, "");
}

function countOccurrences(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

describe("码字日历（月历）", () => {
  it("星期头周一起始 + 当前月份 + 翻月/今天入口", () => {
    const html = renderCalendar("2026-11-05");
    for (const weekday of ["一", "二", "三", "四", "五", "六", "日"]) {
      expect(html).toContain(`>${weekday}<`);
    }
    expect(html).toContain("码字日历");
    expect(html).toContain("2026年11月");
    expect(html).toContain('aria-label="上个月"');
    expect(html).toContain('aria-label="下个月"');
    expect(html).toContain("今 天");
    const titleAt = html.indexOf("码字日历");
    const todayAt = html.indexOf("今 天");
    const prevAt = html.indexOf('aria-label="上个月"');
    expect(titleAt).toBeGreaterThanOrEqual(0);
    expect(todayAt).toBeGreaterThan(titleAt);
    expect(prevAt).toBeGreaterThan(todayAt);
  });

  it("正字数才渲染当日字数（千分位），0 字日只有日号", () => {
    const html = renderCalendar("2026-11-05");
    expect(html).toContain("1,234");
    expect(html).toContain("500");
    expect(html).toContain('title="2026-11-07 · 0 字"');
    expect(html).not.toContain(">0<");
  });

  it("选中日详情三格：选中日字数 / 当月累计 / 当月活跃天数", () => {
    const html = renderCalendar("2026-11-05");
    expect(html).toContain("选中日字数");
    expect(html).toContain("当月累计");
    expect(html).toContain("当月活跃天数");
    expect(html).toContain(">1,234<");
    expect(html).toContain(">1,834<");
    expect(html).toContain(">3<");
  });

  it("切换选中日 → 选中格标记与选中日字数同步", () => {
    const html = renderCalendar("2026-11-06");
    expect(html).toContain('aria-label="11月6日 · 100 字" aria-pressed="true"');
    expect(html).toContain(">100<");
  });

  it("固定 6 周栅格：4 周月份（2027-02）尾部补足 14 个空位", () => {
    const html = renderCalendar("2027-02-01", { year: 2027, monthIndex: 1 });
    const placeholders = countOccurrences(html, 'class="h-10" aria-hidden="true"');
    const dayCells = countOccurrences(html, "aria-pressed=");
    expect(dayCells).toBe(28);
    expect(placeholders).toBe(14);
    expect(dayCells + placeholders).toBe(42);
    expect(html.lastIndexOf('class="h-10" aria-hidden="true"')).toBeGreaterThan(
      html.lastIndexOf('aria-label="2月28日'),
    );
  });

  it("固定 6 周栅格：6 周月份（2026-11）前导 6 + 尾部 6 共 12 个空位", () => {
    const html = renderCalendar("2026-11-01");
    const placeholders = countOccurrences(html, 'class="h-10" aria-hidden="true"');
    const dayCells = countOccurrences(html, "aria-pressed=");
    expect(dayCells).toBe(30);
    expect(placeholders).toBe(12);
    expect(dayCells + placeholders).toBe(42);
  });
});
