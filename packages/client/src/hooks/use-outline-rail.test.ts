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
  it.each([null, "", "not-json", "[]", "null", '"333"', "{}"])(
    "非法 / 空输入 %j → 默认",
    (raw) => {
      expect(parseOutlineRailLayout(raw)).toEqual(defaultOutlineRailLayout());
    },
  );

  it.each([
    ['{"collapsed":true}', { width: null, collapsed: true, detailCollapsed: false }],
    ['{"width":"333","collapsed":true}', { width: null, collapsed: true, detailCollapsed: false }],
    ['{"width":1e999}', { width: null, collapsed: false, detailCollapsed: false }],
    ['{"width":333,"collapsed":true}', { width: 333, collapsed: true, detailCollapsed: false }],
  ])("width 缺失 / 非数值 / 非有限：%s", (raw, expected) => {
    expect(parseOutlineRailLayout(raw)).toEqual(expected);
  });

  it("越界宽度收敛到 [280, 600]、小数取整", () => {
    expect(parseOutlineRailLayout('{"width":120}').width).toBe(OUTLINE_RAIL_MIN_WIDTH);
    expect(parseOutlineRailLayout('{"width":9999}').width).toBe(OUTLINE_RAIL_MAX_WIDTH);
    expect(parseOutlineRailLayout('{"width":280.6}').width).toBe(281);
    expect(parseOutlineRailLayout('{"width":333}').width).toBe(333);
  });

  it.each([
    ["collapsed", '{"width":333,"collapsed":true}', true],
    ["collapsed", '{"width":333,"collapsed":"yes"}', false],
    ["collapsed", '{"width":333,"collapsed":1}', false],
    ["collapsed", '{"width":333}', false],
    ["detailCollapsed", '{"width":333,"detailCollapsed":true}', true],
    ["detailCollapsed", '{"width":333,"detailCollapsed":"yes"}', false],
    ["detailCollapsed", '{"width":333,"detailCollapsed":1}', false],
    ["detailCollapsed", '{"width":333}', false],
  ] as const)("%s 仅严格 true 生效：%s", (field, raw, expected) => {
    expect(parseOutlineRailLayout(raw)[field]).toBe(expected);
  });
});
