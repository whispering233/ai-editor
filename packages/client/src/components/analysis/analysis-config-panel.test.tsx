// 配置 tab SSR 走查（仓内无 jsdom）：两区标题 / 归属说明 / 控件标签 / 缺省值 / 恢复默认入口。
// 交互（改动立即生效、重算防抖）由页面层与浏览器实测覆盖。
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ANALYSIS_DEFAULTS, ANALYSIS_LIMITS } from "@whispering233/ai-editor-shared";
import { defaultAnalysisBook, defaultAnalysisDisplay } from "@/lib/analysis-config";
import { AnalysisConfigPanel } from "./analysis-config-panel";

function renderPanel(recomputing = false): string {
  return renderToString(
    <AnalysisConfigPanel
      display={defaultAnalysisDisplay()}
      book={defaultAnalysisBook()}
      onDisplayChange={() => {}}
      onBookChange={() => {}}
      onResetDisplay={() => {}}
      onResetBook={() => {}}
      onResetAll={() => {}}
      recomputing={recomputing}
    />,
  ).replace(/<!--[^>]*-->/g, "");
}

describe("分析配置面板骨架", () => {
  it("两区 + 归属说明（全局 / 按书）都在，说明里不含设计侧词", () => {
    const html = renderPanel();
    expect(html).toContain("词云");
    expect(html).toContain("统计口径");
    expect(html).toContain("所有书共用一份");
    expect(html).toContain("按书保存");
    expect(html).not.toContain("token");
    expect(html).not.toContain("阈值");
  });

  it("控件标签齐全（候选数 / 字号 / 画布高 / 三门槛 / 豁免 / 两张词表）", () => {
    const html = renderPanel();
    for (const label of [
      "候选词数",
      "字号下限",
      "字号上限",
      "画布高度上限",
      "最小覆盖章数",
      "最小覆盖率（%）",
      "最小出现次数",
      "专有词豁免",
      "停用词",
      "保留词",
    ]) {
      expect(html, label).toContain(label);
    }
  });

  it("缺省值渲染为配置缺省（候选数 + 三门槛），三个恢复入口都在", () => {
    const html = renderPanel();
    expect(html).toContain(`value="${ANALYSIS_DEFAULTS.display.words}"`);
    expect(html).toContain(`value="${ANALYSIS_DEFAULTS.keywords.minDocFreq}"`);
    expect(html).toContain(`value="${Math.round(ANALYSIS_DEFAULTS.keywords.minDocRatio * 100)}"`);
    expect(html.match(/恢复默认/g)?.length ?? 0).toBeGreaterThanOrEqual(3); // 两区 + 全部
  });

  it("重算中给「正在重算…」，否则给「改完立即生效」", () => {
    expect(renderPanel(true)).toContain("正在重算…");
    expect(renderPanel(false)).toContain("改完立即生效");
  });

  it("画布高档位来自常量（不是写死的字面量）", () => {
    const html = renderPanel();
    for (const option of ANALYSIS_LIMITS.maxBox.options) {
      expect(html).toContain(`${option}px`);
    }
  });
});
