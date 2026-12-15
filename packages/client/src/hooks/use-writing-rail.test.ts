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
  it.each([
    null,
    "",
    "not-json",
    "[]",
    "null",
    '"240"',
    "{}",
    '{"collapsed":true}',
    '{"width":"240","collapsed":true}',
    '{"width":1e999}',
  ])("非法 / 缺宽输入 %s → 默认", (raw) => {
    expect(parseWritingRailLayout(raw)).toEqual(defaultWritingRailLayout());
  });

  it("越界宽度收敛到 [200, 480]", () => {
    expect(parseWritingRailLayout('{"width":120}').width).toBe(WRITING_RAIL_MIN_WIDTH);
    expect(parseWritingRailLayout('{"width":9999}').width).toBe(WRITING_RAIL_MAX_WIDTH);
    expect(parseWritingRailLayout('{"width":200.6}').width).toBe(201);
    expect(parseWritingRailLayout('{"width":333}').width).toBe(333);
  });

  it.each([
    ['{"width":240,"collapsed":true}', true, false],
    ['{"width":240,"collapsed":"yes"}', false, false],
    ['{"width":240,"collapsed":1}', false, false],
    ['{"width":240}', false, false],
    ['{"width":240,"detailCollapsed":true}', false, true],
    ['{"width":240,"detailCollapsed":"yes"}', false, false],
    ['{"width":240,"detailCollapsed":1}', false, false],
  ])("收起态仅严格 true 生效（旧存储缺字段 = false）：%s", (raw, collapsed, detailCollapsed) => {
    const parsed = parseWritingRailLayout(raw);
    expect(parsed.collapsed).toBe(collapsed);
    expect(parsed.detailCollapsed).toBe(detailCollapsed);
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
    expect(writingRailMaxWidth(600)).toBe(280);
    expect(writingRailMaxWidth(400)).toBe(WRITING_RAIL_MIN_WIDTH);
  });

  it("resolveRailYield：可用宽 < 320 让位；已让位要 ≥ 320 + 24 才恢复（回差锁存）", () => {
    const base = { railWidth: 240, detailCollapsed: false };
    expect(resolveRailYield({ ...base, middleWidth: 596, yielded: false })).toBe(false);
    expect(resolveRailYield({ ...base, middleWidth: 560, yielded: false })).toBe(true);
    expect(resolveRailYield({ ...base, middleWidth: 576, yielded: true })).toBe(true);
    expect(resolveRailYield({ ...base, middleWidth: 596, yielded: true })).toBe(false);
  });

  it("未测到中栏宽 / 详情列收起（rail 吸收全宽）→ 永不让位", () => {
    expect(resolveRailYield({ middleWidth: null, railWidth: 240, detailCollapsed: false, yielded: false })).toBe(false);
    expect(resolveRailYield({ middleWidth: 300, railWidth: 240, detailCollapsed: true, yielded: false })).toBe(false);
  });
});
