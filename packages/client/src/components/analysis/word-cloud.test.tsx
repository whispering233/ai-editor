// 词云组件 SSR 走查（仓内无 jsdom）：容器不跑 effect ⇒ 只出空壳 + 披露行 + sr-only 等价列表。
// 布局与交互由浏览器实测覆盖（见任务卡「analysis-wordcloud」的验收条目）。

import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ANALYSIS_DEFAULTS } from "@whispering233/ai-editor-shared";
import type { AnalysisWord } from "@/lib/analysis";
import { WordCloud } from "./word-cloud";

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
