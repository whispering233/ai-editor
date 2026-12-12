export const STATS_PANEL_STORAGE_KEY = "ai-editor:stats-panel";
export const STATS_PANEL_WIDTH = 240;
export const STATS_PANEL_MARGIN = 8;
export const STATS_PANEL_ENTRY_INSET_END = 16;
export const STATS_PANEL_ENTRY_BOTTOM = 64;

export interface StatsPanelPosition {
  left: number;
  top: number;
}

export interface StatsPanelBox {
  width: number;
  height: number;
}

export function parseStatsPanelPosition(raw: string | null): StatsPanelPosition | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { left, top } = parsed as { left?: unknown; top?: unknown };
    if (typeof left !== "number" || typeof top !== "number") return null;
    if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
    if (left < 0 || top < 0) return null;
    return { left, top };
  } catch {
    return null;
  }
}

export function clampStatsPanelPosition(
  position: StatsPanelPosition,
  bounds: StatsPanelBox,
  size: StatsPanelBox,
): StatsPanelPosition {
  const maxLeft = Math.max(STATS_PANEL_MARGIN, bounds.width - size.width - STATS_PANEL_MARGIN);
  const maxTop = Math.max(
    STATS_PANEL_MARGIN,
    bounds.height - size.height - STATS_PANEL_ENTRY_BOTTOM,
  );
  return {
    left: Math.min(Math.max(position.left, STATS_PANEL_MARGIN), maxLeft),
    top: Math.min(Math.max(position.top, STATS_PANEL_MARGIN), maxTop),
  };
}

export function defaultStatsPanelPosition(
  bounds: StatsPanelBox,
  size: StatsPanelBox,
): StatsPanelPosition {
  return clampStatsPanelPosition(
    {
      left: bounds.width - size.width - STATS_PANEL_ENTRY_INSET_END,
      top: bounds.height - size.height - STATS_PANEL_ENTRY_BOTTOM,
    },
    bounds,
    size,
  );
}

export function resolveStatsPanelPosition(
  saved: StatsPanelPosition | null,
  bounds: StatsPanelBox,
  size: StatsPanelBox,
): StatsPanelPosition {
  if (saved === null) return defaultStatsPanelPosition(bounds, size);
  const inside =
    saved.left >= STATS_PANEL_MARGIN &&
    saved.top >= STATS_PANEL_MARGIN &&
    saved.left <= bounds.width - size.width - STATS_PANEL_MARGIN &&
    saved.top <= bounds.height - size.height - STATS_PANEL_ENTRY_BOTTOM;
  return inside ? saved : defaultStatsPanelPosition(bounds, size);
}

export function readStatsPanelPosition(): StatsPanelPosition | null {
  try {
    return parseStatsPanelPosition(globalThis.localStorage?.getItem(STATS_PANEL_STORAGE_KEY) ?? null);
  } catch {
    return null;
  }
}

export function writeStatsPanelPosition(position: StatsPanelPosition): void {
  try {
    globalThis.localStorage?.setItem(STATS_PANEL_STORAGE_KEY, JSON.stringify(position));
  } catch {
  }
}
export const STATS_HUD_STORAGE_KEY = "ai-editor:stats-hud";

export interface StatsHudPreference {
  enabled: boolean;
}

function defaultStatsHudPreference(): StatsHudPreference {
  return { enabled: true };
}

export function parseStatsHudPreference(raw: string | null): StatsHudPreference {
  if (raw === null) return defaultStatsHudPreference();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return defaultStatsHudPreference();
    const { enabled } = parsed as { enabled?: unknown };
    return typeof enabled === "boolean" ? { enabled } : defaultStatsHudPreference();
  } catch {
    return defaultStatsHudPreference();
  }
}

export function readStatsHudPreference(): StatsHudPreference {
  try {
    return parseStatsHudPreference(
      globalThis.localStorage?.getItem(STATS_HUD_STORAGE_KEY) ?? null,
    );
  } catch {
    return defaultStatsHudPreference();
  }
}

export function writeStatsHudPreference(preference: StatsHudPreference): void {
  try {
    globalThis.localStorage?.setItem(
      STATS_HUD_STORAGE_KEY,
      JSON.stringify({ enabled: preference.enabled }),
    );
  } catch {
  }
}
