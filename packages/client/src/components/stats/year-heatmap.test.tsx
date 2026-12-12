import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { YearHeatmap } from "./year-heatmap";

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