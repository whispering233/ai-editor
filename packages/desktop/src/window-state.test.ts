// 窗口几何纯函数单测（`docs/design/50-desktop.md` §4.3）：喂假显示器，不需要 Electron 运行时。
import { describe, expect, it } from "vitest";
import {
  DEFAULT_WINDOW_SIZE,
  WINDOW_GRAB_MIN,
  WINDOW_MIN_SIZE,
  WINDOW_STATE_DEBOUNCE_MS,
  parseWindowState,
  resolveWindowBounds,
  windowStateEqual,
  type ScreenArea,
  type WindowRect,
  type WindowState,
} from "./window-state.js";

/** 1920×1080 屏的可用区（扣掉 40px 任务栏） */
const FULL_HD: WindowRect = { x: 0, y: 0, width: 1920, height: 1040 };
/** 右侧第二块屏 */
const RIGHT: WindowRect = { x: 1920, y: 0, width: 1920, height: 1040 };
/** 左侧第二块屏（多屏坐标为负，是正常情况） */
const LEFT: WindowRect = { x: -1920, y: 0, width: 1920, height: 1040 };
/** 800×600 的小屏：比最小尺寸还窄 */
const SMALL: WindowRect = { x: 0, y: 0, width: 800, height: 600 };

const screen = (workArea: WindowRect, primary = false): ScreenArea => ({ workArea, primary });

function state(partial: Partial<WindowState> = {}): WindowState {
  return { x: 100, y: 100, width: 1200, height: 800, maximized: false, ...partial };
}

describe("契约数值（改值必须同步 50-desktop.md §4.3 与本文件的字面值断言）", () => {
  it("默认尺寸 / 最小尺寸 / 可抓阈值 / 防抖", () => {
    expect(DEFAULT_WINDOW_SIZE).toEqual({ width: 1280, height: 860 });
    expect(WINDOW_MIN_SIZE).toEqual({ width: 960, height: 640 });
    expect(WINDOW_GRAB_MIN).toEqual({ width: 160, height: 120 });
    expect(WINDOW_STATE_DEBOUNCE_MS).toBe(600);
  });
});

describe("parseWindowState（宽容解析：坏值只丢这一项）", () => {
  it("完整几何原样读回；maximized 缺失或非布尔 → false", () => {
    expect(parseWindowState({ x: 10, y: 20, width: 1200, height: 800, maximized: true })).toEqual({
      x: 10,
      y: 20,
      width: 1200,
      height: 800,
      maximized: true,
    });
    expect(parseWindowState({ x: 10, y: 20, width: 1200, height: 800 })).toEqual({
      x: 10,
      y: 20,
      width: 1200,
      height: 800,
      maximized: false,
    });
    expect(parseWindowState({ x: 0, y: 0, width: 800, height: 600, maximized: "yes" })?.maximized).toBe(false);
  });

  it("小数坐标取整（Electron 不喜欢非整数坐标）", () => {
    expect(parseWindowState({ x: 10.4, y: -20.6, width: 1200.5, height: 800.4 })).toEqual({
      x: 10,
      y: -21,
      width: 1201,
      height: 800,
      maximized: false,
    });
  });

  it("未知键忽略", () => {
    expect(parseWindowState({ x: 0, y: 0, width: 800, height: 600, future: 1 })).toEqual({
      x: 0,
      y: 0,
      width: 800,
      height: 600,
      maximized: false,
    });
  });

  it("缺字段 / NaN / Infinity / 字符串 / 宽高取整后 ≤ 0 / 非对象 → null", () => {
    expect(parseWindowState({ y: 1, width: 800, height: 600 })).toBeNull();
    expect(parseWindowState({ x: 0, y: 0, width: Number.NaN, height: 600 })).toBeNull();
    expect(parseWindowState({ x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 600 })).toBeNull();
    expect(parseWindowState({ x: "0", y: 0, width: 800, height: 600 })).toBeNull();
    expect(parseWindowState({ x: 0, y: 0, width: 0, height: 600 })).toBeNull();
    expect(parseWindowState({ x: 0, y: 0, width: 800, height: -1 })).toBeNull();
    expect(parseWindowState({ x: 0, y: 0, width: 0.4, height: 600 })).toBeNull();
    expect(parseWindowState(null)).toBeNull();
    expect(parseWindowState("window")).toBeNull();
    expect(parseWindowState(undefined)).toBeNull();
  });
});

describe("windowStateEqual（落盘前「值未变则跳过」的判据）", () => {
  it("逐字段相等才算相等", () => {
    expect(windowStateEqual(state(), state())).toBe(true);
    expect(windowStateEqual(state(), state({ x: 101 }))).toBe(false);
    expect(windowStateEqual(state(), state({ maximized: true }))).toBe(false);
    expect(windowStateEqual(null, null)).toBe(true);
    expect(windowStateEqual(state(), null)).toBe(false);
  });
});

describe("resolveWindowBounds（越界兜底三分支）", () => {
  it("没有存储值 → 默认尺寸居中主屏", () => {
    expect(resolveWindowBounds(null, [screen(FULL_HD, true), screen(RIGHT)])).toEqual({
      bounds: { x: 320, y: 90, width: 1280, height: 860 },
      maximized: false,
    });
  });

  it("屏比默认尺寸还小 → 夹到屏（居中退化成贴左上）", () => {
    expect(resolveWindowBounds(null, [screen(SMALL, true)]).bounds).toEqual({ x: 0, y: 0, width: 800, height: 600 });
  });

  it("没有显示器数据时给防御性默认值（Electron 不会走到，纯函数不抛）", () => {
    expect(resolveWindowBounds(null, []).bounds).toEqual({ x: 0, y: 0, width: 1280, height: 860 });
    expect(resolveWindowBounds(state(), []).bounds).toEqual({ x: 0, y: 0, width: 1280, height: 860 });
  });

  it("分支①：完全落在屏内 → 原样保留（含最大化标记）", () => {
    expect(resolveWindowBounds(state({ maximized: true }), [screen(FULL_HD, true)])).toEqual({
      bounds: { x: 100, y: 100, width: 1200, height: 800 },
      maximized: true,
    });
  });

  it("分支①：宽度或高度小于最小尺寸 → 抬到下限，再按抬后的宽高重夹位置", () => {
    // 右下角的小窗口：宽高抬到 960×640 后右边缘会溢出 ⇒ x 从 1800 回夹到 960
    expect(resolveWindowBounds(state({ x: 1800, y: 100, width: 100, height: 100 }), [screen(FULL_HD, true)])).toEqual({
      bounds: { x: 960, y: 100, width: 960, height: 640 },
      maximized: false,
    });
  });

  it("分支①：屏比最小尺寸还窄 → 宁可小于下限，也不把窗口顶出屏外", () => {
    expect(resolveWindowBounds(state({ x: 0, y: 0, width: 700, height: 500 }), [screen(SMALL, true)])).toEqual({
      bounds: { x: 0, y: 0, width: 800, height: 600 },
      maximized: false,
    });
  });

  it("分支①：负数坐标（副屏在左/上）原样保留", () => {
    expect(resolveWindowBounds(state({ x: -1800, y: 100, width: 900, height: 700 }), [screen(FULL_HD, true), screen(LEFT)])).toEqual({
      bounds: { x: -1800, y: 100, width: 960, height: 700 },
      maximized: false,
    });
  });

  it("分支②：跨两块屏的窗口不缩（双屏拉通是正常用法）", () => {
    expect(
      resolveWindowBounds(state({ x: 1500, y: 100, width: 1000, height: 700 }), [screen(FULL_HD, true), screen(RIGHT)]),
    ).toEqual({ bounds: { x: 1500, y: 100, width: 1000, height: 700 }, maximized: false });
  });

  it("分支②：溢出单屏但可抓（≥ 阈值）→ 保留原尺寸", () => {
    expect(resolveWindowBounds(state({ x: 1700, y: 0, width: 1000, height: 700 }), [screen(FULL_HD, true)])).toEqual({
      bounds: { x: 1700, y: 0, width: 1000, height: 700 },
      maximized: false,
    });
  });

  it("分支②：宽高仍被抬到不小于最小尺寸（下限对两支都生效）", () => {
    expect(
      resolveWindowBounds(state({ x: 1500, y: 100, width: 900, height: 700 }), [screen(FULL_HD, true), screen(RIGHT)])
        .bounds,
    ).toEqual({ x: 1500, y: 100, width: 960, height: 700 });
  });

  it("分支③：副屏被拔（存的坐标已不在任何屏附近）→ 回落默认尺寸居中，且不恢复最大化", () => {
    expect(
      resolveWindowBounds(state({ x: 4000, y: 100, width: 900, height: 700, maximized: true }), [screen(FULL_HD, true)]),
    ).toEqual({ bounds: { x: 320, y: 90, width: 1280, height: 860 }, maximized: false });
  });

  it("分支③：只剩不足可抓阈值的缝隙 → 同样回落默认（不留一条缝给用户）", () => {
    // 右侧只剩 120px 可见 < 160 阈值
    expect(resolveWindowBounds(state({ x: 1800, y: 0, width: 900, height: 700 }), [screen(FULL_HD, true)])).toEqual({
      bounds: { x: 320, y: 90, width: 1280, height: 860 },
      maximized: false,
    });
  });

  it("分支②：分辨率变小到只剩一条可抓高度 → 保留尺寸，不静默缩窗", () => {
    // 窗口 700 高、屏只有 200 高 ⇒ 可见高 200 ≥ 120，保留
    expect(
      resolveWindowBounds(state({ x: 0, y: 0, width: 1000, height: 700 }), [screen({ x: 0, y: 0, width: 1200, height: 200 }, true)]),
    ).toEqual({ bounds: { x: 0, y: 0, width: 1000, height: 700 }, maximized: false });
  });
});