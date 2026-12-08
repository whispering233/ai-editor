// 设定树折叠态单测（契约：DESIGN.md `setting-page`「节点折叠态（2026-12）」+ docs/design/config.md 的 key 清单）：
// 读侧坏值回退、写侧剪枝、筛选强制展开——三条都是「不得静默改掉用户折叠态」的守卫，
// 所以坏值一律整份回退全展开，剪枝只在当前树的可折叠集合内取值。
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  effectiveCollapsedIds,
  parseSettingTreeCollapsed,
  pruneSettingTreeCollapsed,
  readSettingTreeCollapsed,
  settingTreeCollapseStorageKey,
  writeSettingTreeCollapsed,
} from "./setting-tree-collapse";

describe("settingTreeCollapseStorageKey（按书隔离）", () => {
  it("key = ai-editor:setting-tree:{projectId}", () => {
    expect(settingTreeCollapseStorageKey("book-1")).toBe("ai-editor:setting-tree:book-1");
    expect(settingTreeCollapseStorageKey("book-1")).not.toBe(
      settingTreeCollapseStorageKey("book-2"),
    );
  });
});

describe("parseSettingTreeCollapsed（读侧宽容：坏值整体回退全展开）", () => {
  it("没存过 / 空串 → 空集", () => {
    expect(parseSettingTreeCollapsed(null)).toEqual([]);
    expect(parseSettingTreeCollapsed("")).toEqual([]);
  });

  it("坏 JSON → 空集（不抛错）", () => {
    expect(parseSettingTreeCollapsed("not json")).toEqual([]);
    expect(parseSettingTreeCollapsed('["a",')).toEqual([]);
  });

  it("非数组（对象 / 字符串 / 数字 / null）→ 空集", () => {
    expect(parseSettingTreeCollapsed('{"0":"a"}')).toEqual([]);
    expect(parseSettingTreeCollapsed('"a"')).toEqual([]);
    expect(parseSettingTreeCollapsed("42")).toEqual([]);
    expect(parseSettingTreeCollapsed("null")).toEqual([]);
  });

  it("数组里混入非字符串项 → 整份回退空集（不保留其余项）", () => {
    expect(parseSettingTreeCollapsed('["a",1]')).toEqual([]);
    expect(parseSettingTreeCollapsed('[null]')).toEqual([]);
    expect(parseSettingTreeCollapsed('[["a"]]')).toEqual([]);
  });

  it("空串与重复项丢掉，其余按原顺序保留", () => {
    expect(parseSettingTreeCollapsed('["a","","b","a"]')).toEqual(["a", "b"]);
  });

  it("正常数组原样读回", () => {
    expect(parseSettingTreeCollapsed('["a","b"]')).toEqual(["a", "b"]);
    expect(parseSettingTreeCollapsed("[]")).toEqual([]);
  });
});

describe("pruneSettingTreeCollapsed（写侧剪枝：只留当前树的可折叠节点）", () => {
  const expandable = ["a", "b", "c"];

  it("已删 / 已变叶子的 id 被剪掉", () => {
    expect(pruneSettingTreeCollapsed(["a", "gone", "b"], expandable)).toEqual(["a", "b"]);
  });

  it("全都不在树上 → 空集", () => {
    expect(pruneSettingTreeCollapsed(["x", "y"], expandable)).toEqual([]);
  });

  it("顺序按入参、重复项丢掉", () => {
    expect(pruneSettingTreeCollapsed(["b", "a", "b"], expandable)).toEqual(["b", "a"]);
  });

  it("树为空（未加载 / 空树）→ 一律剪成空集", () => {
    expect(pruneSettingTreeCollapsed(["a"], [])).toEqual([]);
  });
});

describe("effectiveCollapsedIds（筛选生效 = 整树强制展开）", () => {
  const collapsed = new Set(["a"]);

  it("筛选生效 → 空集（命中不能藏在折叠父下）", () => {
    expect(effectiveCollapsedIds(collapsed, true).size).toBe(0);
  });

  it("未筛选 → 用户折叠态原样生效", () => {
    expect(effectiveCollapsedIds(collapsed, false)).toBe(collapsed);
  });

  it("强制展开不动用户折叠态（退出筛选即恢复）", () => {
    effectiveCollapsedIds(collapsed, true);
    expect([...collapsed]).toEqual(["a"]);
  });
});

describe("readSettingTreeCollapsed / writeSettingTreeCollapsed（localStorage 按书隔离）", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function fakeStorage() {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    });
    return store;
  }

  it("项目 id 为 null 时不读不写（折叠态只活在内存里）", () => {
    const store = fakeStorage();
    writeSettingTreeCollapsed(null, ["a"]);
    expect(store.size).toBe(0);
    expect(readSettingTreeCollapsed(null)).toEqual([]);
  });

  it("项目 id 为 null 时读侧也不碰存储（不是靠空存储兜底）", () => {
    const getItem = vi.fn(() => '["a"]');
    vi.stubGlobal("localStorage", { getItem, setItem: () => {} });
    expect(readSettingTreeCollapsed(null)).toEqual([]);
    expect(getItem).not.toHaveBeenCalled();
  });

  it("按书写读同一个 key（只写当前书）", () => {
    const store = fakeStorage();
    writeSettingTreeCollapsed("book-1", ["a", "b"]);
    expect(readSettingTreeCollapsed("book-1")).toEqual(["a", "b"]);
    expect(readSettingTreeCollapsed("book-2")).toEqual([]);
    expect(JSON.parse(store.get(settingTreeCollapseStorageKey("book-1")) ?? "null")).toEqual([
      "a",
      "b",
    ]);
    expect(store.has(settingTreeCollapseStorageKey("book-2"))).toBe(false);
  });

  it("存储不可用（读写抛错）时降级为全展开，不打断设定树", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    });
    expect(() => writeSettingTreeCollapsed("book-1", ["a"])).not.toThrow();
    expect(readSettingTreeCollapsed("book-1")).toEqual([]);
  });
});
