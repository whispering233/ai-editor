// use-deduction-rail 纯函数测试（同 use-outline-rail.test.ts 约定）：默认值、localStorage 防御解析
// （坏 JSON / 非对象 / 数组 / width 缺失或非有限 → 只丢宽度保留收起态）、宽度收敛、收起态仅严格 true。
// hook 本体依赖 window/localStorage + 拖拽副作用，node 环境不渲染（仓库无 jsdom）。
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
  it("null / 空串 → 默认", () => {
    expect(parseDeductionRailLayout(null)).toEqual(defaultDeductionRailLayout());
    expect(parseDeductionRailLayout("")).toEqual(defaultDeductionRailLayout());
  });

  it("非法 JSON / 非对象 / 数组 → 整体回退默认", () => {
    expect(parseDeductionRailLayout("not-json")).toEqual(defaultDeductionRailLayout());
    expect(parseDeductionRailLayout("[]")).toEqual(defaultDeductionRailLayout());
    expect(parseDeductionRailLayout("null")).toEqual(defaultDeductionRailLayout());
    expect(parseDeductionRailLayout('"333"')).toEqual(defaultDeductionRailLayout());
    expect(parseDeductionRailLayout("{}")).toEqual(defaultDeductionRailLayout());
  });

  it("width 缺失 / 非数值 / 非有限 → 只回到默认宽度，收起态照旧生效", () => {
    expect(parseDeductionRailLayout('{"collapsed":true}')).toEqual({
      width: null,
      collapsed: true,
    });
    expect(parseDeductionRailLayout('{"width":"333","collapsed":true}')).toEqual({
      width: null,
      collapsed: true,
    });
    // JSON 无法表达 NaN/Infinity，用溢出成 Infinity 的字面量验证非有限分支
    expect(parseDeductionRailLayout('{"width":1e999}')).toEqual({
      width: null,
      collapsed: false,
    });
  });

  it("越界宽度收敛到 [240, 480]、小数取整", () => {
    expect(parseDeductionRailLayout('{"width":100}').width).toBe(DEDUCTION_RAIL_MIN_WIDTH);
    expect(parseDeductionRailLayout('{"width":9999}').width).toBe(DEDUCTION_RAIL_MAX_WIDTH);
    expect(parseDeductionRailLayout('{"width":300.6}').width).toBe(301);
    expect(parseDeductionRailLayout('{"width":333}').width).toBe(333);
  });

  it("收起态仅严格 true 生效", () => {
    expect(parseDeductionRailLayout('{"width":333,"collapsed":true}').collapsed).toBe(true);
    expect(parseDeductionRailLayout('{"width":333,"collapsed":"yes"}').collapsed).toBe(false);
    expect(parseDeductionRailLayout('{"width":333,"collapsed":1}').collapsed).toBe(false);
    expect(parseDeductionRailLayout('{"width":333}').collapsed).toBe(false);
  });
});