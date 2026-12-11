// 设定页树栏（rail）宽度与两档收起态 hook（契约 = DESIGN.md `setting-page`「宽度与两档收起」）：
// 默认宽度 / 区间 / 持久化 key 都由本文件常量给出（`SETTING_RAIL_KEY`，key 清单见 `docs/design/config.md`）；**首次拖拽后**才从 CSS 默认宽变像素值，左栏收起 = 0px（宽度保留）。
// 拖拽期间只更新内存态、结束一次写存储；窄屏（`desktop === false`）不绑定 window 监听、不写存储；拖拽机 / 存储 / 解析 = `use-persisted-rail`。
import { createRailLayout, usePersistedRail } from "./use-persisted-rail";

/** localStorage key（唯一 key，勿手抄字面量） */
export const SETTING_RAIL_KEY = "ai-editor:setting-rail";
/** 默认宽度（尚未拖拽过）：中栏 1/2，保底 320px（镜像 OUTLINE_RAIL_DEFAULT_WIDTH_CSS）；
 * `- 3px` 让出 6px 拖拽手柄的一半，两栏合起来正好铺满中栏 */
export const SETTING_RAIL_DEFAULT_WIDTH_CSS = "max(320px, calc(50% - 3px))";
/** 拖拽下限（标题 / 摘要仍可读） */
export const SETTING_RAIL_MIN = 280;
/** 拖拽上限（再宽挤压详情列） */
export const SETTING_RAIL_MAX = 720;

export interface SettingRailLayout {
  /** 像素宽度；null = 未拖拽过的默认宽度（见 `SETTING_RAIL_DEFAULT_WIDTH_CSS`） */
  width: number | null;
  /** 左栏（设定树）收起：整栏不渲染，详情列吸收宽度 */
  collapsed: boolean;
  /** 右侧详情收起：详情列不渲染、rail 吸收全宽（URL 选中保留，不自动展开） */
  detailCollapsed: boolean;
}

const settingRailLayout = createRailLayout({
  min: SETTING_RAIL_MIN,
  max: SETTING_RAIL_MAX,
  extraCollapseFields: ["detailCollapsed"] as const,
});

/** 默认布局（无持久化 / 解析失败时）：不写像素宽度、两档收起态都关 */
export const defaultSettingRailLayout: () => SettingRailLayout = settingRailLayout.defaultLayout;

/** 解析持久化 JSON（防御口径 = `createRailLayout`）：坏值整体回退默认，宽度缺失 / 非有限只丢宽度，
 * 越界按 [min, max] 取整收敛，两档收起态仅严格 true 生效。 */
export const parseSettingRailLayout: (raw: string | null) => SettingRailLayout =
  settingRailLayout.parse;

/** 设定树 rail 状态 hook：宽度（CSS 默认值或像素）+ 两档收起态，localStorage 持久化。默认宽度是 CSS 表达式 ⇒ 拖拽起点要量一次 DOM（`railRef`）。
 * **窄屏闸门**：窄屏不渲染拖拽 / 收起入口，故拒绝开始拖拽、也不写存储（跨断点残留不落盘）。 */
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
    /** 切换左栏（设定树）收起态（收起 = 0px、整栏不渲染；宽度保留，展开恢复原宽）；立即持久化 */
    toggleCollapse: () => rail.commit((prev) => ({ ...prev, collapsed: !prev.collapsed })),
    /** 切换右侧详情收起态（不渲染详情列、rail 吸收全宽、不改存宽度）；立即持久化 */
    toggleDetail: () =>
      rail.commit((prev) => ({ ...prev, detailCollapsed: !prev.detailCollapsed })),
  };
}
