import { afterEach, describe, expect, it, vi } from "vitest";
import {
  COPY_WRITE_THROTTLE_MS,
  clearCopyStoreCache,
  deleteCopySampleProgress,
  flushCopyStore,
  getCopyStore,
  saveCopyStore,
  updateCopyStore,
} from "./copying-store";
import { emptyCopyStore, type CopyStoreData } from "./copying";

interface FakeStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  map: Map<string, string>;
  writes: { key: string; value: string }[];
}

function installStorage(options: { failRead?: boolean; failWrite?: boolean } = {}): FakeStorage {
  const map = new Map<string, string>();
  const writes: { key: string; value: string }[] = [];
  const storage: FakeStorage = {
    map,
    writes,
    getItem: (key) => {
      if (options.failRead === true) throw new Error("read denied");
      return map.get(key) ?? null;
    },
    setItem: (key, value) => {
      if (options.failWrite === true) throw new Error("quota exceeded");
      writes.push({ key, value });
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
  vi.stubGlobal("localStorage", storage);
  return storage;
}

const SAMPLE_STORE: CopyStoreData = {
  days: { "2026-10-05": 3 },
  completions: 1,
  samples: {
    "ps-1": { pos: 2, total: 4, counted: "11", completions: 1, finished: false },
    "ps-2": { pos: 0, total: 2, counted: "", completions: 0, finished: false },
  },
};

afterEach(() => {
  flushCopyStore();
  clearCopyStoreCache();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ai-editor:copy:{projectId} 读写与节流", () => {
  it("key = ai-editor:copy:{projectId}，立即写入 = config.md 形状 JSON", () => {
    const storage = installStorage();
    saveCopyStore("proj-1", SAMPLE_STORE, { immediate: true });
    expect(storage.writes).toHaveLength(1);
    expect(storage.writes[0].key).toBe("ai-editor:copy:proj-1");
    expect(JSON.parse(storage.writes[0].value)).toEqual(SAMPLE_STORE);
  });

  it("同步读取走缓存；清缓存后重新读盘", () => {
    const storage = installStorage();
    storage.map.set("ai-editor:copy:proj-2", JSON.stringify(SAMPLE_STORE));
    const first = getCopyStore("proj-2");
    expect(first).toEqual(SAMPLE_STORE);
    storage.map.set(
      "ai-editor:copy:proj-2",
      JSON.stringify({ ...SAMPLE_STORE, completions: 9 }),
    );
    expect(getCopyStore("proj-2")).toBe(first);
    clearCopyStoreCache("proj-2");
    expect(getCopyStore("proj-2").completions).toBe(9);
  });

  it("连续输入合帧防抖写：窗口内只落盘最后一次", () => {
    vi.useFakeTimers();
    const storage = installStorage();
    const base = { ...emptyCopyStore(), completions: 1 };
    const next = { ...base, completions: 2 };
    saveCopyStore("proj-3", base);
    saveCopyStore("proj-3", next);
    expect(storage.writes).toHaveLength(0);
    vi.advanceTimersByTime(COPY_WRITE_THROTTLE_MS - 1);
    expect(storage.writes).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(storage.writes).toHaveLength(1);
    expect(JSON.parse(storage.writes[0].value).completions).toBe(2);
  });

  it("关键点立即落盘并取消该 key 的待写；flushCopyStore 可手动落盘", () => {
    vi.useFakeTimers();
    const storage = installStorage();
    saveCopyStore("proj-4", { ...emptyCopyStore(), completions: 1 });
    saveCopyStore("proj-4", { ...emptyCopyStore(), completions: 2 }, { immediate: true });
    expect(storage.writes).toHaveLength(1);
    vi.advanceTimersByTime(COPY_WRITE_THROTTLE_MS * 2);
    expect(storage.writes).toHaveLength(1);

    saveCopyStore("proj-4", { ...emptyCopyStore(), completions: 3 });
    flushCopyStore("proj-4");
    expect(storage.writes).toHaveLength(2);
    expect(JSON.parse(storage.writes[1].value).completions).toBe(3);
  });

  it("updateCopyStore 只在返回新对象时写盘", () => {
    const storage = installStorage();
    const unchanged = updateCopyStore("proj-5", (current) => current);
    expect(unchanged).toEqual(emptyCopyStore());
    expect(storage.writes).toHaveLength(0);
    updateCopyStore("proj-5", (current) => ({ ...current, completions: 1 }), { immediate: true });
    expect(storage.writes).toHaveLength(1);
  });

  it("存储配额满 / 读取抛错不外抛（当前会话可继续）", () => {
    const failingWrite = installStorage({ failWrite: true });
    expect(() => saveCopyStore("proj-6", SAMPLE_STORE, { immediate: true })).not.toThrow();
    expect(() => saveCopyStore("proj-6", SAMPLE_STORE)).not.toThrow();
    expect(() => flushCopyStore()).not.toThrow();
    expect(failingWrite.writes).toHaveLength(0);

    installStorage({ failRead: true });
    expect(getCopyStore("proj-7")).toEqual(emptyCopyStore());
  });

  it("删除样本只清该样本条目，不回收 days 与全局 completions（立即落盘）", () => {
    const storage = installStorage();
    saveCopyStore("proj-8", SAMPLE_STORE, { immediate: true });
    deleteCopySampleProgress("proj-8", "ps-1");
    const latest = storage.map.get("ai-editor:copy:proj-8");
    expect(latest).toBeDefined();
    const parsed = JSON.parse(latest ?? "{}") as CopyStoreData;
    expect(Object.keys(parsed.samples)).toEqual(["ps-2"]);
    expect(parsed.days).toEqual(SAMPLE_STORE.days);
    expect(parsed.completions).toBe(1);
    expect(getCopyStore("proj-8").samples["ps-1"]).toBeUndefined();
  });

  it("无 projectId 时读为空记录且所有写入 no-op", () => {
    const storage = installStorage();
    expect(getCopyStore(null)).toEqual(emptyCopyStore());
    saveCopyStore(null, SAMPLE_STORE, { immediate: true });
    saveCopyStore(null, SAMPLE_STORE);
    deleteCopySampleProgress(null, "ps-1");
    expect(storage.writes).toHaveLength(0);
  });
});
