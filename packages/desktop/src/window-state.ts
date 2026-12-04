// 窗口几何的纯函数层（`docs/design/50-desktop.md` §4.3）。
//
// 本模块**不 import electron**：显示器面积由调用方（主进程）从 `screen.getAllDisplays()` 取来喂进来，
// 于是「副屏被拔 / 分辨率变小 / 手改坏值」这些判定都能用假数据单测，不需要 Electron 运行时。
// 三个常量是**契约**：数值表在 `50-desktop.md` §4.3，改值必须同步那份表并更新本文件测试里的字面值断言。

/** 矩形（与 Electron `Rectangle` 同形，单位 DIP） */
export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 落盘的窗口几何（`maximized` 与几何同存一条，避免两处状态各写一半） */
export interface WindowState extends WindowRect {
  maximized: boolean;
}

/** 一块显示器的可用区（已扣任务栏 / dock）；`primary` 只服务「回落默认尺寸」时的居中基准 */
export interface ScreenArea {
  workArea: WindowRect;
  primary: boolean;
}

export const DEFAULT_WINDOW_SIZE = { width: 1280, height: 860 } as const;

/** 最小可拖尺寸：界面缩放改的是 CSS px 而不是窗口 DIP 尺寸，故它只保护「窄屏形态没被压烂」 */
export const WINDOW_MIN_SIZE = { width: 960, height: 640 } as const;

/** 可抓阈值：跨屏 / 溢出时只要求这么多落在屏上（标题栏与边框抓得到） */
export const WINDOW_GRAB_MIN = { width: 160, height: 120 } as const;

/** 拖动窗口时几何更新 → 落盘的防抖窗口（落盘是 tmp + rename 的原子写，可以比非原子实现更省） */
export const WINDOW_STATE_DEBOUNCE_MS = 600;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * 宽容解析盘上的 `window` 键：结构不符 / 非有限数 / 取整后宽高 ≤ 0 → **null**（视为从未存过）。
 *
 * 与 `zoom` 同一条口径（`config.ts` 的 `parseDesktopConfig`）：单个键坏掉绝不连累整份配置——
 * 否则用户手改一下 `desktop.json` 就会连书库位置一起丢。
 */
export function parseWindowState(raw: unknown): WindowState | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { x, y, width, height, maximized } = raw as Record<string, unknown>;
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(width) || !isFiniteNumber(height)) return null;
  // Electron 不喜欢非整数坐标（VS Code 同口径）：先取整，再判宽高是否还有效
  const roundedWidth = Math.round(width);
  const roundedHeight = Math.round(height);
  if (roundedWidth <= 0 || roundedHeight <= 0) return null;
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: roundedWidth,
    height: roundedHeight,
    maximized: maximized === true,
  };
}

/** 两份几何是否等价（落盘前「值未变则跳过」的判据） */
export function windowStateEqual(a: WindowState | null, b: WindowState | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height && a.maximized === b.maximized
  );
}

function clamp(value: number, lo: number, hi: number): number {
  // lo > hi 时（屏比最小尺寸还窄）返回 hi：宁可小于最小尺寸，也不把窗口顶出屏外
  return Math.min(Math.max(value, lo), hi);
}

function intersect(a: WindowRect, b: WindowRect): { width: number; height: number } {
  return {
    width: Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
    height: Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y),
  };
}

function contains(outer: WindowRect, inner: WindowRect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/** 默认尺寸居中于主屏可用区（屏比默认尺寸小时按屏夹，居中退化成贴左上） */
function defaultBounds(screens: readonly ScreenArea[]): WindowRect {
  const home = screens.find((screen) => screen.primary) ?? screens[0];
  if (home === undefined) return { x: 0, y: 0, ...DEFAULT_WINDOW_SIZE };
  const width = Math.min(DEFAULT_WINDOW_SIZE.width, home.workArea.width);
  const height = Math.min(DEFAULT_WINDOW_SIZE.height, home.workArea.height);
  return {
    x: Math.round(home.workArea.x + (home.workArea.width - width) / 2),
    y: Math.round(home.workArea.y + (home.workArea.height - height) / 2),
    width,
    height,
  };
}

/**
 * 盘上的几何 → 本次要用的几何（三分支，口径见 `50-desktop.md` §4.3「越界兜底」）：
 *
 * 1. **完全落在**目标屏可用区内 → 宽高夹到 `[最小尺寸, 该屏]`，再按夹后的宽高重夹位置
 *    （宽度被抬到下限时右 / 下边缘会溢出）；
 * 2. **跨屏或溢出**该屏 → 不动尺寸位置，只要求与目标屏的可见交集 ≥ `WINDOW_GRAB_MIN`：
 *    双屏拉通是**正常用法**，一律夹进单屏会把用户的窗口越改越小；
 * 3. 交集不足（副屏被拔、分辨率大幅变化）→ 丢弃存储值，回落「主屏居中 + 默认尺寸」。
 *
 * 目标屏 = 交集最大的那一块（与 Electron `screen.getDisplayMatching` 同义）。
 */
export function resolveWindowBounds(
  saved: WindowState | null,
  screens: readonly ScreenArea[],
): { bounds: WindowRect; maximized: boolean } {
  if (saved === null || screens.length === 0) return { bounds: defaultBounds(screens), maximized: false };

  let best = screens[0];
  let bestArea = -1;
  for (const screen of screens) {
    const size = intersect(saved, screen.workArea);
    const area = Math.max(0, size.width) * Math.max(0, size.height);
    if (area > bestArea) {
      best = screen;
      bestArea = area;
    }
  }

  const area = best.workArea;
  if (contains(area, saved)) {
    const width = clamp(saved.width, WINDOW_MIN_SIZE.width, area.width);
    const height = clamp(saved.height, WINDOW_MIN_SIZE.height, area.height);
    return {
      bounds: {
        x: clamp(saved.x, area.x, area.x + area.width - width),
        y: clamp(saved.y, area.y, area.y + area.height - height),
        width,
        height,
      },
      maximized: saved.maximized,
    };
  }

  const grab = intersect(saved, area);
  if (grab.width >= WINDOW_GRAB_MIN.width && grab.height >= WINDOW_GRAB_MIN.height) {
    return {
      bounds: {
        x: saved.x,
        y: saved.y,
        width: Math.max(saved.width, WINDOW_MIN_SIZE.width),
        height: Math.max(saved.height, WINDOW_MIN_SIZE.height),
      },
      maximized: saved.maximized,
    };
  }

  return { bounds: defaultBounds(screens), maximized: false };
}