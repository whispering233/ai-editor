import { describe, expect, it } from "vitest";
import {
  DEDUCTION_RAIL_MAX_WIDTH,
  DEDUCTION_RAIL_MIN_WIDTH,
  DEDUCTION_RAIL_STORAGE_KEY,
  defaultDeductionRailLayout,
  parseDeductionRailLayout,
} from "./use-deduction-rail";

describe("defaultDeductionRailLayout", () => {
  it("默认不写像素宽度（用 max(280px, 中栏 1/3) 的 CSS 值）、收起态关", () => {
    expect(defaultDeductionRailLayout()).toEqual({ width: null, collapsed: false });
  });

  it("持久化 key 是唯一字面量（DESIGN.md `deduction-page`「宽度与收起」）", () => {
    expect(DEDUCTION_RAIL_STORAGE_KEY).toBe("ai-editor:deduction-rail");
  });
});

describe("parseDeductionRailLayout（防御解析）", () => {
  it.each([null, "", "not-json", "[]", "null", '"333"', "{}"])(
    "非法 / 空输入 %j → 默认",
    (raw) => {
      expect(parseDeductionRailLayout(raw)).toEqual(defaultDeductionRailLayout());
    },
  );

  it.each([
    ['{"collapsed":true}', { width: null, collapsed: true }],
    ['{"width":"333","collapsed":true}', { width: null, collapsed: true }],
    ['{"width":1e999}', { width: null, collapsed: false }],
  ])("width 缺失 / 非数值 / 非有限：%s", (raw, expected) => {
    expect(parseDeductionRailLayout(raw)).toEqual(expected);
  });

  it("越界宽度收敛到 [240, 480]、小数取整", () => {
    expect(parseDeductionRailLayout('{"width":100}').width).toBe(DEDUCTION_RAIL_MIN_WIDTH);
    expect(parseDeductionRailLayout('{"width":9999}').width).toBe(DEDUCTION_RAIL_MAX_WIDTH);
    expect(parseDeductionRailLayout('{"width":300.6}').width).toBe(301);
    expect(parseDeductionRailLayout('{"width":333}').width).toBe(333);
  });

  it.each([
    ['{"width":333,"collapsed":true}', true],
    ['{"width":333,"collapsed":"yes"}', false],
    ['{"width":333,"collapsed":1}', false],
    ['{"width":333}', false],
  ])("收起态仅严格 true 生效：%s", (raw, expected) => {
    expect(parseDeductionRailLayout(raw).collapsed).toBe(expected);
  });
});
