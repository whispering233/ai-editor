import { isRecord } from "@whispering233/ai-editor-shared";

export interface RawStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function localStore(): RawStorage | null {
  try {
    return typeof window === "undefined"
      ? ((globalThis as { localStorage?: RawStorage }).localStorage ?? null)
      : window.localStorage;
  } catch {
    return null;
  }
}

export function browserStorage(): RawStorage | null {
  return localStore();
}

export function storageRead(storage: RawStorage | null, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function storageWrite(storage: RawStorage | null, key: string, value: string): void {
  try {
    storage?.setItem(key, value);
  } catch {
    return;
  }
}

export function storageRemove(storage: RawStorage | null, key: string): void {
  try {
    storage?.removeItem(key);
  } catch {
    return;
  }
}

export function readLocalRaw(key: string): string | null {
  return storageRead(localStore(), key);
}

export function writeLocalRaw(key: string, value: string): void {
  storageWrite(localStore(), key, value);
}

export function writeLocalJson(key: string, value: unknown): void {
  try {
    localStore()?.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

export function parseLocalObject(raw: string | null): Record<string, unknown> | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export interface PrefStore<T> {
  read: () => T;
  write: (next: T) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createPrefStore<T>(key: string, parse: (raw: string | null) => T): PrefStore<T> {
  let cached: { value: T } | null = null;
  const listeners = new Set<() => void>();
  return {
    read: () => (cached ??= { value: parse(readLocalRaw(key)) }).value,
    write: (next) => {
      cached = { value: next };
      writeLocalJson(key, next);
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
