export const ZOOM_FACTORS = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;

export const ZOOM_EPSILON = 0.001;

export function isZoomFactor(value: unknown): value is number {
  return typeof value === "number" && ZOOM_FACTORS.some((factor) => Math.abs(factor - value) <= ZOOM_EPSILON);
}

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

export function zoomPercent(factor: number): number {
  return Math.round(factor * 100);
}

export type ZoomIntent = "in" | "out" | "reset";

export interface ZoomState {
  percent: number;
  atMin: boolean;
  atMax: boolean;
  atDefault: boolean;
}

export function zoomStateFrom(factor: number): ZoomState {
  return {
    percent: zoomPercent(factor),
    atMin: Math.abs(factor - ZOOM_FACTORS[0]) <= ZOOM_EPSILON,
    atMax: Math.abs(factor - ZOOM_FACTORS[ZOOM_FACTORS.length - 1]) <= ZOOM_EPSILON,
    atDefault: Math.abs(factor - 1) <= ZOOM_EPSILON,
  };
}

export function zoomKeyIntent(input: {
  type: string;
  key: string;
  code: string;
  control: boolean;
  meta: boolean;
  alt: boolean;
}): "in" | "out" | "reset" | null {
  if (input.type !== "keyDown") return null;
  if (!(input.control || input.meta)) return null;
  if (input.alt) return null;
  if (input.key === "=" || input.key === "+") return "in";
  if (input.key === "-") return "out";
  if (input.key === "0") return "reset";
  if (input.code === "NumpadAdd") return "in";
  if (input.code === "NumpadSubtract") return "out";
  if (input.code === "Numpad0") return "reset";
  return null;
}
