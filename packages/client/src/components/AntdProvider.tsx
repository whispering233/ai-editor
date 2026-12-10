// antd 根 Provider：Notion 暖灰 token 覆盖——本文件是改色的唯一入口（视觉契约事实源）。
// token 值来源 = docs/ui/DESIGN.md §Colors「antd 实现映射（seed token）」+ §Components「antd 组件 token 覆盖」表。
// 主题事实源 = html.dark class（index.html FOUC 内联脚本首帧已设）；useThemeMode 只跟随，不复制 state。
// ⚠ 必须两态各给 seed：theme.token 的显式值在算法派生**之后**覆盖 ⇒ 写死一个浅色值会在深色态生效。
// ⚠ `--ant-*` 注入在组件级 class 作用域、从不在 :root——见下方 CSS_VAR_KEY 段。
import type { ReactNode } from "react";
import { App, ConfigProvider, theme } from "antd";
import zhCN from "antd/locale/zh_CN";
import { useThemeMode } from "../hooks/use-theme-mode";

/** 模式无关 seed（几何/非颜色类）。controlOutlineWidth = 聚焦环宽度：0 → 只改描边色、无彩环（DESIGN.md §Elevation）；
 * selector 型组件的环由 `boxShadow: 0 0 controlOutlineWidth activeOutlineColor` 绘制，只能从这里关。*/
const BASE_SEED = { controlOutlineWidth: 0 };

/** cssVar 作用域类名（= antd `theme.cssVar.key`）——**必须**与 index.html 的 `<html class>` 一致：`--ant-*` 只在
 * 组件级 class 作用域（不注入 `:root`），index.css 的 `:root { --primary: var(--ant-color-primary) }` 才解析得到值。守卫 = design-discipline.test.ts。*/
export const CSS_VAR_KEY = "ai-editor-theme";

/** 两态主色（DESIGN.md §Colors `{colors.primary}`）各取一个常量，好让 `colorInfo` 与它**同值**：antd `Progress`
 * 的线描边取 `colorInfo`（`antd/es/progress/style/index.js` 的 `defaultColor`），不设则渲染成 antd 蓝。*/
const PRIMARY_LIGHT = "#37352f";
const PRIMARY_DARK = "rgba(255,255,255,0.81)";

/** 浅色 seed（DESIGN.md §Colors 映射表「浅色值」列逐行对应） */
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
  // 描边三层：colorBorder = 交互（Input 静止 / Button default）；colorBorderSecondary = 结构（Card/Table）；
  // colorSplit = 行分隔（Table 内线）
  colorBorder: "#c8c4be",
  colorBorderSecondary: "#e5e3df",
  colorSplit: "#ede9e4",
  // surface-muted（选中面/次级面）——Menu/Select/Tag 的选中底与 Tailwind `bg-accent` 都取它
  colorFillTertiary: "#f0eeec",
  colorLink: "#0075de",
  colorSuccess: "#1aae39",
  colorWarning: "#dd5b00",
  colorError: "#e03131",
};

/** 深色 seed（DESIGN.md 映射表「深色值（推断）」列；Notion 未公开深色 token，按观感推断） */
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

/** 模式无关的组件覆盖（几何/结构类）：
 * - Button 三 shadow → 扁平（无投影）
 * - Input.activeShadow → 聚焦无阴影（聚焦环统一由 seed.controlOutlineWidth 关）
 * - Typography.titleMarginBottom → 标题下边距归零（页面级标题薄壳 PageTitle 依赖；间距由父容器给）
 * - Card.bodyPadding → 16（区块卡 SectionCard 的 16px 内边距，antd 默认 24） */
const COMPONENT_TOKENS_BASE = {
  Button: { primaryShadow: "none", defaultShadow: "none", dangerShadow: "none" },
  Card: { bodyPadding: 16 },
  Input: { activeShadow: "none" },
  Typography: { titleMarginBottom: 0 },
};

/** 几何/背景类组件 token（与颜色无关，两态同一套）：
 * - itemBg: transparent —— 菜单根背景默认 colorBgContainer（白色），会把左栏灰底切出一块白
 *   （antd `menu/style/theme.js` 把 `background: itemBg` 打在菜单根上）
 * - activeBarBorderWidth: 0 —— inline 模式的右侧分界线宽度（`menu/style/theme.js`）
 * —— 这两项取代了 NavRail 原先的 `!border-none !bg-transparent` 类覆盖 */
const MENU_GEOMETRY = {
  itemBorderRadius: 6,
  itemHeight: 32,
  itemMarginInline: 4,
  itemBg: "transparent",
  activeBarBorderWidth: 0,
};
const TABLE_GEOMETRY = { cellPaddingBlock: 8 };

/** 输入框组件默认 `autoComplete="off"`（自 `components/ui/input.tsx` 上收，禁浏览器表单历史建议）；
 * 调用点显式传仍可覆盖（antd/es/input/Input.js：`autoComplete: contextAutoComplete, ...rest`）*/
const INPUT_AUTOCOMPLETE = { autoComplete: "off" };

/** Tabs（二级 tab，DESIGN.md §Components `tabs` / §Layout「中栏页头结构」）：
 * - `horizontalMargin: "0"` —— antd 默认 `0 0 ${margin}px 0`（= 下外 16px）会在 tab 条底线与内容之间多出空档，
 *   把「tab 条自带底线即页头分割线」挤成悬空的双线；页头与内容的间距统一由 PageHeader 给（`{spacing.md}`）。
 * - `itemColor` 取次级文字档：未选中 tab 弱于正文（选中项由 `itemSelectedColor` / `inkBarColor` 拉回，
 *   二者的 antd 默认值就是 `colorPrimary`，故**不在组件级重复覆盖**）。*/
const TABS_LIGHT = { horizontalMargin: "0", itemColor: LIGHT_SEED.colorTextSecondary };
const TABS_DARK = { horizontalMargin: "0", itemColor: DARK_SEED.colorTextSecondary };

/** 选中面（**全局派生 alias 覆盖**，不是 seed）：`controlItemBgActive` / `controlItemBgActiveHover` 由 `colorPrimary`（深墨 `#37352f`）
 * 派生成中深灰（`theme/util/alias.js`），压 `colorText` 上不可读。弹层打开时 antd 自动置 active（`select/style/dropdown.js`）
 * ⇒ `Select.optionSelectedBg` 这类组件覆盖**在真实交互路径上不生效**，**必须**改全局 token：对齐 `{colors.surface-muted}`
 * （浅 `#f0eeec` / 深 `#373737`），hover 取**同一个面**，选中靠 `optionSelectedFontWeight`（默认 `fontWeightStrong`）加粗区分。 */
const SELECTION_FACE_LIGHT = { controlItemBgActive: "#f0eeec", controlItemBgActiveHover: "#f0eeec" };
const SELECTION_FACE_DARK = { controlItemBgActive: "#373737", controlItemBgActiveHover: "#373737" };

/** Alert `type="info"` 的面（浅色；深色态不覆盖——那里派生值本身可读）：`colorInfoBg` / `colorInfoBorder` 由 `colorInfo` 派生
 * （`theme/themes/shared/genColorMapToken.js` 的 `infoColors[1]/[3]`），而 `colorInfo` 为 `Progress` 改成了深墨 ⇒ 面取 `{colors.surface-muted}`、描边取 `{colors.hairline}`。 */
const INFO_SURFACE_LIGHT = { colorInfoBg: "#f0eeec", colorInfoBorder: "#e5e3df" };

/** 浅色 token（DESIGN.md §Colors 映射表「浅色值」列逐行对应；已含选中面覆盖） */
export const LIGHT_TOKEN = { ...LIGHT_SEED, ...SELECTION_FACE_LIGHT, ...INFO_SURFACE_LIGHT };
/** 深色 token（同上，深色列 + 选中面覆盖） */
export const DARK_TOKEN = { ...DARK_SEED, ...SELECTION_FACE_DARK };

/** 浅色组件覆盖（DESIGN.md §Components 覆盖表：面值取 {colors.surface-muted} / {colors.canvas} / {colors.hairline}）
 * 注：Menu 选中面与 Select 选中项**不在此处覆盖**——它们默认就取 `controlItemBgActive`，已由上面的全局选中面统一。*/
export const COMPONENT_TOKENS_LIGHT = {
  ...COMPONENT_TOKENS_BASE,
  Menu: MENU_GEOMETRY,
  Table: { ...TABLE_GEOMETRY, headerBg: "#ffffff", borderColor: "#e5e3df" },
  Tag: { defaultBg: "#f0eeec" },
  Tabs: TABS_LIGHT,
};

/** 深色组件覆盖：DESIGN.md 只登记了浅色面值（`{colors.surface-muted}` 等），深色面值未登记—— 故不发明新色，面值一律复用映射表深色列已登记的两个中性值（`#373737` = 行分隔档、
 * `#202020` = 面板档），语义上等同「暗色下的选中/表头面」。若后续 DESIGN.md 补登记深色 surface-muted，改指向登记值即可。 */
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
        // cssVar 模式：--ant-* 注入「组件级 class 作用域」（不是 :root）——靠 key 类同时挂在 <html>
        // 上，index.css 的 :root 语义变量映射才解析得到值（见文件头 CSS_VAR_KEY 说明）
        cssVar: { key: CSS_VAR_KEY },
        algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: dark ? DARK_TOKEN : LIGHT_TOKEN,
        components: dark ? COMPONENT_TOKENS_DARK : COMPONENT_TOKENS_LIGHT,
      }}
    >
      {/* antd App 上下文：反馈层经 `App.useApp().message` 拿命令式 message 实例（继承本 Provider 的主题与 locale）。
          component={false}：App 默认渲染一个 div 包裹层，会插进 AppShell 的三栏 flex 布局链，故渲染成 Fragment
          （依据 antd/es/app/App.d.ts `component?: CustomComponent<P> | false`；app/App.js 默认值 'div'）。*/}
      <App component={false}>{children}</App>
    </ConfigProvider>
  );
}
