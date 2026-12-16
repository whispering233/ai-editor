import { createRailLayout, useStandardRail } from "./use-persisted-rail";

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
  const rail = useStandardRail<SettingRailLayout>({
    storageKey: SETTING_RAIL_KEY,
    parse: parseSettingRailLayout,
    desktop,
    min: SETTING_RAIL_MIN,
    max: SETTING_RAIL_MAX,
    desktopOnlyEdits: true,
  });
  return {
    ...rail,
    toggleDetail: () => rail.commit((prev) => ({ ...prev, detailCollapsed: !prev.detailCollapsed })),
  };
}
