import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ANALYSIS_DEFAULTS, ANALYSIS_LIMITS } from "@whispering233/ai-editor-shared";
import type { AnalysisWord } from "@/lib/analysis";
import { WordCloud } from "./word-cloud";
import { defaultAnalysisBook, defaultAnalysisDisplay } from "@/lib/analysis-config";
import { AnalysisConfigPanel } from "./analysis-config-panel";

const options = { ...ANALYSIS_DEFAULTS.display };

const words: AnalysisWord[] = [
  { word: "沈停云", count: 12, chapters: 8, kind: "entity" },
  { word: "声音", count: 5, chapters: 3, kind: "plain" },
];

function renderCloud(list: readonly AnalysisWord[] = words): string {
  return renderToString(<WordCloud words={list} options={options} onSelectWord={() => {}} />).replace(/<!--[^>]*-->/g, "");
}

describe("词云组件骨架", () => {
  it("卡标题 + 披露行（已展示 0 / 候选数）+ 空 svg（effect 未跑）", () => {
    const html = renderCloud();
    expect(html).toContain("词云");
    expect(html).toContain("已展示 0 / 共 2 个候选词");
    expect(html).toContain("<svg");
    expect(html).not.toContain("<text");
  });

  it("sr-only 列表给读屏等价文本（词 + 次数），不依赖布局是否成功", () => {
    const html = renderCloud();
    expect(html).toContain("sr-only");
    expect(html).toContain("沈停云：出现 12 次");
    expect(html).toContain("声音：出现 5 次");
  });

  it("候选按配置条数切片（缺省 = 配置缺省值）", () => {
    const many: AnalysisWord[] = Array.from({ length: ANALYSIS_DEFAULTS.display.words + 1 }, (_, index) => ({
      word: `词${index}`,
      count: 1000 - index,
      chapters: 1,
      kind: "plain" as const,
    }));
    const html = renderCloud(many);
    expect(html).toContain(`已展示 0 / 共 ${ANALYSIS_DEFAULTS.display.words} 个候选词`);
  });
});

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
    expect(html.match(/恢复默认/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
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
