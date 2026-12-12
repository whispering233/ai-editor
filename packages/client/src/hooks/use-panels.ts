import { useEffect, useRef, useState } from "react";
import { useMediaQuery } from "./use-media-query";
import { readRailStorage, writeRailStorage } from "./use-persisted-rail";

export const SIDEBAR_MIN_WIDTH = 160;
export const SIDEBAR_MAX_WIDTH = 480;
export const CHAT_MIN_WIDTH = 240;
export const CHAT_MAX_WIDTH = 960;
export const MIDDLE_MIN_WIDTH = 320;
export const PANELS_STORAGE_KEY = "ai-editor:panels";
const DESKTOP_BREAKPOINT = 1024;
const FALLBACK_VIEWPORT = 1440;

export interface PanelLayout {
  sidebarWidth: number;
  chatWidth: number;
  collapsedSidebar: boolean;
  collapsedChat: boolean;
}

type SideKey = "sidebar" | "chat";

export function clampPanelWidth(width: number, min: number, max: number): number {
  return Math.round(Math.min(Math.max(width, min), max));
}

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

function getViewport(): number {
  if (typeof window === "undefined") return FALLBACK_VIEWPORT;
  const vp = window.innerWidth;
  return Number.isFinite(vp) && vp > 0 ? vp : FALLBACK_VIEWPORT;
}

export function usePanels() {
  const [layout, setLayout] = useState<PanelLayout>(() =>
    parsePanelLayout(readRailStorage(PANELS_STORAGE_KEY), getViewport()),
  );
  const [dragSide, setDragSide] = useState<SideKey | null>(null);
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const dragRef = useRef<{
    side: SideKey;
    startX: number;
    startWidth: number;
    lastX: number;
  } | null>(null);

  useEffect(() => {
    if (!isDesktop && dragRef.current !== null) {
      dragRef.current = null;
      setDragSide(null);
    }
  }, [isDesktop]);

  function dragWidth(drag: NonNullable<typeof dragRef.current>): number {
    const delta = drag.lastX - drag.startX;
    const [min, max] =
      drag.side === "sidebar"
        ? [SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH]
        : [CHAT_MIN_WIDTH, CHAT_MAX_WIDTH];
    const width = drag.side === "sidebar" ? drag.startWidth + delta : drag.startWidth - delta;
    return clampPanelWidth(width, min, max);
  }

  function startResize(side: SideKey, clientX: number) {
    const startWidth = side === "sidebar" ? layout.sidebarWidth : layout.chatWidth;
    dragRef.current = { side, startX: clientX, startWidth, lastX: clientX };
    setDragSide(side);
  }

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
