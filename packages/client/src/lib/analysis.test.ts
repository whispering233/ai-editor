// 小说分析客户端纯函数单测：筛选（搜索 + 类型）、覆盖率格式化（除零）、覆盖率详情。

import { describe, expect, it } from "vitest";
import { ANALYSIS_DEFAULTS, ANALYSIS_LIMITS, type TextAnalysisRes } from "@whispering233/ai-editor-shared";
import {
  coverageDetail,
  filterAnalysisWords,
  formatCoverage,
  selectCloudWords,
  wordCloudBoxHeight,
  wordCloudFontSize,
  WORD_CLOUD_MIN_BOX_PX,
  WORD_KIND_FILTER_OPTIONS,
  type AnalysisWord,
} from "./analysis";

const words: AnalysisWord[] = [
  { word: "沈停云", count: 12, chapters: 8, kind: "entity" },
  { word: "声音", count: 30, chapters: 9, kind: "plain" },
  { word: "骨笛", count: 5, chapters: 3, kind: "entity" },
];

describe("filterAnalysisWords", () => {
  it("类型筛选：全部 / 专有词 / 普通词", () => {
    expect(filterAnalysisWords(words, "", "all").map((w) => w.word)).toEqual(["沈停云", "声音", "骨笛"]);
    expect(filterAnalysisWords(words, "", "entity").map((w) => w.word)).toEqual(["沈停云", "骨笛"]);
    expect(filterAnalysisWords(words, "", "plain").map((w) => w.word)).toEqual(["声音"]);
  });

  it("搜索：子串匹配、去首尾空白、空串不过滤", () => {
    expect(filterAnalysisWords(words, " 停 ", "all").map((w) => w.word)).toEqual(["沈停云"]);
    expect(filterAnalysisWords(words, "云", "entity").map((w) => w.word)).toEqual(["沈停云"]);
    expect(filterAnalysisWords(words, "不存在", "all")).toEqual([]);
    expect(filterAnalysisWords(words, "   ", "all")).toHaveLength(3);
  });

  it("选项表与类型轴一致（顺序 = 渲染顺序）", () => {
    expect(WORD_KIND_FILTER_OPTIONS.map((option) => option.value)).toEqual(["all", "entity", "plain"]);
    expect(WORD_KIND_FILTER_OPTIONS.map((option) => option.label)).toEqual(["全部", "专有词", "普通词"]);
  });
});

describe("formatCoverage / coverageDetail", () => {
  it("百分比取整", () => {
    expect(formatCoverage(8, 10)).toBe("80%");
    expect(formatCoverage(1, 3)).toBe("33%");
    expect(formatCoverage(10, 10)).toBe("100%");
  });

  it("分母为 0 时回「—」，不出现 NaN / 0/0", () => {
    expect(formatCoverage(0, 0)).toBe("—");
    expect(formatCoverage(3, 0)).toBe("—");
    expect(coverageDetail(3, 0)).toBe("—");
  });

  it("详情文案给分母", () => {
    expect(coverageDetail(8, 10)).toBe("出现在 8 / 10 章");
  });
});

describe("响应类型消费面（编译期约束的运行时影子）", () => {
  it("summary.chapters 是覆盖率分母；词表条目带 kind", () => {
    const res: Pick<TextAnalysisRes, "summary"> = { summary: { chapters: 10, chars: 1000 } };
    expect(formatCoverage(words[0]!.chapters, res.summary.chapters)).toBe("80%");
    expect(words.every((word) => word.kind === "entity" || word.kind === "plain")).toBe(true);
  });
});

describe("词云字号映射 / 画布高度 / 候选切片", () => {
  const defaultMin = ANALYSIS_DEFAULTS.display.minFont;
  const defaultMax = ANALYSIS_DEFAULTS.display.maxFont;

  it("字号落在档位内，且按 sqrt 归一（最高 = 上限档、最低 = 下限档）", () => {
    expect(wordCloudFontSize({ count: 100, minCount: 1, maxCount: 100 })).toBe(defaultMax);
    expect(wordCloudFontSize({ count: 1, minCount: 1, maxCount: 100 })).toBe(defaultMin);
    const mid = wordCloudFontSize({ count: 50, minCount: 1, maxCount: 100 });
    expect(mid).toBeGreaterThan(defaultMin);
    expect(mid).toBeLessThan(defaultMax);
  });

  it("字号档可用配置覆盖", () => {
    expect(wordCloudFontSize({ count: 100, minCount: 1, maxCount: 100, minFont: 9, maxFont: 48 })).toBe(48);
    expect(wordCloudFontSize({ count: 1, minCount: 1, maxCount: 100, minFont: 9, maxFont: 48 })).toBe(9);
  });

  it("全等次数（max = min）→ 统一上限档，不产生 NaN / Infinity", () => {
    const size = wordCloudFontSize({ count: 7, minCount: 7, maxCount: 7 });
    expect(size).toBe(defaultMax);
    expect(Number.isFinite(size)).toBe(true);
  });

  it("画布高度 = clamp(MIN, 宽, 配置上限)（CSS clamp 参数序）", () => {
    expect(wordCloudBoxHeight(100)).toBe(WORD_CLOUD_MIN_BOX_PX);
    expect(wordCloudBoxHeight(320)).toBe(320);
    expect(wordCloudBoxHeight(2000)).toBe(ANALYSIS_DEFAULTS.display.maxBox);
    expect(wordCloudBoxHeight(2000, 800)).toBe(800); // 配置上限可覆盖
  });

  it("候选按配置条数切片（缺省 = 配置缺省值）", () => {
    const many = Array.from({ length: ANALYSIS_DEFAULTS.display.words + 5 }, (_, index) => ({
      word: `词${index}`,
      count: 1,
      chapters: 1,
      kind: "plain" as const,
    }));
    expect(selectCloudWords(many)).toHaveLength(ANALYSIS_DEFAULTS.display.words);
    expect(selectCloudWords(many, 30)).toHaveLength(30);
    expect(selectCloudWords(many, ANALYSIS_LIMITS.words.max)).toHaveLength(
      Math.min(many.length, ANALYSIS_LIMITS.words.max),
    );
    expect(selectCloudWords([])).toEqual([]);
  });
});
