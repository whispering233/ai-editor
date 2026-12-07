// 设定页树栏（rail）宽度与两档收起态 hook（DESIGN.md `setting-page`「宽度与两档收起」）：
// - 桌面态（≥1024px）默认宽度 = max(320px, 中栏 1/2)：`width: null`，布局由 CSS 算；**首次拖拽后**才变像素值
// - 拖拽区间 280–720px；左栏收起 = 0px（宽度保留、展开恢复）；右侧详情收起 = 详情列不渲染、不改存宽度
// - 宽度与两档收起态持久化 localStorage（key ai-editor:setting-rail，全局一份、不随书）
// - 拖拽期间（moveResize）只更新内存态，结束（endResize）时一次写入 localStorage；收起 / 展开立即写
// - 窄屏（desktop === false）不绑定任何 window 监听、不写存储；hook 本体依赖 window，SSR 回退默认
// - 纯函数（defaultSettingRailLayout / parseSettingRailLayout）从 hook 抽出供测试
// - 拖拽机 / 存储读写 / 跨断点清理 = `use-persisted-rail`（本文件只声明本页的形状与区间）
import { usePersistedRail } from "./use-persisted-rail";
import { clampPanelWidth } from "./use-panels";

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

/** 默认布局（无持久化 / 解析失败时） */
export function defaultSettingRailLayout(): SettingRailLayout {
  return { width: null, collapsed: false, detailCollapsed: false };
}

/**
 * 解析持久化 JSON（localStorage 防御）：
 * - null / 空串 / 非法 JSON / 非对象 / 数组 → 整体回退默认
 * - 宽度缺失 / 非有限数值 → 回到默认宽度（只丢宽度，不丢两档收起态）；越界按 [min, max] 取整收敛
 * - 两档收起态仅严格 true 生效（其他值按 false）
 */
export function parseSettingRailLayout(raw: string | null): SettingRailLayout {
  if (!raw) return defaultSettingRailLayout();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return defaultSettingRailLayout();
  }
  if (typeof data !== "object" || data === null || Array.isArray(data))
    return defaultSettingRailLayout();
  const rec = data as Record<string, unknown>;
  const width = rec.width;
  return {
    width:
      typeof width === "number" && Number.isFinite(width)
        ? clampPanelWidth(width, SETTING_RAIL_MIN, SETTING_RAIL_MAX)
        : null,
    collapsed: rec.collapsed === true,
    detailCollapsed: rec.detailCollapsed === true,
  };
}

/**
 * 设定树 rail 状态 hook：宽度（CSS 默认值或像素）+ 两档收起态，localStorage 持久化。
 * 默认宽度是 CSS 表达式 ⇒ 拖拽起点要量一次 DOM（`railRef`）。
 * **窄屏闸门**：窄屏不渲染拖拽 / 收起入口，故拒绝开始拖拽、也不写存储（跨断点残留不落盘）。
 */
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
