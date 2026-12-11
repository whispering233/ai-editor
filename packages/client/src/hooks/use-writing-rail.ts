// 写作页卷章导航栏宽度与收起态 hook（契约 = DESIGN.md `writing-page`「宽度与收起」）：
// 默认宽度 / 区间 / 持久化 key 都由本文件常量给出（`WRITING_RAIL_*`）；两档收起——左栏收起 = 整栏不渲染，详情收起 = 正文列不渲染 + rail 吸收全宽、不改存宽度、不自动展开。
// 拖拽期间只更新内存态、结束一次写存储；拖拽机 / 存储读写 / 跨断点清理 = `use-persisted-rail`。
import { useEffect, useRef, useState } from "react";
import { usePersistedRail } from "./use-persisted-rail";
import { MIDDLE_MIN_WIDTH } from "./use-panels";

/** localStorage key（唯一 key，勿手抄字面量） */
export const WRITING_RAIL_STORAGE_KEY = "ai-editor:writing-rail";
/** 默认宽度（DESIGN 登记档） */
export const WRITING_RAIL_DEFAULT_WIDTH = 240;
/** 拖拽下限（章名与字数仍可读） */
export const WRITING_RAIL_MIN_WIDTH = 200;
/** 拖拽上限（再宽挤压正文列） */
export const WRITING_RAIL_MAX_WIDTH = 480;

/** 正文列最小宽（中栏内部保底，2026-12）：由 `MIDDLE_MIN_WIDTH` **派生**——同一把可读宽度尺子，
 * 不另起数字（中栏保底算的是列盒宽，本常量也按列盒宽计，48px 内边距同属列内）。 */
export const WRITING_CONTENT_MIN_WIDTH = MIDDLE_MIN_WIDTH;

/** rail 让位回差（像素）：宽于「最小宽 + 回差」才自动恢复，防阈值附近抖动 */
export const WRITING_RAIL_YIELD_HYSTERESIS = 24;

/** rail 可见时右边界拖拽手柄宽（`ResizeHandle` 的 w-1.5）；算可用宽时要扣掉 */
const RESIZE_HANDLE_WIDTH = 6;

/** rail 拖拽上限：中栏宽 − 正文最小宽（更中间距不足时不低于 rail 下限，让拖拽先失效） */
export function writingRailMaxWidth(middleWidth: number | null): number {
  if (middleWidth === null) return WRITING_RAIL_MAX_WIDTH;
  return Math.max(WRITING_RAIL_MIN_WIDTH, Math.min(WRITING_RAIL_MAX_WIDTH, middleWidth - WRITING_CONTENT_MIN_WIDTH));
}

/**
 * 让位判据（纯函数，带回差）：可用宽 < `WRITING_CONTENT_MIN_WIDTH` → 让位；已让位则 ≥ 最小宽 + 回差才恢复。
 * **可用宽用 rail 偏好宽算**（不是渲染宽）：让位前后中栏宽不变，用渲染宽会让回差失效；详情列收起 / 未测到宽 → 不让位。
 */
export function resolveRailYield(input: {
  middleWidth: number | null;
  railWidth: number;
  detailCollapsed: boolean;
  yielded: boolean;
}): boolean {
  const { middleWidth, railWidth, detailCollapsed, yielded } = input;
  if (middleWidth === null || detailCollapsed) return false;
  const available = middleWidth - railWidth - RESIZE_HANDLE_WIDTH;
  if (yielded) return available < WRITING_CONTENT_MIN_WIDTH + WRITING_RAIL_YIELD_HYSTERESIS;
  return available < WRITING_CONTENT_MIN_WIDTH;
}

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
 * 解析持久化 JSON（localStorage 防御）：坏 JSON / 非对象 / 缺 width → 整体回退默认；
 * 宽度静态收敛到 [min, max]，两档收起态仅严格 true 生效（其他值 / 缺字段按 false）。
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

/** 写作页 rail 状态 hook：宽度 + 两档收起态，localStorage 持久化。宽度恒为像素（没有「未拖拽过」的 CSS 默认态），故拖拽起点直接取 layout。 */
export function useWritingRail(desktop: boolean, middleWidth: number | null = null) {
  // 瞬态让位（不持久化）：中栏放不下「rail + 正文最小宽」时，先让导航辅助退场；
  // 回差靠这份 state 锁存（纯函数只算「该不该让位」，锁存必须有记忆）。
  const [yielded, setYielded] = useState(false);
  // 手动优先：让位中点开关 = 显式展开。窗口宽度变化前不再自动让位（否则 effect 会立刻把它收回去，
  // 用户看到「点了没反应」）；窗口一变就清掉 override、重新按阈值判定。
  const [override, setOverride] = useState(false);
  const lastMiddleRef = useRef<number | null>(middleWidth);
  useEffect(() => {
    if (lastMiddleRef.current === middleWidth) return;
    lastMiddleRef.current = middleWidth;
    setOverride(false);
  }, [middleWidth]);
  const maxWidth = writingRailMaxWidth(middleWidth);
  const rail = usePersistedRail<WritingRailLayout>({
    storageKey: WRITING_RAIL_STORAGE_KEY,
    parse: parseWritingRailLayout,
    desktop,
    min: WRITING_RAIL_MIN_WIDTH,
    max: maxWidth,
    // 起点取**渲染宽**（已按动态上限收敛）：存的是 480、实际画 280 时，拖拽不能从 480 起跳
    startWidth: (layout) => Math.min(layout.width, maxWidth),
    withWidth: (layout, width) => ({ ...layout, width }),
  });

  useEffect(() => {
    if (override) return;
    setYielded((prev) =>
      resolveRailYield({
        middleWidth,
        railWidth: rail.layout.width,
        detailCollapsed: rail.layout.detailCollapsed,
        yielded: prev,
      }),
    );
  }, [middleWidth, rail.layout.width, rail.layout.detailCollapsed, override]);

  /** 渲染宽：持久化值可能超过当前动态上限（换小窗后）——渲染前收敛，不改存值 */
  const width = Math.min(rail.layout.width, maxWidth);

  return {
    /** 对外的 layout：`collapsed` 是**有效可见性**（偏好收起 ∪ 瞬态让位）——
     *  开关的 `aria-expanded` 与「详情列是否让位」都按它判；宽度仍用 `width`（已按上限收敛）。 */
    layout: { ...rail.layout, collapsed: rail.layout.collapsed || yielded },
    /** 按当前中栏宽收敛后的渲染宽（拖拽上限同时生效） */
    width,
    maxWidth,
    /** 瞬态让位中（不是用户偏好；点开关 = 手动展开并清除它） */
    yielded,
    resizing: rail.resizing,
    startResize: rail.startResize,
    moveResize: rail.moveResize,
    endResize: rail.endResize,
    /** 切换收起态（收起 = 0px、整栏不渲染；宽度保留，展开恢复原宽）；立即持久化 */
    toggleCollapse: () => {
      // 手动优先：让位中点它 = 清除自动态并确保展开（最小宽是默认保底，不是不可违反的上限）
      if (yielded) {
        setOverride(true);
        setYielded(false);
        if (rail.layout.collapsed) rail.commit((prev) => ({ ...prev, collapsed: false }));
        return;
      }
      rail.commit((prev) => ({ ...prev, collapsed: !prev.collapsed }));
    },
    /** 切换右侧详情收起态（正文列不渲染、rail 吸收全宽、不改存宽度）；立即持久化 */
    toggleDetail: () =>
      rail.commit((prev) => ({ ...prev, detailCollapsed: !prev.detailCollapsed })),
  };
}
