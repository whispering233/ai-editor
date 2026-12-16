import { useSyncExternalStore } from "react";
import type { PrefStore } from "../lib/local-pref";

export interface PrefHook<T extends object> {
  prefs: T;
  setPref: <K extends keyof T>(key: K, value: T[K]) => void;
}

export function usePrefStore<T extends object>(
  store: PrefStore<T>,
  writePatch: (patch: Partial<T>) => void,
): PrefHook<T> {
  const prefs = useSyncExternalStore(store.subscribe, store.read, store.read);
  return {
    prefs,
    setPref: <K extends keyof T>(key: K, value: T[K]): void => {
      const patch: Partial<T> = {};
      Object.assign(patch, { [key]: value });
      writePatch(patch);
    },
  };
}
