import { useSyncExternalStore } from "react";

export const INLINE_SUGGESTION_PREFS_KEY = "ai-editor:inline-suggestion";

export interface InlineSuggestionPrefs {
  enabled: boolean;
  auto: boolean;
}

export const DEFAULT_INLINE_SUGGESTION_PREFS: InlineSuggestionPrefs = { enabled: false, auto: false };

export function readInlineSuggestionPrefs(): InlineSuggestionPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(INLINE_SUGGESTION_PREFS_KEY);
    if (raw === null || raw === undefined) return DEFAULT_INLINE_SUGGESTION_PREFS;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return DEFAULT_INLINE_SUGGESTION_PREFS;
    const value = parsed as Partial<Record<keyof InlineSuggestionPrefs, unknown>>;
    return {
      enabled: value.enabled === true,
      auto: value.auto === true,
    };
  } catch {
    return DEFAULT_INLINE_SUGGESTION_PREFS;
  }
}

let current: InlineSuggestionPrefs | null = null;
const listeners = new Set<() => void>();

function snapshot(): InlineSuggestionPrefs {
  current ??= readInlineSuggestionPrefs();
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function writeInlineSuggestionPrefs(patch: Partial<InlineSuggestionPrefs>): void {
  current = { ...snapshot(), ...patch };
  try {
    globalThis.localStorage?.setItem(INLINE_SUGGESTION_PREFS_KEY, JSON.stringify(current));
  } catch {
  }
  for (const listener of listeners) listener();
}

export function useInlineSuggestionPrefs(): {
  prefs: InlineSuggestionPrefs;
  setPref: <K extends keyof InlineSuggestionPrefs>(key: K, value: InlineSuggestionPrefs[K]) => void;
} {
  const prefs = useSyncExternalStore(subscribe, snapshot, snapshot);
  return {
    prefs,
    setPref: (key, value) => writeInlineSuggestionPrefs({ [key]: value } as Partial<InlineSuggestionPrefs>),
  };
}
