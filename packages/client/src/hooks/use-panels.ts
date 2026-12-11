// 三栏工作台宽度与收起态 hook（契约 = DESIGN.md §Layout「三栏」）：
// 左/右栏像素宽可拖拽、可收起为 0px（AppShell 整栏不渲染、无窄条/占位，拖拽手柄同时隐藏）；中栏不可收起，保底 `MIDDLE_MIN_WIDTH`。
// 宽度与收起态持久化 localStorage（key `ai-editor:panels`，纯展示层不进数据文件；扁平形状见 `parsePanelLayout`）；
// 拖拽期间只更新内存态、结束一次写存储；纯函数（`clampPanelWidth` 系列）从 hook 抽出供测试，hook 本体依赖 window。
import { useEffect, useRef, useState } from "react";
import { useMediaQuery } from "./use-media-query";
import { readRailStorage, writeRailStorage } from "./use-persisted-rail";

/** 左栏宽度下限（Sidebar 内容紧凑布局 + truncate，160px 可用；仅约束拖拽与持久化值） */
export const SIDEBAR_MIN_WIDTH = 160;
/** 左栏宽度上限（与右栏 720 构成 2:3 对称设计区间 160:240 = 480:720） */
export const SIDEBAR_MAX_WIDTH = 480;
/** 右栏宽度下限（消息气泡 + 输入区可用） */
export const CHAT_MIN_WIDTH = 240;
/** 右栏宽度上限（**与比例挂钩**）：960 = 40% × 2400——默认按 40% 算，上限只要不在此区间就咬不到，于是 1600-2400 视口下默认严格 1:5:4（左 10% / 中 50% / 右 40%）；
 * 超过 2400 后由中栏吸收剩余（聊天列再宽无阅读收益，中栏变宽是想要的）。旧值 720 在 vp>1800 就开始吃比例（1920 实测右栏 37.5%）。 */
export const CHAT_MAX_WIDTH = 960;
/** 中栏保底宽度（内容页信息密度高，不可完全收起） */
export const MIDDLE_MIN_WIDTH = 320;
/** localStorage key */
export const PANELS_STORAGE_KEY = "ai-editor:panels";
/** 桌面断点（与 useMediaQuery 的 <1024px 抽屉断点一致）：更窄视口的默认宽度不参与布局 */
const DESKTOP_BREAKPOINT = 1024;
/** 兜底视口（SSR / window 异常时用，与常见桌面宽度一致） */
const FALLBACK_VIEWPORT = 1440;

export interface PanelLayout {
  sidebarWidth: number;
  chatWidth: number;
  collapsedSidebar: boolean;
  collapsedChat: boolean;
}

/** 拖拽目标侧：sidebar = 左|中 手柄（改左栏宽）；chat = 中|右 手柄（改右栏宽） */
type SideKey = "sidebar" | "chat";

/** clamp 到 [min, max] 并取整（拖拽产生的小数宽度收敛为整数，防 subpixel 渲染抖动） */
export function clampPanelWidth(width: number, min: number, max: number): number {
  return Math.round(Math.min(Math.max(width, min), max));
}

/**
 * 默认布局（无持久化 / 解析失败时）：按视口把 1:5:4 换算成像素——左 10%、右 40%，中栏吸收剩余；
 * 换算值先收敛到两侧可读区间（存储值即渲染值，避免「存 144 渲染 160」的偏差），窄视口直接给最小可读宽。
 */
export function defaultPanelLayout(viewport: number): PanelLayout {
  const vp = Number.isFinite(viewport) && viewport > 0 ? viewport : FALLBACK_VIEWPORT;
  return {
    sidebarWidth:
      vp < DESKTOP_BREAKPOINT
        ? SIDEBAR_MIN_WIDTH
        : clampPanelWidth(vp * 0.1, SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH),
    chatWidth:
      vp < DESKTOP_BREAKPOINT
        ? CHAT_MIN_WIDTH
        : clampPanelWidth(vp * 0.4, CHAT_MIN_WIDTH, CHAT_MAX_WIDTH),
    collapsedSidebar: false,
    collapsedChat: false,
  };
}

/**
 * 解析持久化 JSON（localStorage 防御）：坏 JSON / 非对象 / 缺宽度字段 / 类型错 → 整体回退默认；
 * 宽度静态收敛到 [min, max]（视口溢出交给 flex shrink + minWidth），收起态仅严格 true 生效。
 */
export function parsePanelLayout(raw: string | null, viewport: number): PanelLayout {
  if (!raw) return defaultPanelLayout(viewport);
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return defaultPanelLayout(viewport);
  }
  if (typeof data !== "object" || data === null || Array.isArray(data))
    return defaultPanelLayout(viewport);
  const rec = data as Record<string, unknown>;
  const sidebarWidth = rec.sidebarWidth;
  const chatWidth = rec.chatWidth;
 // 任一宽度字段缺失/非有限数值 → 整体回退默认（形状不符视为脏数据，不做部分恢复）
  if (
    typeof sidebarWidth !== "number" ||
    !Number.isFinite(sidebarWidth) ||
    typeof chatWidth !== "number" ||
    !Number.isFinite(chatWidth)
  ) {
    return defaultPanelLayout(viewport);
  }
  return {
    sidebarWidth: clampPanelWidth(sidebarWidth, SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH),
    chatWidth: clampPanelWidth(chatWidth, CHAT_MIN_WIDTH, CHAT_MAX_WIDTH),
    collapsedSidebar: rec.collapsedSidebar === true,
    collapsedChat: rec.collapsedChat === true,
  };
}

/** 安全读取视口宽度（SSR / 测试 window stub 无 innerWidth 时回退默认，防 NaN 污染状态） */
function getViewport(): number {
  if (typeof window === "undefined") return FALLBACK_VIEWPORT;
  const vp = window.innerWidth;
  return Number.isFinite(vp) && vp > 0 ? vp : FALLBACK_VIEWPORT;
}

/** 三栏面板状态 hook：宽度（像素）+ 收起态，localStorage 持久化。拖拽采用「起始快照 + 增量」模型：startResize 记录起点，
 * moveResize 每帧只更新内存态， endResize 用函数式更新保证取到最新宽度后一次写入存储 */
export function usePanels() {
  const [layout, setLayout] = useState<PanelLayout>(() =>
    parsePanelLayout(readRailStorage(PANELS_STORAGE_KEY), getViewport()),
  );
  const [dragSide, setDragSide] = useState<SideKey | null>(null);
  const isDesktop = useMediaQuery("(min-width: 1024px)");
 // 拖拽起点快照（pointerdown 记录；move/up 期间由手柄持续回调，移出窗口也不丢事件）
  const dragRef = useRef<{
    side: SideKey;
    startX: number;
    startWidth: number;
    lastX: number;
  } | null>(null);

 // 跨断点清理：拖拽中视口缩至 <1024px 时手柄卸载（pointer capture 随之释放），pointerup 不再路由到手柄 → endResize 永不触发；
 // 此处兜底清拖拽态，防 dragSide 残留（select-none 永久生效 + 手柄 active 高亮）。
  useEffect(() => {
    if (!isDesktop && dragRef.current !== null) {
      dragRef.current = null;
      setDragSide(null);
    }
  }, [isDesktop]);

 /** 拖拽宽度计算：起点 + 增量，静态 [min, max] 收敛（视口收缩由 flex shrink + minWidth 兜底） */
  function dragWidth(drag: NonNullable<typeof dragRef.current>): number {
    const delta = drag.lastX - drag.startX;
    const [min, max] =
      drag.side === "sidebar"
        ? [SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH]
        : [CHAT_MIN_WIDTH, CHAT_MAX_WIDTH];
 // 左柄（sidebar）= 左栏右边界：右拖变宽（delta）；右柄（chat）= 右栏左边界：左拖变宽（delta）。
 // 两者语义一致——手柄即栏边界，拖到哪边界到哪（边界跟随指针）
    const width = drag.side === "sidebar" ? drag.startWidth + delta : drag.startWidth - delta;
    return clampPanelWidth(width, min, max);
  }

 /** 开始拖拽（手柄 pointerdown）：记录起点快照，标记拖拽侧（AppShell 据此禁文本选择） */
  function startResize(side: SideKey, clientX: number) {
    const startWidth = side === "sidebar" ? layout.sidebarWidth : layout.chatWidth;
    dragRef.current = { side, startX: clientX, startWidth, lastX: clientX };
    setDragSide(side);
  }

 /** 拖拽中（手柄 pointermove）：增量更新内存态，不写 localStorage */
  function moveResize(side: SideKey, clientX: number) {
    const drag = dragRef.current;
    if (!drag || drag.side !== side) return;
    drag.lastX = clientX;
    const next = dragWidth(drag);
    setLayout((prev) => ({
      ...prev,
      ...(side === "sidebar" ? { sidebarWidth: next } : { chatWidth: next }),
    }));
  }

 /** 拖拽结束（手柄 pointerup / pointercancel）：取最新宽度一次写入存储，清拖拽态 */
  function endResize() {
    const drag = dragRef.current;
    if (!drag) return;
    const next = dragWidth(drag);
    dragRef.current = null;
    setDragSide(null);
    setLayout((prev) => {
      const nextLayout = {
        ...prev,
        ...(drag.side === "sidebar" ? { sidebarWidth: next } : { chatWidth: next }),
      };
      writeRailStorage(PANELS_STORAGE_KEY, nextLayout);
      return nextLayout;
    });
  }

 /** 切换收起态（收起 = 0px 整栏不渲染；宽度保留，展开恢复原宽）；立即持久化 */
  function toggleCollapse(side: SideKey) {
    setLayout((prev) => {
      const next =
        side === "sidebar"
          ? { ...prev, collapsedSidebar: !prev.collapsedSidebar }
          : { ...prev, collapsedChat: !prev.collapsedChat };
      writeRailStorage(PANELS_STORAGE_KEY, next);
      return next;
    });
  }

  return { layout, isDesktop, dragSide, toggleCollapse, startResize, moveResize, endResize };
}
