export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowState extends WindowRect {
  maximized: boolean;
}

export interface ScreenArea {
  workArea: WindowRect;
  primary: boolean;
}

export const DEFAULT_WINDOW_SIZE = { width: 1280, height: 860 } as const;

export const WINDOW_MIN_SIZE = { width: 960, height: 640 } as const;

export const WINDOW_GRAB_MIN = { width: 160, height: 120 } as const;

export const WINDOW_STATE_DEBOUNCE_MS = 600;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function parseWindowState(raw: unknown): WindowState | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { x, y, width, height, maximized } = raw as Record<string, unknown>;
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(width) || !isFiniteNumber(height)) return null;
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

export function windowStateEqual(a: WindowState | null, b: WindowState | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height && a.maximized === b.maximized
  );
}

function clamp(value: number, lo: number, hi: number): number {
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