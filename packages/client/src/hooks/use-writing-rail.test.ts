// use-writing-rail 纯函数测试：默认值、localStorage 防御解析（坏 JSON / 非对象 / 数组 / width
// 缺失或非有限 → 整体回退默认）、宽度收敛、两档收起态仅严格 true。hook 本体依赖 window/localStorage
// （含拖拽/持久化副作用），node 环境不渲染（仓库无 jsdom，同 use-panels.test.ts 约定）。
import { describe, expect, it } from "vitest";
import {
  WRITING_CONTENT_MIN_WIDTH,
  WRITING_RAIL_DEFAULT_WIDTH,
  WRITING_RAIL_MAX_WIDTH,
  WRITING_RAIL_MIN_WIDTH,
  WRITING_RAIL_YIELD_HYSTERESIS,
  defaultWritingRailLayout,
  parseWritingRailLayout,
  resolveRailYield,
  writingRailMaxWidth,
} from "./use-writing-rail";

describe("defaultWritingRailLayout", () => {
  it("默认 240px、两档均未收起", () => {
    expect(defaultWritingRailLayout()).toEqual({
      width: WRITING_RAIL_DEFAULT_WIDTH,
      collapsed: false,
      detailCollapsed: false,
    });
  });
});

describe("parseWritingRailLayout（防御解析）", () => {
  it("null / 空串 → 默认", () => {
    expect(parseWritingRailLayout(null)).toEqual(defaultWritingRailLayout());
    expect(parseWritingRailLayout("")).toEqual(defaultWritingRailLayout());
  });

  it("非法 JSON / 非对象 / 数组 → 整体回退默认", () => {
    expect(parseWritingRailLayout("not-json")).toEqual(defaultWritingRailLayout());
    expect(parseWritingRailLayout("[]")).toEqual(defaultWritingRailLayout());
    expect(parseWritingRailLayout("null")).toEqual(defaultWritingRailLayout());
    expect(parseWritingRailLayout('"240"')).toEqual(defaultWritingRailLayout());
    expect(parseWritingRailLayout("{}")).toEqual(defaultWritingRailLayout());
  });

  it("width 缺失 / 非数值 / 非有限 → 整体回退默认", () => {
    expect(parseWritingRailLayout('{"collapsed":true}')).toEqual(defaultWritingRailLayout());
    expect(parseWritingRailLayout('{"width":"240","collapsed":true}')).toEqual(
      defaultWritingRailLayout(),
    );
    // JSON 无法表达 NaN/Infinity，用溢出成 Infinity 的字面量验证非有限分支
    expect(parseWritingRailLayout('{"width":1e999}')).toEqual(defaultWritingRailLayout());
  });

  it("越界宽度收敛到 [200, 480]", () => {
    expect(parseWritingRailLayout('{"width":120}').width).toBe(WRITING_RAIL_MIN_WIDTH);
    expect(parseWritingRailLayout('{"width":9999}').width).toBe(WRITING_RAIL_MAX_WIDTH);
    expect(parseWritingRailLayout('{"width":200.6}').width).toBe(201);
    expect(parseWritingRailLayout('{"width":333}').width).toBe(333);
  });

  it("收起态仅严格 true 生效", () => {
    expect(parseWritingRailLayout('{"width":240,"collapsed":true}').collapsed).toBe(true);
    expect(parseWritingRailLayout('{"width":240,"collapsed":"yes"}').collapsed).toBe(false);
    expect(parseWritingRailLayout('{"width":240,"collapsed":1}').collapsed).toBe(false);
    expect(parseWritingRailLayout('{"width":240}').collapsed).toBe(false);
  });

  it("右侧详情收起仅严格 true 生效（旧存储缺字段 = false）", () => {
    expect(
      parseWritingRailLayout('{"width":240,"detailCollapsed":true}').detailCollapsed,
    ).toBe(true);
    expect(
      parseWritingRailLayout('{"width":240,"detailCollapsed":"yes"}').detailCollapsed,
    ).toBe(false);
    expect(parseWritingRailLayout('{"width":240,"detailCollapsed":1}').detailCollapsed).toBe(
      false,
    );
    expect(parseWritingRailLayout('{"width":240,"collapsed":true}').detailCollapsed).toBe(false);
  });
});

describe("中栏内部保底（正文最小宽 / 动态上限 / 让位回差）", () => {
  it("正文最小宽由中栏保底派生（同一把尺子，不另起数字）", () => {
    expect(WRITING_CONTENT_MIN_WIDTH).toBe(320);
    expect(WRITING_RAIL_YIELD_HYSTERESIS).toBe(24);
  });

  it("writingRailMaxWidth：中栏宽 − 正文最小宽，收敛到 [200, 480]", () => {
    expect(writingRailMaxWidth(null)).toBe(WRITING_RAIL_MAX_WIDTH);
    expect(writingRailMaxWidth(1000)).toBe(WRITING_RAIL_MAX_WIDTH);
    expect(writingRailMaxWidth(600)).toBe(280); // 600 − 320
    expect(writingRailMaxWidth(400)).toBe(WRITING_RAIL_MIN_WIDTH); // 80 → 夹到下限
  });

  it("resolveRailYield：可用宽 < 320 让位；已让位要 ≥ 320 + 24 才恢复（回差锁存）", () => {
    const base = { railWidth: 240, detailCollapsed: false };
    // 未让位：356 − 6 = 350 ≥ 320 → 不让位
    expect(resolveRailYield({ ...base, middleWidth: 596, yielded: false })).toBe(false);
    // 560 − 240 − 6 = 314 < 320 → 让位
    expect(resolveRailYield({ ...base, middleWidth: 560, yielded: false })).toBe(true);
    // 已让位：330 < 344 → 保持让位（回差带内）
    expect(resolveRailYield({ ...base, middleWidth: 576, yielded: true })).toBe(true);
    // 已让位：350 ≥ 344 → 恢复
    expect(resolveRailYield({ ...base, middleWidth: 596, yielded: true })).toBe(false);
  });

  it("未测到中栏宽 / 详情列收起（rail 吸收全宽）→ 永不让位", () => {
    expect(resolveRailYield({ middleWidth: null, railWidth: 240, detailCollapsed: false, yielded: false })).toBe(false);
    expect(resolveRailYield({ middleWidth: 300, railWidth: 240, detailCollapsed: true, yielded: false })).toBe(false);
  });
});
