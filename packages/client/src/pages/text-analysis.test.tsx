// 小说分析页 SSR 走查（`react-dom/server`，仓内无 jsdom）：页头常驻模板 + 标题 + 口径说明 +
// 四项 tab（配置恒末位）+ 加载骨架。数据态（词频表 / 主题榜 / 配置面板）由纯函数与组件测试覆盖；
// 容器在 SSR 不跑 effect（无请求）。
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import TextAnalysis from "./TextAnalysis";

function renderPage(): string {
  return renderToString(<TextAnalysis />).replace(/<!--[^>]*-->/g, "");
}

describe("小说分析页骨架", () => {
  it("页头常驻模板 + 标题「小说分析」+ 口径说明（未加载时只有「纯本地统计」）", () => {
    const html = renderPage();
    expect(html).toContain("flex h-full min-h-0 flex-col");
    expect(html).toContain("flex min-h-0 flex-1 flex-col overflow-y-auto");
    expect(html).toContain("小说分析");
    expect(html).toContain("纯本地统计");
  });

  it("加载态 = Skeleton，不渲染空表", () => {
    const html = renderPage();
    expect(html).toContain("ant-skeleton");
    expect(html).not.toContain("<table");
  });

  it("四个 tab 恒渲染（配置末位）：空书 / 加载中也能进配置", () => {
    const html = renderPage();
    const labels = ["词云", "词频", "关键词", "配置"].map((label) => html.indexOf(label));
    for (const index of labels) expect(index).toBeGreaterThanOrEqual(0);
    // 顺序 = 渲染顺序（配置恒末位）
    expect(labels).toEqual([...labels].sort((a, b) => a - b));
  });
});
