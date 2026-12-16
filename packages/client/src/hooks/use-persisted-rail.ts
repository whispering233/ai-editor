import { useCallback, useEffect, useRef, useState } from "react";
import { clampPanelWidth } from "./use-panels";

interface DragSnapshot {
  startX: number;
  startWidth: number;
  lastX: number;
}

export function readRailStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeRailStorage(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

export interface RailLayoutShape {
  width: number | null;
  collapsed: boolean;
}

type RailLayoutOf<KExtra extends string> = RailLayoutShape & Record<KExtra, boolean>;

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
  storageKey: string;
  parse: (raw: string | null) => T;
  desktop: boolean;
  min: number;
  max: number;
  startWidth: (layout: T, rail: HTMLElement | null) => number;
  withWidth: (layout: T, width: number) => T;
  desktopOnlyEdits?: boolean;
}

export interface PersistedRail<T> {
  layout: T;
  resizing: boolean;
  railRef: React.RefObject<HTMLElement | null>;
  startResize: (clientX: number) => void;
  moveResize: (clientX: number) => void;
  endResize: () => void;
  commit: (recipe: (prev: T) => T) => void;
}

export function useStandardRail<T extends RailLayoutShape>(options: {
  storageKey: string;
  parse: (raw: string | null) => T;
  desktop: boolean;
  min: number;
  max: number;
  desktopOnlyEdits?: boolean;
}) {
  const rail = usePersistedRail<T>({
    ...options,
    startWidth: (_layout, el) => el?.getBoundingClientRect().width ?? options.min,
    withWidth: (layout, width) => ({ ...layout, width }),
  });
  return {
    ...rail,
    toggleCollapse: () => rail.commit((prev) => ({ ...prev, collapsed: !prev.collapsed })),
  };
}

export function usePersistedRail<T>(options: PersistedRailOptions<T>): PersistedRail<T> {
  const { storageKey, parse, desktop, min, max, startWidth, withWidth, desktopOnlyEdits } = options;

  const [layout, setLayout] = useState<T>(() => parse(readRailStorage(storageKey)));
  const [resizing, setResizing] = useState(false);
  const railRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<DragSnapshot | null>(null);

  const cfg = useRef({ parse, min, max, startWidth, withWidth, desktopOnlyEdits, storageKey });
  cfg.current = { parse, min, max, startWidth, withWidth, desktopOnlyEdits, storageKey };

  useEffect(() => {
    if (!desktop && dragRef.current !== null) {
      dragRef.current = null;
      setResizing(false);
    }
  }, [desktop]);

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
