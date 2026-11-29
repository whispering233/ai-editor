// 小说分析配置单测（口径：docs/design/80-text-analysis.md §5.2–5.3）
// 纯函数 + 注入的假 storage：不依赖 jsdom，也不碰真实 localStorage。

import { describe, expect, it } from "vitest";
import { ANALYSIS_DEFAULTS, ANALYSIS_LIMITS } from "@whispering233/ai-editor-shared";
import {
  ANALYSIS_DISPLAY_STORAGE_KEY,
  analysisBookStorageKey,
  defaultAnalysisBook,
  defaultAnalysisDisplay,
  loadAnalysisBook,
  loadAnalysisDisplay,
  normalizeWordList,
  resetAnalysisBook,
  resetAnalysisDisplay,
  sanitizeBook,
  sanitizeDisplay,
  saveAnalysisBook,
  saveAnalysisDisplay,
  toAnalysisRequestBody,
  type AnalysisStorage,
} from "./analysis-config";

function fakeStorage(seed: Record<string, string> = {}): AnalysisStorage & { data: Record<string, string> } {
  const data = { ...seed };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    },
  };
}

describe("sanitizeDisplay（缺省 / 夹逼 / 离散档）", () => {
  it("坏值一律回落缺省（null / 字符串 / 数组 / 空对象）", () => {
    const expected = defaultAnalysisDisplay();
    expect(sanitizeDisplay(null)).toEqual(expected);
    expect(sanitizeDisplay("nope")).toEqual(expected);
    expect(sanitizeDisplay([])).toEqual(expected);
    expect(sanitizeDisplay({})).toEqual(expected);
    expect(expected).toEqual(ANALYSIS_DEFAULTS.display);
  });

  it("连续值越界夹逼、非有限数回落", () => {
    expect(sanitizeDisplay({ words: 5 }).words).toBe(ANALYSIS_LIMITS.words.min);
    expect(sanitizeDisplay({ words: 9999 }).words).toBe(ANALYSIS_LIMITS.words.max);
    expect(sanitizeDisplay({ words: Number.NaN }).words).toBe(ANALYSIS_DEFAULTS.display.words);
    expect(sanitizeDisplay({ minFont: 1 }).minFont).toBe(ANALYSIS_LIMITS.minFont.min);
    expect(sanitizeDisplay({ minFont: 99 }).minFont).toBe(ANALYSIS_LIMITS.minFont.max);
  });

  it("画布高是离散档：取最近档（并列取较小档）", () => {
    const [first, second, third] = ANALYSIS_LIMITS.maxBox.options;
    expect(sanitizeDisplay({ maxBox: first }).maxBox).toBe(first);
    expect(sanitizeDisplay({ maxBox: 700 }).maxBox).toBe(second); // 700 → 640 更近
    expect(sanitizeDisplay({ maxBox: 9999 }).maxBox).toBe(third);
    expect(sanitizeDisplay({ maxBox: 0 }).maxBox).toBe(first);
  });

  it("maxFont 必须比 minFont 至少大 gap（越界就地抬高）", () => {
    const display = sanitizeDisplay({ minFont: 14, maxFont: 15 });
    expect(display.minFont).toBe(14);
    expect(display.maxFont).toBeGreaterThanOrEqual(14 + ANALYSIS_LIMITS.maxFont.gap);
  });
});

describe("词表归一与口径归一", () => {
  it("normalizeWordList：trim / 丢空 / 去重保序 / 丢超长 / 截断条数", () => {
    expect(normalizeWordList([" 忽然 ", "忽然", "", "   ", "缓缓"])).toEqual(["忽然", "缓缓"]);
    expect(normalizeWordList(["x".repeat(ANALYSIS_LIMITS.wordList.maxChars + 1)])).toEqual([]);
    const many = Array.from({ length: ANALYSIS_LIMITS.wordList.maxItems + 20 }, (_, index) => `词${index}`);
    expect(normalizeWordList(many)).toHaveLength(ANALYSIS_LIMITS.wordList.maxItems);
    expect(normalizeWordList("not-an-array")).toEqual([]);
  });

  it("sanitizeBook：三门槛夹逼 + 布尔回落缺省", () => {
    const book = sanitizeBook({ minDocFreq: 0, minDocRatio: 0.99, minCount: -5, entityExempt: "yes" });
    expect(book.minDocFreq).toBe(ANALYSIS_LIMITS.minDocFreq.min);
    expect(book.minDocRatio).toBe(ANALYSIS_LIMITS.minDocRatio.max);
    expect(book.minCount).toBe(ANALYSIS_LIMITS.minCount.min);
    expect(book.entityExempt).toBe(ANALYSIS_DEFAULTS.entityExempt);
  });

  it("同词同时在停用与保留表 → 保留词赢（从停用表剔除）", () => {
    const book = sanitizeBook({ stopwords: ["了解", "忽然"], keepWords: ["了解"] });
    expect(book.stopwords).toEqual(["忽然"]);
    expect(book.keepWords).toEqual(["了解"]);
  });

  it("toAnalysisRequestBody：键名 snake_case、四字段全量下发", () => {
    const body = toAnalysisRequestBody(defaultAnalysisBook());
    expect(Object.keys(body).sort()).toEqual(["entity_exempt", "keep_words", "keywords", "stopwords"]);
    expect(Object.keys(body.keywords).sort()).toEqual(["min_count", "min_doc_freq", "min_doc_ratio"]);
    expect(body.keywords).toEqual({
      min_doc_freq: ANALYSIS_DEFAULTS.keywords.minDocFreq,
      min_doc_ratio: ANALYSIS_DEFAULTS.keywords.minDocRatio,
      min_count: ANALYSIS_DEFAULTS.keywords.minCount,
    });
  });
});

describe("本机读写（注入 storage）", () => {
  it("显示参数存全局 key；坏 JSON 回落缺省", () => {
    const storage = fakeStorage();
    saveAnalysisDisplay({ ...defaultAnalysisDisplay(), words: 200 }, storage);
    expect(storage.data[ANALYSIS_DISPLAY_STORAGE_KEY]).toBeDefined();
    expect(loadAnalysisDisplay(storage).words).toBe(200);

    storage.data[ANALYSIS_DISPLAY_STORAGE_KEY] = "{bad json";
    expect(loadAnalysisDisplay(storage)).toEqual(defaultAnalysisDisplay());

    resetAnalysisDisplay(storage);
    expect(storage.data[ANALYSIS_DISPLAY_STORAGE_KEY]).toBeUndefined();
    expect(loadAnalysisDisplay(storage)).toEqual(defaultAnalysisDisplay());
  });

  it("口径参数按书隔离：换 projectId 不串味；无项目不落盘", () => {
    const storage = fakeStorage();
    saveAnalysisBook("proj-a", { ...defaultAnalysisBook(), minDocFreq: 50 }, storage);
    saveAnalysisBook("proj-b", { ...defaultAnalysisBook(), minDocFreq: 7 }, storage);
    expect(loadAnalysisBook("proj-a", storage).minDocFreq).toBe(50);
    expect(loadAnalysisBook("proj-b", storage).minDocFreq).toBe(7);
    expect(loadAnalysisBook(null, storage)).toEqual(defaultAnalysisBook());

    saveAnalysisBook(null, { ...defaultAnalysisBook(), minDocFreq: 99 }, storage);
    expect(Object.keys(storage.data)).toEqual([
      analysisBookStorageKey("proj-a"),
      analysisBookStorageKey("proj-b"),
    ].filter((key): key is string => key !== null));

    resetAnalysisBook("proj-a", storage);
    expect(loadAnalysisBook("proj-a", storage)).toEqual(defaultAnalysisBook());
    expect(loadAnalysisBook("proj-b", storage).minDocFreq).toBe(7);
  });

  it("storage 为 null（SSR / 隐私模式）时读写都不抛、读回落缺省", () => {
    expect(loadAnalysisDisplay(null)).toEqual(defaultAnalysisDisplay());
    expect(loadAnalysisBook("proj-a", null)).toEqual(defaultAnalysisBook());
    expect(() => saveAnalysisDisplay(defaultAnalysisDisplay(), null)).not.toThrow();
    expect(() => resetAnalysisBook("proj-a", null)).not.toThrow();
  });
});
