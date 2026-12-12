import type { ReactNode } from "react";
import { App, ConfigProvider, theme } from "antd";
import zhCN from "antd/locale/zh_CN";
import { useThemeMode } from "../hooks/use-theme-mode";

const BASE_SEED = { controlOutlineWidth: 0 };

export const CSS_VAR_KEY = "ai-editor-theme";

const PRIMARY_LIGHT = "#37352f";
const PRIMARY_DARK = "rgba(255,255,255,0.81)";

const LIGHT_SEED = {
  ...BASE_SEED,
  colorPrimary: PRIMARY_LIGHT,
  colorInfo: PRIMARY_LIGHT,
  colorText: "#37352f",
  colorTextSecondary: "#5d5b54",
  colorTextTertiary: "#787671",
  colorTextQuaternary: "#a4a097",
  colorBgLayout: "#f6f5f4",
  colorBgContainer: "#ffffff",
  colorBgElevated: "#ffffff",
  colorBorder: "#c8c4be",
  colorBorderSecondary: "#e5e3df",
  colorSplit: "#ede9e4",
  colorFillTertiary: "#f0eeec",
  colorLink: "#0075de",
  colorSuccess: "#1aae39",
  colorWarning: "#dd5b00",
  colorError: "#e03131",
};

const DARK_SEED = {
  ...BASE_SEED,
  colorPrimary: PRIMARY_DARK,
  colorInfo: PRIMARY_DARK,
  colorText: "rgba(255,255,255,0.81)",
  colorTextSecondary: "rgba(255,255,255,0.65)",
  colorTextTertiary: "rgba(255,255,255,0.51)",
  colorTextQuaternary: "rgba(255,255,255,0.34)",
  colorBgLayout: "#191919",
  colorBgContainer: "#202020",
  colorBgElevated: "#252525",
  colorBorder: "#4a4a4a",
  colorBorderSecondary: "#2f2f2f",
  colorSplit: "#373737",
  colorFillTertiary: "rgba(255,255,255,0.055)",
  colorLink: "#529cca",
  colorSuccess: "#1aae39",
  colorWarning: "#dd5b00",
  colorError: "#e03131",
};

const COMPONENT_TOKENS_BASE = {
  Button: { primaryShadow: "none", defaultShadow: "none", dangerShadow: "none" },
  Card: { bodyPadding: 16 },
  Input: { activeShadow: "none" },
  Typography: { titleMarginBottom: 0 },
};

const MENU_GEOMETRY = {
  itemBorderRadius: 6,
  itemHeight: 32,
  itemMarginInline: 4,
  itemBg: "transparent",
  activeBarBorderWidth: 0,
};
const TABLE_GEOMETRY = { cellPaddingBlock: 8 };

const INPUT_AUTOCOMPLETE = { autoComplete: "off" };

const TABS_LIGHT = { horizontalMargin: "0", itemColor: LIGHT_SEED.colorTextSecondary };
const TABS_DARK = { horizontalMargin: "0", itemColor: DARK_SEED.colorTextSecondary };

const SELECTION_FACE_LIGHT = { controlItemBgActive: "#f0eeec", controlItemBgActiveHover: "#f0eeec" };
const SELECTION_FACE_DARK = { controlItemBgActive: "#373737", controlItemBgActiveHover: "#373737" };

const INFO_SURFACE_LIGHT = { colorInfoBg: "#f0eeec", colorInfoBorder: "#e5e3df" };

export const LIGHT_TOKEN = { ...LIGHT_SEED, ...SELECTION_FACE_LIGHT, ...INFO_SURFACE_LIGHT };
export const DARK_TOKEN = { ...DARK_SEED, ...SELECTION_FACE_DARK };

export const COMPONENT_TOKENS_LIGHT = {
  ...COMPONENT_TOKENS_BASE,
  Menu: MENU_GEOMETRY,
  Table: { ...TABLE_GEOMETRY, headerBg: "#ffffff", borderColor: "#e5e3df" },
  Tag: { defaultBg: "#f0eeec" },
  Tabs: TABS_LIGHT,
};

const DARK_SELECTED_SURFACE = "#373737";
export const COMPONENT_TOKENS_DARK = {
  ...COMPONENT_TOKENS_BASE,
  Menu: MENU_GEOMETRY,
  Table: { ...TABLE_GEOMETRY, headerBg: "#202020", borderColor: "#2f2f2f" },
  Tag: { defaultBg: DARK_SELECTED_SURFACE },
  Tabs: TABS_DARK,
};

export function AntdProvider({ children }: { children: ReactNode }) {
  const mode = useThemeMode();
  const dark = mode === "dark";
  return (
    <ConfigProvider
      locale={zhCN}
      input={INPUT_AUTOCOMPLETE}
      textArea={INPUT_AUTOCOMPLETE}
      theme={{
        cssVar: { key: CSS_VAR_KEY },
        algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: dark ? DARK_TOKEN : LIGHT_TOKEN,
        components: dark ? COMPONENT_TOKENS_DARK : COMPONENT_TOKENS_LIGHT,
      }}
    >
      <App component={false}>{children}</App>
    </ConfigProvider>
  );
}
