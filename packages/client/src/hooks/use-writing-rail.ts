import { useEffect, useRef, useState } from "react";
import { usePersistedRail } from "./use-persisted-rail";
import { MIDDLE_MIN_WIDTH } from "./use-panels";

export const WRITING_RAIL_STORAGE_KEY = "ai-editor:writing-rail";
export const WRITING_RAIL_DEFAULT_WIDTH = 240;
export const WRITING_RAIL_MIN_WIDTH = 200;
export const WRITING_RAIL_MAX_WIDTH = 480;

export const WRITING_CONTENT_MIN_WIDTH = MIDDLE_MIN_WIDTH;

export const WRITING_RAIL_YIELD_HYSTERESIS = 24;

const RESIZE_HANDLE_WIDTH = 6;

export function writingRailMaxWidth(middleWidth: number | null): number {
  if (middleWidth === null) return WRITING_RAIL_MAX_WIDTH;
  return Math.max(WRITING_RAIL_MIN_WIDTH, Math.min(WRITING_RAIL_MAX_WIDTH, middleWidth - WRITING_CONTENT_MIN_WIDTH));
}

export function resolveRailYield(input: {
  middleWidth: number | null;
  railWidth: number;
  detailCollapsed: boolean;
  yielded: boolean;
}): boolean {
  const { middleWidth, railWidth, detailCollapsed, yielded } = input;
  if (middleWidth === null || detailCollapsed) return false;
  const available = middleWidth - railWidth - RESIZE_HANDLE_WIDTH;
  if (yielded) return available < WRITING_CONTENT_MIN_WIDTH + WRITING_RAIL_YIELD_HYSTERESIS;
  return available < WRITING_CONTENT_MIN_WIDTH;
}

export interface WritingRailLayout {
  width: number;
  collapsed: boolean;
  detailCollapsed: boolean;
}

export function defaultWritingRailLayout(): WritingRailLayout {
  return { width: WRITING_RAIL_DEFAULT_WIDTH, collapsed: false, detailCollapsed: false };
}

export function parseWritingRailLayout(raw: string | null): WritingRailLayout {
  if (!raw) return defaultWritingRailLayout();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return defaultWritingRailLayout();
  }
  if (typeof data !== "object" || data === null || Array.isArray(data))
    return defaultWritingRailLayout();
  const rec = data as Record<string, unknown>;
  const width = rec.width;
  if (typeof width !== "number" || !Number.isFinite(width)) return defaultWritingRailLayout();
  return {
    width: clampWritingWidth(width),
    collapsed: rec.collapsed === true,
    detailCollapsed: rec.detailCollapsed === true,
  };
}

function clampWritingWidth(width: number): number {
  return Math.min(WRITING_RAIL_MAX_WIDTH, Math.max(WRITING_RAIL_MIN_WIDTH, Math.round(width)));
}

export function useWritingRail(desktop: boolean, middleWidth: number | null = null) {
  const [yielded, setYielded] = useState(false);
  const [override, setOverride] = useState(false);
  const lastMiddleRef = useRef<number | null>(middleWidth);
  useEffect(() => {
    if (lastMiddleRef.current === middleWidth) return;
    lastMiddleRef.current = middleWidth;
    setOverride(false);
  }, [middleWidth]);
  const maxWidth = writingRailMaxWidth(middleWidth);
  const rail = usePersistedRail<WritingRailLayout>({
    storageKey: WRITING_RAIL_STORAGE_KEY,
    parse: parseWritingRailLayout,
    desktop,
    min: WRITING_RAIL_MIN_WIDTH,
    max: maxWidth,
    startWidth: (layout) => Math.min(layout.width, maxWidth),
    withWidth: (layout, width) => ({ ...layout, width }),
  });

  useEffect(() => {
    if (override) return;
    setYielded((prev) =>
      resolveRailYield({
        middleWidth,
        railWidth: rail.layout.width,
        detailCollapsed: rail.layout.detailCollapsed,
        yielded: prev,
      }),
    );
  }, [middleWidth, rail.layout.width, rail.layout.detailCollapsed, override]);

  const width = Math.min(rail.layout.width, maxWidth);

  return {
    layout: { ...rail.layout, collapsed: rail.layout.collapsed || yielded },
    width,
    maxWidth,
    yielded,
    resizing: rail.resizing,
    startResize: rail.startResize,
    moveResize: rail.moveResize,
    endResize: rail.endResize,
    toggleCollapse: () => {
      if (yielded) {
        setOverride(true);
        setYielded(false);
        if (rail.layout.collapsed) rail.commit((prev) => ({ ...prev, collapsed: false }));
        return;
      }
      rail.commit((prev) => ({ ...prev, collapsed: !prev.collapsed }));
    },
    toggleDetail: () =>
      rail.commit((prev) => ({ ...prev, detailCollapsed: !prev.detailCollapsed })),
  };
}
