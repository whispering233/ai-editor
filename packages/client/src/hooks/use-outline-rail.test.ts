import { describe, expect, it } from "vitest";
import {
  OUTLINE_RAIL_MAX_WIDTH,
  OUTLINE_RAIL_MIN_WIDTH,
  defaultOutlineRailLayout,
  parseOutlineRailLayout,
} from "./use-outline-rail";

describe("defaultOutlineRailLayout", () => {
  it("默认不写像素宽度（用 max(320px, 中栏 1/3) 的 CSS 值）、两档收起态都关", () => {
    expect(defaultOutlineRailLayout()).toEqual({
      width: null,
      collapsed: false,
      detailCollapsed: false,
    });
  });
});

describe("parseOutlineRailLayout（防御解析）", () => {
  it("null / 空串 → 默认", () => {
    expect(parseOutlineRailLayout(null)).toEqual(defaultOutlineRailLayout());
    expect(parseOutlineRailLayout("")).toEqual(defaultOutlineRailLayout());
  });

  it("非法 JSON / 非对象 / 数组 → 整体回退默认", () => {
    expect(parseOutlineRailLayout("not-json")).toEqual(defaultOutlineRailLayout());
    expect(parseOutlineRailLayout("[]")).toEqual(defaultOutlineRailLayout());
    expect(parseOutlineRailLayout("null")).toEqual(defaultOutlineRailLayout());
    expect(parseOutlineRailLayout('"333"')).toEqual(defaultOutlineRailLayout());
    expect(parseOutlineRailLayout("{}")).toEqual(defaultOutlineRailLayout());
  });

  it("width 缺失 / 非数值 / 非有限 → 只回到默认宽度，两档收起态照旧生效", () => {
    expect(parseOutlineRailLayout('{"collapsed":true}')).toEqual({
      width: null,
      collapsed: true,
      detailCollapsed: false,
    });
    expect(parseOutlineRailLayout('{"width":"333","collapsed":true}')).toEqual({
      width: null,
      collapsed: true,
      detailCollapsed: false,
    });
    expect(parseOutlineRailLayout('{"width":1e999}')).toEqual({
      width: null,
      collapsed: false,
      detailCollapsed: false,
    });
    expect(parseOutlineRailLayout('{"width":333,"collapsed":true}')).toEqual({
      width: 333,
      collapsed: true,
      detailCollapsed: false,
    });
  });

  it("越界宽度收敛到 [280, 600]、小数取整", () => {
    expect(parseOutlineRailLayout('{"width":120}').width).toBe(OUTLINE_RAIL_MIN_WIDTH);
    expect(parseOutlineRailLayout('{"width":9999}').width).toBe(OUTLINE_RAIL_MAX_WIDTH);
    expect(parseOutlineRailLayout('{"width":280.6}').width).toBe(281);
    expect(parseOutlineRailLayout('{"width":333}').width).toBe(333);
  });

  it("收起态仅严格 true 生效", () => {
    expect(parseOutlineRailLayout('{"width":333,"collapsed":true}').collapsed).toBe(true);
    expect(parseOutlineRailLayout('{"width":333,"collapsed":"yes"}').collapsed).toBe(false);
    expect(parseOutlineRailLayout('{"width":333,"collapsed":1}').collapsed).toBe(false);
    expect(parseOutlineRailLayout('{"width":333}').collapsed).toBe(false);
  });

  it("右侧详情收起态仅严格 true 生效（缺字段 / 非布尔 = 展开）", () => {
    expect(parseOutlineRailLayout('{"width":333,"detailCollapsed":true}').detailCollapsed).toBe(
      true,
    );
    expect(parseOutlineRailLayout('{"width":333,"detailCollapsed":"yes"}').detailCollapsed).toBe(
      false,
    );
    expect(parseOutlineRailLayout('{"width":333,"detailCollapsed":1}').detailCollapsed).toBe(false);
    expect(parseOutlineRailLayout('{"width":333}').detailCollapsed).toBe(false);
  });
});
