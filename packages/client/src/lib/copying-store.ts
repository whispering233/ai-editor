import {
  copyStorageKey,
  emptyCopyStore,
  parseCopyStore,
  removeCopySampleFromStore,
  serializeCopyStore,
  type CopyStoreData,
} from "./copying";
import { readLocalRaw, writeLocalRaw } from "./local-pref";

export const COPY_WRITE_THROTTLE_MS = 400;

const cache = new Map<string, CopyStoreData>();
const dirty = new Map<string, CopyStoreData>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function clearFlushTimer(): void {
  if (flushTimer === null) return;
  clearTimeout(flushTimer);
  flushTimer = null;
}

function scheduleFlush(): void {
  if (flushTimer !== null) return;
  const handle = setTimeout(() => {
    flushTimer = null;
    flushCopyStore();
  }, COPY_WRITE_THROTTLE_MS);
  (handle as { unref?: () => void }).unref?.();
  flushTimer = handle;
}

export function getCopyStore(projectId: string | null): CopyStoreData {
  if (projectId === null) return emptyCopyStore();
  const key = copyStorageKey(projectId);
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const parsed = parseCopyStore(readLocalRaw(key));
  cache.set(key, parsed);
  return parsed;
}

export function saveCopyStore(
  projectId: string | null,
  data: CopyStoreData,
  options: { immediate?: boolean } = {},
): void {
  if (projectId === null) return;
  const key = copyStorageKey(projectId);
  cache.set(key, data);
  if (options.immediate === true) {
    writeLocalRaw(key, serializeCopyStore(data));
    dirty.delete(key);
    if (dirty.size === 0) clearFlushTimer();
    return;
  }
  dirty.set(key, data);
  scheduleFlush();
}

export function flushCopyStore(projectId?: string | null): void {
  if (projectId === undefined) {
    for (const [key, data] of [...dirty]) {
      writeLocalRaw(key, serializeCopyStore(data));
      dirty.delete(key);
    }
    clearFlushTimer();
    return;
  }
  if (projectId === null) return;
  const key = copyStorageKey(projectId);
  const pending = dirty.get(key);
  if (pending !== undefined) {
    writeLocalRaw(key, serializeCopyStore(pending));
    dirty.delete(key);
  }
  if (dirty.size === 0) clearFlushTimer();
}

export function updateCopyStore(
  projectId: string | null,
  update: (current: CopyStoreData) => CopyStoreData,
  options: { immediate?: boolean } = {},
): CopyStoreData {
  const current = getCopyStore(projectId);
  const next = update(current);
  if (next !== current) saveCopyStore(projectId, next, options);
  return next;
}

export function deleteCopySampleProgress(projectId: string | null, sampleId: string): void {
  if (projectId === null) return;
  const current = getCopyStore(projectId);
  const next = removeCopySampleFromStore(current, sampleId);
  if (next !== current) saveCopyStore(projectId, next, { immediate: true });
}

export function clearCopyStoreCache(projectId?: string): void {
  if (projectId === undefined) {
    cache.clear();
    return;
  }
  cache.delete(copyStorageKey(projectId));
}
