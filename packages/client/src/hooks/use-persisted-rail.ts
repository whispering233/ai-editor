// 侧栏（rail）宽度与收起态的公共实现（2026-12 收敛）
//
// 五个 rail hook（`use-panels` / `use-outline-rail` / `use-setting-rail` / `use-deduction-rail` /
// `use-writing-rail`）此前各写一份 readStorage / writeStorage / 拖拽机 / 跨断点清理，连注释都是同一句。
// 本模块收口其中**形状相同**的那部分：
// - localStorage 读写（隐私模式 / SSR / 配额失败一律静默回退，纯展示偏好）
// - 「起始快照 + 增量」拖拽机（startResize / moveResize / endResize）：move 只更新内存，end 一次写存储
// - 跨断点清理：拖拽中视口缩到 <1024px 时手柄卸载、pointerup 不再到达它 ⇒ 兜底清拖拽态
// - 收起 / 展开这类「改一次就落盘」的提交：`commit(recipe)`
// - 同形 layout 的默认值与持久化解析（`createRailLayout` 工厂：大纲 / 设定 / 推演三栏共用一份防御口径）
//
// **不收**的部分（有意保留在各自 hook 里）：
// - `use-panels` 的双栏 `side` 键控（两个宽度、两个手柄方向、视口相关的 parse）——它与 rail 不是同一种形状
// - 各页的默认宽度 CSS、上下限、额外收起字段（布局形状的退化口径归 `createRailLayout`）
// - 写作栏的 parse（宽度缺省即整体回退默认的起点口径、让位判定）——与其余三栏不是同一种退化语义
//
// 口径边界：本模块**不决定**能不能写（`canPersist` 由调用点给，setting rail 用 `desktop` 作闸门）；
// 也不做数值夹逼（夹逼在 parse 与 `clampWidth` 里，区间仍归调用点的常量）。

import { useCallback, useEffect, useRef, useState } from "react";
import { clampPanelWidth } from "./use-panels";

/** 拖拽起点快照（pointerdown 记录；move/up 期间由手柄持续回调，移出窗口也不丢事件） */
interface DragSnapshot {
  startX: number;
  startWidth: number;
  lastX: number;
}

/**
 * 安全读取 localStorage：SSR / 隐私模式 / 抛错 → null（调用方的 parse 回退默认）。
 * key 由调用点给（每个 rail 一个，勿手抄字面量）。
 */
export function readRailStorage(key: string): string | null {
  if (typeof window === "undefined") return null; // SSR / node 环境防御
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 写入 localStorage：配额 / 隐私模式失败静默（偏好丢失不影响功能） */
export function writeRailStorage(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 忽略：纯展示层偏好，写失败不影响功能
  }
}

/** rail 布局的公共形状：像素宽度（null = 未拖拽过，用 CSS 默认宽度）+ 主栏收起态 */
export interface RailLayoutShape {
  width: number | null;
  collapsed: boolean;
}

/** 工厂产出的 layout 形状 = 公共形状 + 额外收起字段（`detailCollapsed` 等，由 `KExtra` 附加） */
type RailLayoutOf<KExtra extends string> = RailLayoutShape & Record<KExtra, boolean>;

/**
 * 同形 rail 布局（大纲 / 设定 / 推演）的 `{ defaultLayout, parse }` 工厂——三栏此前各写一份完整解析，
 * 防御口径只留这一份：坏 JSON / 非对象 / 数组 → 整体回退默认；宽度缺失或非有限 → 只丢宽度；
 * 越界按 [min, max] 取整；收起字段仅严格 true 生效。`extraCollapseFields` = `collapsed` 之外的
 * 额外收起字段（不传 = 只有一档）。
 */
export function createRailLayout<KExtra extends string = never>({
  min,
  max,
  extraCollapseFields = [],
}: {
  min: number;
  max: number;
  extraCollapseFields?: readonly KExtra[];
}): {
  defaultLayout: () => RailLayoutOf<KExtra>;
  parse: (raw: string | null) => RailLayoutOf<KExtra>;
} {
  /** 收起字段取值表（键集合由调用点给；无 `value` = 默认 false，parse 传 `rec` 逐键判定） */
  const collapseFields = (value: Record<string, unknown> = {}): Record<KExtra, boolean> =>
    Object.fromEntries(extraCollapseFields.map((key) => [key, value[key] === true])) as Record<
      KExtra,
      boolean
    >;

  function defaultLayout(): RailLayoutOf<KExtra> {
    return { width: null, collapsed: false, ...collapseFields() };
  }

  function parse(raw: string | null): RailLayoutOf<KExtra> {
    let data: unknown = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      data = null;
    }
    if (typeof data !== "object" || data === null || Array.isArray(data)) return defaultLayout();
    const rec = data as Record<string, unknown>;
    const width = rec.width;
    return {
      width:
        typeof width === "number" && Number.isFinite(width)
          ? clampPanelWidth(width, min, max)
          : null,
      collapsed: rec.collapsed === true,
      ...collapseFields(rec),
    };
  }

  return { defaultLayout, parse };
}

export interface PersistedRailOptions<T> {
  /** localStorage key（每栏一个） */
  storageKey: string;
  /** 解析持久化 JSON（防御口径归调用点：宽度缺失 / 坏 JSON 如何退化；同形三栏走 `createRailLayout`） */
  parse: (raw: string | null) => T;
  /** 桌面态（≥1024px）：既是跨断点清理的判据，也是 `desktopOnlyEdits` 的闸门 */
  desktop: boolean;
  min: number;
  max: number;
  /** 拖拽起点宽度：CSS 默认宽度的栏量 DOM（`railRef`），像素宽度的栏直接取 layout */
  startWidth: (layout: T, rail: HTMLElement | null) => number;
  /** 把拖拽算出的宽度写回 layout（不写存储） */
  withWidth: (layout: T, width: number) => T;
  /** true = 窄屏拒绝开始拖拽、也不写存储（setting rail 的既有口径） */
  desktopOnlyEdits?: boolean;
}

export interface PersistedRail<T> {
  layout: T;
  /** 拖拽中（页面据此禁文本选择） */
  resizing: boolean;
  /** 挂到 rail 根元素上（只有 `startWidth` 需要量 DOM 的栏用得上，其余可忽略） */
  railRef: React.RefObject<HTMLElement | null>;
  startResize: (clientX: number) => void;
  moveResize: (clientX: number) => void;
  endResize: () => void;
  /** 就地改 layout 并立即持久化（收起 / 展开这类一次点击一次落盘的动作） */
  commit: (recipe: (prev: T) => T) => void;
}

/**
 * rail 状态 hook：layout 持久化 + 拖拽机 + 跨断点清理。
 * 拖拽采用「起始快照 + 增量」模型：`startResize` 记录起点与起始宽，`moveResize` 每帧只更新内存态，
 * `endResize` 用最新指针位置算最终宽度并**一次**写入存储（不依赖可能尚未渲染的 state）。
 */
export function usePersistedRail<T>(options: PersistedRailOptions<T>): PersistedRail<T> {
  const { storageKey, parse, desktop, min, max, startWidth, withWidth, desktopOnlyEdits } = options;

  const [layout, setLayout] = useState<T>(() => parse(readRailStorage(storageKey)));
  const [resizing, setResizing] = useState(false);
  const railRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<DragSnapshot | null>(null);

  // 回调 / 区间放 ref：它们只在事件回调里读，不该让每次渲染都重建事件函数（也不必进依赖）。
  const cfg = useRef({ parse, min, max, startWidth, withWidth, desktopOnlyEdits, storageKey });
  cfg.current = { parse, min, max, startWidth, withWidth, desktopOnlyEdits, storageKey };

  // 跨断点清理：拖拽中视口缩到 <1024px ⇒ 手柄卸载、pointer capture 释放，pointerup 不再到达手柄；
  // 兜底清拖拽态，避免根容器 select-none 永久生效。
  useEffect(() => {
    if (!desktop && dragRef.current !== null) {
      dragRef.current = null;
      setResizing(false);
    }
  }, [desktop]);

  /** 拖拽宽度计算：起点 + 增量（手柄 = rail 右边界，右拖变宽），静态 [min, max] 收敛 */
  const dragWidth = useCallback((drag: DragSnapshot): number => {
    return clampPanelWidth(
      drag.startWidth + (drag.lastX - drag.startX),
      cfg.current.min,
      cfg.current.max,
    );
  }, []);

  const startResize = useCallback(
    (clientX: number) => {
      if (cfg.current.desktopOnlyEdits === true && !desktop) return;
      const start = cfg.current.startWidth(layout, railRef.current);
      dragRef.current = { startX: clientX, startWidth: start, lastX: clientX };
      setResizing(true);
    },
    [desktop, layout],
  );

  const moveResize = useCallback(
    (clientX: number) => {
      const drag = dragRef.current;
      if (!drag) return;
      drag.lastX = clientX;
      const width = dragWidth(drag);
      setLayout((prev) => cfg.current.withWidth(prev, width));
    },
    [dragWidth],
  );

  const endResize = useCallback(() => {
    const drag = dragRef.current;
    if (!drag) return;
    const width = dragWidth(drag);
    dragRef.current = null;
    setResizing(false);
    setLayout((prev) => {
      const next = cfg.current.withWidth(prev, width);
      if (cfg.current.desktopOnlyEdits !== true || desktop) {
        writeRailStorage(cfg.current.storageKey, next);
      }
      return next;
    });
  }, [desktop, dragWidth]);

  /** 就地改 layout 并立即持久化（收起 / 展开） */
  const commit = useCallback(
    (recipe: (prev: T) => T) => {
      setLayout((prev) => {
        const next = recipe(prev);
        if (cfg.current.desktopOnlyEdits !== true || desktop) {
          writeRailStorage(cfg.current.storageKey, next);
        }
        return next;
      });
    },
    [desktop],
  );

  return { layout, resizing, railRef, startResize, moveResize, endResize, commit };
}
