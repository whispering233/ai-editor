import { createRailLayout, usePersistedRail } from "./use-persisted-rail";

export const OUTLINE_RAIL_STORAGE_KEY = "ai-editor:outline-rail";
export const OUTLINE_RAIL_DEFAULT_WIDTH_CSS = "max(320px, calc(100% / 3))";
export const OUTLINE_RAIL_MIN_WIDTH = 280;
export const OUTLINE_RAIL_MAX_WIDTH = 600;

export interface OutlineRailLayout {
  width: number | null;
  collapsed: boolean;
  detailCollapsed: boolean;
}

const outlineRailLayout = createRailLayout({
  min: OUTLINE_RAIL_MIN_WIDTH,
  max: OUTLINE_RAIL_MAX_WIDTH,
  extraCollapseFields: ["detailCollapsed"] as const,
});

export const defaultOutlineRailLayout: () => OutlineRailLayout = outlineRailLayout.defaultLayout;

export const parseOutlineRailLayout: (raw: string | null) => OutlineRailLayout =
  outlineRailLayout.parse;

export function useOutlineRail(desktop: boolean) {
  const rail = usePersistedRail<OutlineRailLayout>({
    storageKey: OUTLINE_RAIL_STORAGE_KEY,
    parse: parseOutlineRailLayout,
    desktop,
    min: OUTLINE_RAIL_MIN_WIDTH,
    max: OUTLINE_RAIL_MAX_WIDTH,
    startWidth: (_layout, el) =>
      el?.getBoundingClientRect().width ?? OUTLINE_RAIL_MIN_WIDTH,
    withWidth: (layout, width) => ({ ...layout, width }),
  });

  return {
    layout: rail.layout,
    resizing: rail.resizing,
    railRef: rail.railRef,
    startResize: rail.startResize,
    moveResize: rail.moveResize,
    endResize: rail.endResize,
    toggleCollapse: () => rail.commit((prev) => ({ ...prev, collapsed: !prev.collapsed })),
    toggleDetail: () =>
      rail.commit((prev) => ({ ...prev, detailCollapsed: !prev.detailCollapsed })),
  };
}
