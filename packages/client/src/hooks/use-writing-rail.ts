// 写作页卷章导航栏宽度与收起态 hook（DESIGN.md `writing-page`「宽度与收起」）：
// - 桌面态（≥1024px）宽度为像素（默认 240，拖拽区间 200–480），可收起为 0px；宽度保留、展开恢复原宽
// - 右侧详情收起（detailCollapsed）= 详情列不渲染、rail 吸收全宽、不改存宽度、不自动展开
// - 宽度 / 两档收起态持久化 localStorage（key ai-editor:writing-rail，全局一份、不随书；不进项目文件）
// - 拖拽期间（moveResize）只更新内存态，结束（endResize）时一次写入 localStorage
// - 纯函数（defaultWritingRailLayout / parseWritingRailLayout）从 hook 抽出供测试；hook 本体依赖 window，node 环境不渲染
// - 拖拽机 / 存储读写 / 跨断点清理 = `use-persisted-rail`（本文件只声明本页的形状与区间）
import { usePersistedRail } from "./use-persisted-rail";

/** localStorage key（唯一 key，勿手抄字面量） */
export const WRITING_RAIL_STORAGE_KEY = "ai-editor:writing-rail";
/** 默认宽度（DESIGN 登记档） */
export const WRITING_RAIL_DEFAULT_WIDTH = 240;
/** 拖拽下限（章名与字数仍可读） */
export const WRITING_RAIL_MIN_WIDTH = 200;
/** 拖拽上限（再宽挤压正文列） */
export const WRITING_RAIL_MAX_WIDTH = 480;

export interface WritingRailLayout {
  width: number;
  /** 卷章导航栏（左栏）收起：整栏不渲染，正文列吸收宽度 */
  collapsed: boolean;
  /** 右侧详情收起：正文列不渲染、rail 吸收全宽（URL 选中保留，不自动展开） */
  detailCollapsed: boolean;
}

/** 默认布局（无持久化 / 解析失败时） */
export function defaultWritingRailLayout(): WritingRailLayout {
  return { width: WRITING_RAIL_DEFAULT_WIDTH, collapsed: false, detailCollapsed: false };
}

/**
 * 解析持久化 JSON（localStorage 防御）：
 * - null / 空串 / 非法 JSON / 非对象 / 数组 / width 缺失或非有限数值 → 整体回退默认
 * - 宽度按 [min, max] 静态收敛（越界取整收敛）；两档收起态仅严格 true 生效（其他值 / 缺字段按 false）
 */
export function parseWritingRailLayout(raw: string | null): WritingRailLayout {
  if (!raw) return defaultWritingRailLayout();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return defaultWritingRailLayout();
  }
  if (typeof data !== "object" || data === null || Array.isArray(data))
    return defaultWritingRailLayout();
  const rec = data as Record<string, unknown>;
  const width = rec.width;
  if (typeof width !== "number" || !Number.isFinite(width)) return defaultWritingRailLayout();
  return {
    width: clampWritingWidth(width),
    collapsed: rec.collapsed === true,
    detailCollapsed: rec.detailCollapsed === true,
  };
}

/** 宽度夹逼（parse 与拖拽共用同一对区间；区间单源 = 本文件的三个常量） */
function clampWritingWidth(width: number): number {
  return Math.min(WRITING_RAIL_MAX_WIDTH, Math.max(WRITING_RAIL_MIN_WIDTH, Math.round(width)));
}

/**
 * 写作页 rail 状态 hook：宽度 + 两档收起态，localStorage 持久化。
 * 宽度恒为像素（没有「未拖拽过」的 CSS 默认态），故拖拽起点直接取 layout。
 */
export function useWritingRail(desktop: boolean) {
  const rail = usePersistedRail<WritingRailLayout>({
    storageKey: WRITING_RAIL_STORAGE_KEY,
    parse: parseWritingRailLayout,
    desktop,
    min: WRITING_RAIL_MIN_WIDTH,
    max: WRITING_RAIL_MAX_WIDTH,
    startWidth: (layout) => layout.width,
    withWidth: (layout, width) => ({ ...layout, width }),
  });

  return {
    layout: rail.layout,
    resizing: rail.resizing,
    startResize: rail.startResize,
    moveResize: rail.moveResize,
    endResize: rail.endResize,
    /** 切换收起态（收起 = 0px、整栏不渲染；宽度保留，展开恢复原宽）；立即持久化 */
    toggleCollapse: () => rail.commit((prev) => ({ ...prev, collapsed: !prev.collapsed })),
    /** 切换右侧详情收起态（正文列不渲染、rail 吸收全宽、不改存宽度）；立即持久化 */
    toggleDetail: () =>
      rail.commit((prev) => ({ ...prev, detailCollapsed: !prev.detailCollapsed })),
  };
}
