import { createRailLayout, usePersistedRail } from "./use-persisted-rail";

export const SETTING_RAIL_KEY = "ai-editor:setting-rail";
export const SETTING_RAIL_DEFAULT_WIDTH_CSS = "max(320px, calc(50% - 3px))";
export const SETTING_RAIL_MIN = 280;
export const SETTING_RAIL_MAX = 720;

export interface SettingRailLayout {
  width: number | null;
  collapsed: boolean;
  detailCollapsed: boolean;
}

const settingRailLayout = createRailLayout({
  min: SETTING_RAIL_MIN,
  max: SETTING_RAIL_MAX,
  extraCollapseFields: ["detailCollapsed"] as const,
});

export const defaultSettingRailLayout: () => SettingRailLayout = settingRailLayout.defaultLayout;

export const parseSettingRailLayout: (raw: string | null) => SettingRailLayout =
  settingRailLayout.parse;

export function useSettingRail(desktop: boolean) {
  const rail = usePersistedRail<SettingRailLayout>({
    storageKey: SETTING_RAIL_KEY,
    parse: parseSettingRailLayout,
    desktop,
    min: SETTING_RAIL_MIN,
    max: SETTING_RAIL_MAX,
    startWidth: (_layout, el) => el?.getBoundingClientRect().width ?? SETTING_RAIL_MIN,
    withWidth: (layout, width) => ({ ...layout, width }),
    desktopOnlyEdits: true,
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
