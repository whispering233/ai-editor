import { createPrefStore, parseLocalObject, readLocalRaw } from "../lib/local-pref";
import { usePrefStore, type PrefHook } from "./use-pref-store";

export const INLINE_SUGGESTION_PREFS_KEY = "ai-editor:inline-suggestion";

export interface InlineSuggestionPrefs {
  enabled: boolean;
  auto: boolean;
}

export const DEFAULT_INLINE_SUGGESTION_PREFS: InlineSuggestionPrefs = { enabled: false, auto: false };

function parseInlineSuggestionPrefs(raw: string | null): InlineSuggestionPrefs {
  const value = parseLocalObject(raw);
  if (value === null) return DEFAULT_INLINE_SUGGESTION_PREFS;
  return {
    enabled: value.enabled === true,
    auto: value.auto === true,
  };
}

const prefStore = createPrefStore<InlineSuggestionPrefs>(
  INLINE_SUGGESTION_PREFS_KEY,
  parseInlineSuggestionPrefs,
);

export function readInlineSuggestionPrefs(): InlineSuggestionPrefs {
  return parseInlineSuggestionPrefs(readLocalRaw(INLINE_SUGGESTION_PREFS_KEY));
}

export function writeInlineSuggestionPrefs(patch: Partial<InlineSuggestionPrefs>): void {
  prefStore.write({ ...prefStore.read(), ...patch });
}

export function useInlineSuggestionPrefs(): PrefHook<InlineSuggestionPrefs> {
  return usePrefStore(prefStore, writeInlineSuggestionPrefs);
}
