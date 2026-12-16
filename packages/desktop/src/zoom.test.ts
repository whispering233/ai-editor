import { describe, expect, it } from "vitest";
import { ZOOM_EPSILON, ZOOM_FACTORS, isZoomFactor, nextZoomFactor, zoomKeyIntent, zoomPercent, zoomStateFrom } from "./zoom.js";

describe("ZOOM_FACTORS", () => {
  it("与 50-desktop.md §4.1 的档位表逐项同值（80/90/100/110/125/150/175/200 %）", () => {
    expect(ZOOM_FACTORS).toEqual([0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]);
    expect(ZOOM_FACTORS.map(zoomPercent)).toEqual([80, 90, 100, 110, 125, 150, 175, 200]);
  });

  it("严格升序（nextZoomFactor 的「严格跨档」依赖这一点）", () => {
    const sorted = [...ZOOM_FACTORS].sort((a, b) => a - b);
    expect([...ZOOM_FACTORS]).toEqual(sorted);
  });

  it("ZOOM_EPSILON 与 Chromium page_zoom 同值", () => {
    expect(ZOOM_EPSILON).toBe(0.001);
  });
});

describe("isZoomFactor", () => {
  it("接受阶梯上的每个档位", () => {
    for (const factor of ZOOM_FACTORS) expect(isZoomFactor(factor)).toBe(true);
  });

  it("接受 getZoomFactor() 读回的 1.0999999999999999（浮点反算，容差内即 1.1）", () => {
    expect(isZoomFactor(1.0999999999999999)).toBe(true);
    expect(isZoomFactor(0.7999999999999999)).toBe(true);
    expect(nextZoomFactor(1.0999999999999999, 1)).toBe(1.25);
  });

  it("拒绝非数值 / NaN / Infinity", () => {
    expect(isZoomFactor("1.25")).toBe(false);
    expect(isZoomFactor(null)).toBe(false);
    expect(isZoomFactor(undefined)).toBe(false);
    expect(isZoomFactor(Number.NaN)).toBe(false);
    expect(isZoomFactor(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isZoomFactor(Number.NEGATIVE_INFINITY)).toBe(false);
    expect(isZoomFactor({ factor: 1 })).toBe(false);
  });

  it("拒绝不在阶梯上的数值（含容差外的近邻）", () => {
    expect(isZoomFactor(0.83)).toBe(false);
    expect(isZoomFactor(1.2)).toBe(false);
    expect(isZoomFactor(1.37)).toBe(false);
    expect(isZoomFactor(1.202)).toBe(false);
    expect(isZoomFactor(0.5)).toBe(false);
    expect(isZoomFactor(2.5)).toBe(false);
  });
});

describe("nextZoomFactor", () => {
  it.each<[string, Array<[number, 1 | -1, number]>]>([
    ["沿阶梯逐档上/下走", [[0.8, 1, 0.9], [1, 1, 1.1], [1.1, 1, 1.25], [1.75, 1, 2], [2, -1, 1.75], [1.25, -1, 1.1], [1, -1, 0.9]]],
    ["两端夹住（端点值不变 ⇒ 调用方据此不写盘、菜单项置灰）", [[2, 1, 2], [0.8, -1, 0.8]]],
    ["当前值不在阶梯上时按位置就近跨：1.37 放大 → 1.5、缩小 → 1.25", [[1.37, 1, 1.5], [1.37, -1, 1.25]]],
    ["阶梯外的端点外侧同样夹住", [[3, 1, 2], [0.5, -1, 0.8]]],
  ])("%s", (_title, cases) => {
    for (const [factor, direction, expected] of cases) expect(nextZoomFactor(factor, direction)).toBe(expected);
  });
});

describe("zoomPercent", () => {
  it("因子取整成百分比（1.0999999999999999 × 100 = 110.00000000000001 也必须是 110）", () => {
    expect(zoomPercent(0.8)).toBe(80);
    expect(zoomPercent(1)).toBe(100);
    expect(zoomPercent(1.1)).toBe(110);
    expect(zoomPercent(1.0999999999999999)).toBe(110);
    expect(zoomPercent(1.25)).toBe(125);
    expect(zoomPercent(1.75)).toBe(175);
    expect(zoomPercent(2)).toBe(200);
  });
});

function keyInput(overrides: Partial<Parameters<typeof zoomKeyIntent>[0]>): Parameters<typeof zoomKeyIntent>[0] {
  return { type: "keyDown", key: "", code: "", control: false, meta: false, alt: false, ...overrides };
}

type ZoomKeyCase = [Partial<Parameters<typeof zoomKeyIntent>[0]>, ReturnType<typeof zoomKeyIntent>];

describe("zoomKeyIntent", () => {
  it.each<[string, ZoomKeyCase[]]>([
    ["主键盘 = / + / - / 0", [[{ key: "=", code: "Equal", control: true }, "in"], [{ key: "+", code: "Equal", control: true }, "in"], [{ key: "-", code: "Minus", control: true }, "out"], [{ key: "0", code: "Digit0", control: true }, "reset"]]],
    ["小键盘按 code 兜住（NumLock 关闭时 key 会变成 Insert / End / ArrowDown）", [[{ key: "+", code: "NumpadAdd", control: true }, "in"], [{ key: "-", code: "NumpadSubtract", control: true }, "out"], [{ key: "0", code: "Numpad0", control: true }, "reset"], [{ key: "Insert", code: "Numpad0", control: true }, "reset"], [{ key: "End", code: "NumpadSubtract", control: true }, "out"]]],
    ["没有 Ctrl / Meta 时一律不吃（不是缩放键）", [[{ key: "=", code: "Equal" }, null], [{ key: "-", code: "Minus" }, null], [{ key: "0", code: "Digit0" }, null]]],
    ["只有 Meta（macOS 的 Cmd）同样有效", [[{ key: "=", code: "Equal", meta: true }, "in"], [{ key: "-", code: "Minus", meta: true }, "out"], [{ key: "0", code: "Digit0", meta: true }, "reset"]]],
    ["Alt / AltGr（Windows 上报 Ctrl+Alt）组合一律不动（否则部分布局打不出 + ）", [[{ key: "+", code: "Equal", control: true, alt: true }, null], [{ key: "-", code: "Minus", control: true, alt: true }, null], [{ key: "0", code: "Digit0", control: true, alt: true }, null], [{ key: "=", code: "Equal", meta: true, alt: true }, null]]],
    ["只有 keyDown 才算（keyUp / char 不重复计数）", [[{ type: "keyUp", key: "=", code: "Equal", control: true }, null], [{ type: "char", key: "=", code: "Equal", control: true }, null], [{ type: "rawKeyDown", key: "=", code: "Equal", control: true }, null]]],
    ["其它按键不吃（Ctrl+C 等必须照常传到渲染层）", [[{ key: "c", code: "KeyC", control: true }, null], [{ key: "?", code: "Slash", control: true }, null]]],
  ])("%s", (_title, cases) => {
    for (const [overrides, expected] of cases) expect(zoomKeyIntent(keyInput(overrides))).toBe(expected);
  });
});

describe("zoomStateFrom", () => {
  it("100%：既不到端点也不可重置（atDefault = true 才是「恢复 100%」置灰的依据）", () => {
    expect(zoomStateFrom(1)).toEqual({ percent: 100, atMin: false, atMax: false, atDefault: true });
  });

  it("两端端点从档位表派生（不在断言里另写 80 / 200）", () => {
    expect(zoomStateFrom(ZOOM_FACTORS[0])).toEqual({ percent: 80, atMin: true, atMax: false, atDefault: false });
    expect(zoomStateFrom(ZOOM_FACTORS[ZOOM_FACTORS.length - 1])).toEqual({
      percent: 200,
      atMin: false,
      atMax: true,
      atDefault: false,
    });
  });

  it("中间档三个端点都 false", () => {
    expect(zoomStateFrom(1.25)).toEqual({ percent: 125, atMin: false, atMax: false, atDefault: false });
  });

  it("浮点反算值按容差归位（1.0999999999999999 不因严格相等而丢掉端点判定）", () => {
    expect(zoomStateFrom(1.0999999999999999).percent).toBe(110);
    expect(zoomStateFrom(0.7999999999999999).atMin).toBe(true);
    expect(zoomStateFrom(1.0000000001).atDefault).toBe(true);
  });
});
