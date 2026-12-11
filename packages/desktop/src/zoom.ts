// 界面缩放档位（docs/design/50-desktop.md §4.1）：Electron 的 layout zoom（`setZoomFactor`），**不是** `transform: scale`（不参与布局、会破 ProseMirror 命中测试与画布拖拽坐标），也不改任何 `--writing-*` 偏好。`ZOOM_FACTORS` 是**唯一定义处**（§4.1 表是契约：改档位必须同步并更新 `zoom.test.ts` 的字面值断言）；⚠ 不照抄 `1.2^level` 连乘链。
export const ZOOM_FACTORS = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;

/** 浮点比较容差，与 Chromium 判「两个缩放值相等」的口径同值（`page_zoom` 的 0.001）：`getZoomFactor()` 读回的是内部 ratio 反算的 double（1.1 会回成 `1.0999999999999999`），严格 `===` 判档位会把它当成「不在阶梯上」而跳过一档。 */
export const ZOOM_EPSILON = 0.001;

/** 是否是阶梯上的档位（容差比较；非数值 / NaN / Infinity 一律不是） */
export function isZoomFactor(value: unknown): value is number {
  // NaN 与 Infinity 过不了 `Math.abs(...) <= ZOOM_EPSILON`，不需要额外的 `Number.isFinite`。
  return typeof value === "number" && ZOOM_FACTORS.some((factor) => Math.abs(factor - value) <= ZOOM_EPSILON);
}

/** 阶梯上的上 / 下一档（`direction: 1` 放大、`-1` 缩小）：当前值不在阶梯上（盘上被手改 / 旧版本遗留）时按位置就近跨，到端点夹住——调用方据此判「值没变就别写盘」。 */
export function nextZoomFactor(current: number, direction: 1 | -1): number {
  if (direction === 1) {
    for (const factor of ZOOM_FACTORS) {
      if (factor > current + ZOOM_EPSILON) return factor;
    }
    return ZOOM_FACTORS[ZOOM_FACTORS.length - 1];
  }
  for (let i = ZOOM_FACTORS.length - 1; i >= 0; i -= 1) {
    if (ZOOM_FACTORS[i] < current - ZOOM_EPSILON) return ZOOM_FACTORS[i];
  }
  return ZOOM_FACTORS[0];
}

/** 因子 → 百分比整数（菜单「实际大小 · N%」与「回 100%」的 1 都从这里出，避免各处各写一份取整） */
export function zoomPercent(factor: number): number {
  return Math.round(factor * 100);
}

/** 缩放意图（键位 / 菜单 / preload 三处共用的唯一取值域；档位映射只在 `stepZoom`） */
export type ZoomIntent = "in" | "out" | "reset";

/** 缩放状态的对外形状（菜单、IPC 下发、推送共用；渲染层**不重算**）：三个端点布尔是给调用方的「还能不能动」信号，客户端据此置灰按钮，因而不需要在渲染层持一份 `ZOOM_FACTORS`（档位表只在本文件）。 */
export interface ZoomState {
  /** 百分比整数（如 125） */
  percent: number;
  /** 已在阶梯最小档 */
  atMin: boolean;
  /** 已在阶梯最大档 */
  atMax: boolean;
  /** 已在 100%（「恢复 100%」无事可做） */
  atDefault: boolean;
}

/** 当前因子 → 对外状态（端点判定只在处；比较走 `ZOOM_EPSILON`，因为 1.1 会读回 1.0999999999999999） */
export function zoomStateFrom(factor: number): ZoomState {
  return {
    percent: zoomPercent(factor),
    atMin: Math.abs(factor - ZOOM_FACTORS[0]) <= ZOOM_EPSILON,
    atMax: Math.abs(factor - ZOOM_FACTORS[ZOOM_FACTORS.length - 1]) <= ZOOM_EPSILON,
    atDefault: Math.abs(factor - 1) <= ZOOM_EPSILON,
  };
}

/** 缩放键位判定（docs/design/50-desktop.md §4.1「键位」）：按 `key` 判天生吃各键盘布局；小键盘 NumLock 关闭时 `key` 会变成 `Insert` / `End` / `ArrowDown`，故另按 `code` 兜一层。**不用菜单 accelerator**——`CommandOrControl+Plus` 曾整条不触发（electron#14742）且会与本判定双触发。入参 = `before-input-event` 的 `input` 子集（事件不可单测，判定才可）。 */
export function zoomKeyIntent(input: {
  type: string;
  key: string;
  code: string;
  control: boolean;
  meta: boolean;
  alt: boolean;
}): "in" | "out" | "reset" | null {
  // 只认按下：keyUp 也判会让一次按键走两遍（放大一次跳两档）
  if (input.type !== "keyDown") return null;
  if (!(input.control || input.meta)) return null;
  // AltGr 在 Windows 上同时报 Ctrl + Alt，且会产出 `+` 一类的字符（如波兰语布局）——吃掉它会让
  // 那些布局里打不出 `+`。菜单项没有 accelerator，所以拦不到的正常按键不受影响。
  if (input.alt) return null;
  if (input.key === "=" || input.key === "+") return "in";
  if (input.key === "-") return "out";
  if (input.key === "0") return "reset";
  if (input.code === "NumpadAdd") return "in";
  if (input.code === "NumpadSubtract") return "out";
  if (input.code === "Numpad0") return "reset";
  return null;
}
