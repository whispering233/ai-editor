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
  it("null / 空串 → 默认", () => {
    expect(parseSettingRailLayout(null)).toEqual(defaultSettingRailLayout());
    expect(parseSettingRailLayout("")).toEqual(defaultSettingRailLayout());
  });

  it("坏 JSON → 整体回退默认", () => {
    expect(parseSettingRailLayout("not-json")).toEqual(defaultSettingRailLayout());
    expect(parseSettingRailLayout("{")).toEqual(defaultSettingRailLayout());
  });

  it("非对象 / 数组 → 整体回退默认", () => {
    expect(parseSettingRailLayout("[]")).toEqual(defaultSettingRailLayout());
    expect(parseSettingRailLayout("null")).toEqual(defaultSettingRailLayout());
    expect(parseSettingRailLayout("42")).toEqual(defaultSettingRailLayout());
    expect(parseSettingRailLayout("true")).toEqual(defaultSettingRailLayout());
    expect(parseSettingRailLayout('"333"')).toEqual(defaultSettingRailLayout());
  });

  it("width 缺失 / 非数值 / 非有限 → 只回到默认宽度，两档收起态照旧生效", () => {
    expect(parseSettingRailLayout('{"collapsed":true,"detailCollapsed":true}')).toEqual({
      width: null,
      collapsed: true,
      detailCollapsed: true,
    });
    expect(parseSettingRailLayout('{"width":"333","collapsed":true}')).toEqual({
      width: null,
      collapsed: true,
      detailCollapsed: false,
    });
    expect(parseSettingRailLayout('{"width":null}')).toEqual(defaultSettingRailLayout());
    expect(parseSettingRailLayout('{"width":1e999}')).toEqual(defaultSettingRailLayout());
  });

  it("越界宽度收敛到 [280, 720]、小数取整", () => {
    expect(parseSettingRailLayout('{"width":120}').width).toBe(SETTING_RAIL_MIN);
    expect(parseSettingRailLayout('{"width":9999}').width).toBe(SETTING_RAIL_MAX);
    expect(parseSettingRailLayout('{"width":280.6}').width).toBe(281);
    expect(parseSettingRailLayout('{"width":333}').width).toBe(333);
  });

  it("两档收起态仅严格 true 生效", () => {
    expect(
      parseSettingRailLayout('{"collapsed":true,"detailCollapsed":true}'),
    ).toMatchObject({ collapsed: true, detailCollapsed: true });
    expect(
      parseSettingRailLayout('{"collapsed":"yes","detailCollapsed":"yes"}'),
    ).toMatchObject({ collapsed: false, detailCollapsed: false });
    expect(
      parseSettingRailLayout('{"collapsed":1,"detailCollapsed":0}'),
    ).toMatchObject({ collapsed: false, detailCollapsed: false });
    expect(parseSettingRailLayout('{"width":333}')).toMatchObject({
      collapsed: false,
      detailCollapsed: false,
    });
  });
});
