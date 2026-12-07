// 剧情推演 rail 宽度与收起态 hook（DESIGN.md `deduction-page`「宽度与收起」）：
// - 桌面态（≥1024px）默认宽度 = max(280px, 中栏 1/3)：写成 CSS（`width` 的百分比按 flex 容器解析），
//   布局自己算，不测中栏像素；**首次拖拽后**才变像素值
// - 拖拽区间 240–480px（推演 rail 只有两行文字，不需要大纲页那么宽），可收起为 0px（宽度保留、展开恢复）
// - 宽度 / 收起态持久化 localStorage（key ai-editor:deduction-rail，全局一份、不随书）
// - 拖拽期间（moveResize）只更新内存态，结束（endResize）时一次写入 localStorage；收起 / 展开立即写
// - 纯函数（defaultDeductionRailLayout / parseDeductionRailLayout）从 hook 抽出供测试；hook 本体依赖
//   window，SSR 回退默认
//
// 与 `use-outline-rail` 的差别：本页右侧工作台不折叠（K8 页头没有右侧详情开关）⇒ 只有一档收起，
// 持久化形状是 `{ width, collapsed }` 两字段（不做 `detailCollapsed`）。
// 拖拽机 / 存储读写 / 跨断点清理 = `use-persisted-rail`（本文件只声明本页的形状与区间）。
import { usePersistedRail } from "./use-persisted-rail";
import { clampPanelWidth } from "./use-panels";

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

/** 默认布局（无持久化 / 解析失败时） */
export function defaultDeductionRailLayout(): DeductionRailLayout {
  return { width: null, collapsed: false };
}

/**
 * 解析持久化 JSON（localStorage 防御）：
 * - null / 空串 / 非法 JSON / 非对象 / 数组 → 整体回退默认
 * - 宽度缺失 / 非有限数值 → 回到默认宽度（只丢宽度，不丢收起态）；越界按 [min, max] 取整收敛
 * - 收起态仅严格 true 生效（其他值 / 旧存储缺字段按 false）
 */
export function parseDeductionRailLayout(raw: string | null): DeductionRailLayout {
  if (!raw) return defaultDeductionRailLayout();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return defaultDeductionRailLayout();
  }
  if (typeof data !== "object" || data === null || Array.isArray(data))
    return defaultDeductionRailLayout();
  const rec = data as Record<string, unknown>;
  const width = rec.width;
  return {
    width:
      typeof width === "number" && Number.isFinite(width)
        ? clampPanelWidth(width, DEDUCTION_RAIL_MIN_WIDTH, DEDUCTION_RAIL_MAX_WIDTH)
        : null,
    collapsed: rec.collapsed === true,
  };
}

/**
 * rail 状态 hook：宽度（CSS 默认值或像素）+ 收起态，localStorage 持久化。
 * 默认宽度是 CSS 表达式 ⇒ 拖拽起点要量一次 DOM（`railRef`）。
 */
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
