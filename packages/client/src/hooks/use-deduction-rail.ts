import { createRailLayout, usePersistedRail } from "./use-persisted-rail";

export const DEDUCTION_RAIL_STORAGE_KEY = "ai-editor:deduction-rail";
export const DEDUCTION_RAIL_DEFAULT_WIDTH_CSS = "max(280px, calc(100% / 3))";
export const DEDUCTION_RAIL_MIN_WIDTH = 240;
export const DEDUCTION_RAIL_MAX_WIDTH = 480;

export interface DeductionRailLayout {
  width: number | null;
  collapsed: boolean;
}

const deductionRailLayout = createRailLayout({
  min: DEDUCTION_RAIL_MIN_WIDTH,
  max: DEDUCTION_RAIL_MAX_WIDTH,
});

export const defaultDeductionRailLayout: () => DeductionRailLayout =
  deductionRailLayout.defaultLayout;

export const parseDeductionRailLayout: (raw: string | null) => DeductionRailLayout =
  deductionRailLayout.parse;

export function useDeductionRail(desktop: boolean) {
  const rail = usePersistedRail<DeductionRailLayout>({
    storageKey: DEDUCTION_RAIL_STORAGE_KEY,
    parse: parseDeductionRailLayout,
    desktop,
    min: DEDUCTION_RAIL_MIN_WIDTH,
    max: DEDUCTION_RAIL_MAX_WIDTH,
    startWidth: (_layout, el) =>
      el?.getBoundingClientRect().width ?? DEDUCTION_RAIL_MIN_WIDTH,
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
  };
}
