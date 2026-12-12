import { useSyncExternalStore } from "react";

export const ENTITY_HIGHLIGHT_PREFS_KEY = "ai-editor:entity-highlight";

export interface EntityHighlightPrefs {
  enabled: boolean;
}

export const DEFAULT_ENTITY_HIGHLIGHT_PREFS: EntityHighlightPrefs = { enabled: true };

export function parseEntityHighlightPrefs(raw: string | null | undefined): EntityHighlightPrefs {
  if (raw === null || raw === undefined) return DEFAULT_ENTITY_HIGHLIGHT_PREFS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return DEFAULT_ENTITY_HIGHLIGHT_PREFS;
    const enabled = (parsed as { enabled?: unknown }).enabled;
    return { enabled: typeof enabled === "boolean" ? enabled : true };
  } catch {
    return DEFAULT_ENTITY_HIGHLIGHT_PREFS;
  }
}

export function readEntityHighlightPrefs(): EntityHighlightPrefs {
  try {
    return parseEntityHighlightPrefs(globalThis.localStorage?.getItem(ENTITY_HIGHLIGHT_PREFS_KEY));
  } catch {
    return DEFAULT_ENTITY_HIGHLIGHT_PREFS;
  }
}

let current: EntityHighlightPrefs | null = null;
const listeners = new Set<() => void>();

function snapshot(): EntityHighlightPrefs {
  current ??= readEntityHighlightPrefs();
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function writeEntityHighlightPrefs(patch: Partial<EntityHighlightPrefs>): void {
  current = { ...snapshot(), ...patch };
  try {
    globalThis.localStorage?.setItem(ENTITY_HIGHLIGHT_PREFS_KEY, JSON.stringify(current));
  } catch {
  }
  for (const listener of listeners) listener();
}

export function useEntityHighlightPrefs(): {
  prefs: EntityHighlightPrefs;
  setPref: <K extends keyof EntityHighlightPrefs>(key: K, value: EntityHighlightPrefs[K]) => void;
} {
  const prefs = useSyncExternalStore(subscribe, snapshot, snapshot);
  return {
    prefs,
    setPref: (key, value) =>
      writeEntityHighlightPrefs({ [key]: value } as Partial<EntityHighlightPrefs>),
  };
}
