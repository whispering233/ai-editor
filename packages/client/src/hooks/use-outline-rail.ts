// 大纲页树栏（rail）宽度与收起态 hook（DESIGN.md `outline-page`「宽度与收起」）：
// - 桌面态（≥1024px）默认宽度 = max(320px, 中栏 1/3)：写成 CSS（`width` 的百分比按 flex 容器解析），
//   布局自己算，不测中栏像素；**首次拖拽后**才变像素值
// - 拖拽区间 280–600px，可收起为 0px（宽度保留、展开恢复）；窄屏全宽，不吃这两个值
// - 右侧详情收起 = 详情列不渲染、rail 吸收全宽（不改存宽度、不自动展开）
// - 宽度 / 两档收起态持久化 localStorage（key ai-editor:outline-rail，全局一份、不随书）
// - 拖拽期间（moveResize）只更新内存态，结束（endResize）时一次写入 localStorage
// - 纯函数（parseOutlineRailLayout）从 hook 抽出供测试；hook 本体依赖 window，SSR 回退默认
// - 拖拽机 / 存储读写 / 跨断点清理 / 布局解析 = `use-persisted-rail`（本文件只声明本页的形状与区间）
import { createRailLayout, usePersistedRail } from "./use-persisted-rail";

/** localStorage key（唯一 key，勿手抄字面量） */
export const OUTLINE_RAIL_STORAGE_KEY = "ai-editor:outline-rail";
/** 默认宽度（尚未拖拽过）：中栏 1/3，保底 320px */
export const OUTLINE_RAIL_DEFAULT_WIDTH_CSS = "max(320px, calc(100% / 3))";
/** 拖拽下限（320px 稿纸上标题 / 摘要仍可读） */
export const OUTLINE_RAIL_MIN_WIDTH = 280;
/** 拖拽上限（再宽挤压详情列） */
export const OUTLINE_RAIL_MAX_WIDTH = 600;

export interface OutlineRailLayout {
  /** 像素宽度；null = 未拖拽过的默认宽度（见 `OUTLINE_RAIL_DEFAULT_WIDTH_CSS`） */
  width: number | null;
  collapsed: boolean;
  /** 右侧详情收起：详情列不渲染、rail 吸收全宽（URL 选中保留，不自动展开） */
  detailCollapsed: boolean;
}

const outlineRailLayout = createRailLayout({
  min: OUTLINE_RAIL_MIN_WIDTH,
  max: OUTLINE_RAIL_MAX_WIDTH,
  extraCollapseFields: ["detailCollapsed"] as const,
});

/** 默认布局（无持久化 / 解析失败时）：不写像素宽度、两档收起态都关 */
export const defaultOutlineRailLayout: () => OutlineRailLayout = outlineRailLayout.defaultLayout;

/**
 * 解析持久化 JSON（防御口径 = `createRailLayout`）：坏值整体回退默认，宽度缺失 / 非有限只丢宽度，
 * 越界按 [min, max] 取整收敛，两档收起态仅严格 true 生效。
 */
export const parseOutlineRailLayout: (raw: string | null) => OutlineRailLayout =
  outlineRailLayout.parse;

/**
 * rail 状态 hook：宽度（CSS 默认值或像素）+ 两档收起态，localStorage 持久化。
 * 默认宽度是 CSS 表达式 ⇒ 拖拽起点要量一次 DOM（`railRef`）。
 */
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
    /** 切换收起态（收起 = 0px、整栏不渲染；宽度保留，展开恢复原宽）；立即持久化 */
    toggleCollapse: () => rail.commit((prev) => ({ ...prev, collapsed: !prev.collapsed })),
    /** 切换右侧详情收起态（不渲染详情列、rail 吸收全宽、不改存宽度）；立即持久化 */
    toggleDetail: () =>
      rail.commit((prev) => ({ ...prev, detailCollapsed: !prev.detailCollapsed })),
  };
}
