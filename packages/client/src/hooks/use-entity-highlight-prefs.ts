import { createPrefStore, parseLocalObject } from "../lib/local-pref";
import { usePrefStore, type PrefHook } from "./use-pref-store";

export const ENTITY_HIGHLIGHT_PREFS_KEY = "ai-editor:entity-highlight";

export interface EntityHighlightPrefs {
  enabled: boolean;
}

export const DEFAULT_ENTITY_HIGHLIGHT_PREFS: EntityHighlightPrefs = { enabled: true };

export function parseEntityHighlightPrefs(raw: string | null | undefined): EntityHighlightPrefs {
  const parsed = parseLocalObject(raw ?? null);
  if (parsed === null) return DEFAULT_ENTITY_HIGHLIGHT_PREFS;
  const enabled = parsed.enabled;
  return { enabled: typeof enabled === "boolean" ? enabled : true };
}

const prefStore = createPrefStore<EntityHighlightPrefs>(
  ENTITY_HIGHLIGHT_PREFS_KEY,
  parseEntityHighlightPrefs,
);

export function readEntityHighlightPrefs(): EntityHighlightPrefs {
  return prefStore.read();
}

export function writeEntityHighlightPrefs(patch: Partial<EntityHighlightPrefs>): void {
  prefStore.write({ ...prefStore.read(), ...patch });
}

export function useEntityHighlightPrefs(): PrefHook<EntityHighlightPrefs> {
  return usePrefStore(prefStore, writeEntityHighlightPrefs);
}
