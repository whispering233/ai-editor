// 剧情推演 rail 宽度与收起态 hook（契约 = `docs/ui/DESIGN.md` `deduction-page`「宽度与收起」）：
// 默认宽度 / 区间 / 持久化 key 都由本文件的常量给出（`DEDUCTION_RAIL_*`，key 清单见 `docs/design/config.md`）；**首次拖拽后**才从 CSS 默认宽变像素值。
// 拖拽期间只更新内存态、结束一次写存储，收起 / 展开立即写——拖拽机 / 存储 / 跨断点清理 / 布局解析 = `use-persisted-rail`。
// 与 `use-outline-rail` 的差别：本页右侧工作台不折叠 ⇒ 只有一档收起，持久化形状是 `{ width, collapsed }`（不做 `detailCollapsed`）。
import { createRailLayout, usePersistedRail } from "./use-persisted-rail";

/** localStorage key（唯一 key，勿手抄字面量） */
export const DEDUCTION_RAIL_STORAGE_KEY = "ai-editor:deduction-rail";
/** 默认宽度（尚未拖拽过）：中栏 1/3，保底 280px */
export const DEDUCTION_RAIL_DEFAULT_WIDTH_CSS = "max(280px, calc(100% / 3))";
/** 拖拽下限（推演名 + 「N 轮」右端计数仍可读） */
export const DEDUCTION_RAIL_MIN_WIDTH = 240;
/** 拖拽上限（再宽挤压三列工作台） */
export const DEDUCTION_RAIL_MAX_WIDTH = 480;

export interface DeductionRailLayout {
  /** 像素宽度；null = 未拖拽过的默认宽度（见 `DEDUCTION_RAIL_DEFAULT_WIDTH_CSS`） */
  width: number | null;
  /** 收起：整栏不渲染，工作台吸收全宽（宽度保留，展开恢复原宽） */
  collapsed: boolean;
}

const deductionRailLayout = createRailLayout({
  min: DEDUCTION_RAIL_MIN_WIDTH,
  max: DEDUCTION_RAIL_MAX_WIDTH,
});

/** 默认布局（无持久化 / 解析失败时）：不写像素宽度、收起态关 */
export const defaultDeductionRailLayout: () => DeductionRailLayout =
  deductionRailLayout.defaultLayout;

/** 解析持久化 JSON（防御口径 = `createRailLayout`）：坏值整体回退默认，宽度缺失 / 非有限只丢宽度，越界按 [min, max] 取整收敛，收起态仅严格 true 生效。 */
export const parseDeductionRailLayout: (raw: string | null) => DeductionRailLayout =
  deductionRailLayout.parse;

/** rail 状态 hook：宽度（CSS 默认值或像素）+ 收起态，localStorage 持久化。默认宽度是 CSS 表达式 ⇒ 拖拽起点要量一次 DOM（`railRef`）。 */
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
    /** 切换收起态（收起 = 0px、整栏不渲染；宽度保留，展开恢复原宽）；立即持久化 */
    toggleCollapse: () => rail.commit((prev) => ({ ...prev, collapsed: !prev.collapsed })),
  };
}
