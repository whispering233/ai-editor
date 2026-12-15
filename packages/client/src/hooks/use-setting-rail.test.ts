import { describe, expect, it } from "vitest";
import {
  SETTING_RAIL_KEY,
  SETTING_RAIL_MAX,
  SETTING_RAIL_MIN,
  defaultSettingRailLayout,
  parseSettingRailLayout,
} from "./use-setting-rail";

describe("setting rail 常量", () => {
  it("localStorage key 与拖拽区间为契约值", () => {
    expect(SETTING_RAIL_KEY).toBe("ai-editor:setting-rail");
    expect(SETTING_RAIL_MIN).toBe(280);
    expect(SETTING_RAIL_MAX).toBe(720);
  });
});

describe("defaultSettingRailLayout", () => {
  it("默认不写像素宽度（用 CSS 的 max(320px, 中栏 1/2)）、两档都展开", () => {
    expect(defaultSettingRailLayout()).toEqual({
      width: null,
      collapsed: false,
      detailCollapsed: false,
    });
  });
});

describe("parseSettingRailLayout（防御解析）", () => {
  it.each([null, "", "not-json", "{", "[]", "null", "42", "true", '"333"'])(
    "非法 / 空输入 %j → 默认",
    (raw) => {
      expect(parseSettingRailLayout(raw)).toEqual(defaultSettingRailLayout());
    },
  );

  it.each([
    ['{"collapsed":true,"detailCollapsed":true}', { width: null, collapsed: true, detailCollapsed: true }],
    ['{"width":"333","collapsed":true}', { width: null, collapsed: true, detailCollapsed: false }],
    ['{"width":null}', { width: null, collapsed: false, detailCollapsed: false }],
    ['{"width":1e999}', { width: null, collapsed: false, detailCollapsed: false }],
  ])("width 缺失 / 非数值 / 非有限：%s", (raw, expected) => {
    expect(parseSettingRailLayout(raw)).toEqual(expected);
  });

  it("越界宽度收敛到 [280, 720]、小数取整", () => {
    expect(parseSettingRailLayout('{"width":120}').width).toBe(SETTING_RAIL_MIN);
    expect(parseSettingRailLayout('{"width":9999}').width).toBe(SETTING_RAIL_MAX);
    expect(parseSettingRailLayout('{"width":280.6}').width).toBe(281);
    expect(parseSettingRailLayout('{"width":333}').width).toBe(333);
  });

  it.each([
    ['{"collapsed":true,"detailCollapsed":true}', { collapsed: true, detailCollapsed: true }],
    ['{"collapsed":"yes","detailCollapsed":"yes"}', { collapsed: false, detailCollapsed: false }],
    ['{"collapsed":1,"detailCollapsed":0}', { collapsed: false, detailCollapsed: false }],
    ['{"width":333}', { collapsed: false, detailCollapsed: false }],
  ])("两档收起态仅严格 true 生效：%s", (raw, expected) => {
    expect(parseSettingRailLayout(raw)).toMatchObject(expected);
  });
});
