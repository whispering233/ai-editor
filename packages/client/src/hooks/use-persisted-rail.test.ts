// use-persisted-rail（rail 公共实现）测试：2026-12 五栏收敛
//
// 覆盖两件事：
// 1. 存储原语的退化口径（SSR / 隐私模式 / 配额失败一律静默，不抛错、不回写坏值）
// 2. **存储 key 单源**：五个 rail 的 localStorage key 在 `src`（除本文件）里各只出现一次，
//    且都在各自的 hook 与 `usePersistedRail({ storageKey })` 之间传递（防「页面里手抄 key」漂移）
//
// 为什么不做 hook 渲染测试：本仓无 jsdom（见 AGENTS.md「测试与验证」），拖拽机由浏览器走查覆盖；
// 能用纯函数锁的部分放这里。

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readRailStorage, writeRailStorage } from "./use-persisted-rail";

// 本文件在 `src/hooks/` 下，扫描根 = 上一级（`src/`），路径一律写成 `hooks/…` 形态
const SRC = fileURLToPath(new URL("..", import.meta.url));

/** 递归收集 src 下的非测试源码（与 design-discipline.test.ts 同一扫描口径） */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full));
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry)) continue;
    if (/\.test\.(ts|tsx)$/.test(entry)) continue;
    out.push(full);
  }
  return out;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("readRailStorage / writeRailStorage（退化口径）", () => {
  it("无 window（SSR / node）时读返回 null、写静默不抛", () => {
    expect(readRailStorage("ai-editor:test-rail")).toBeNull();
    expect(() => writeRailStorage("ai-editor:test-rail", { width: 1 })).not.toThrow();
  });

  it("localStorage 抛错时读回 null、写静默（隐私模式 / 配额满不影响功能）", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("quota");
        },
      },
    });
    expect(readRailStorage("ai-editor:test-rail")).toBeNull();
    expect(() => writeRailStorage("ai-editor:test-rail", { width: 1 })).not.toThrow();
  });

  it("写入的是 JSON 序列化后的值（与各 rail 的 parse 互为逆过程）", () => {
    const setItem = vi.fn();
    vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem } });
    writeRailStorage("ai-editor:test-rail", { width: 240, collapsed: false });
    expect(setItem).toHaveBeenCalledWith("ai-editor:test-rail", '{"width":240,"collapsed":false}');
  });
});

/** 取一段源码里的「同级相对依赖」（`from "./xxx"`，仓内不写扩展名；写了 `.js` 也认） */
function railDeps(text: string): string[] {
  return [...text.matchAll(/from "\.\/(use-[a-z-]+)(?:\.js)?"/g)].map((m) => m[1] as string);
}

describe("存储 key 单源（五个 rail）", () => {
  const RAIL_KEYS = [
    "ai-editor:panels",
    "ai-editor:outline-rail",
    "ai-editor:setting-rail",
    "ai-editor:deduction-rail",
    "ai-editor:writing-rail",
  ] as const;

  const files = sourceFiles(SRC).map((path) => ({
    path: relative(SRC, path).split(sep).join("/"),
    text: readFileSync(path, "utf8"),
  }));

  it.each(RAIL_KEYS)("%s 在非测试源码里只出现一次（唯一出处 = 该栏 hook 的常量）", (key) => {
    const hits = files.filter((f) => f.text.includes(`"${key}"`));
    expect(hits.map((f) => f.path)).toEqual([
      key === "ai-editor:panels" ? "hooks/use-panels.ts" : `hooks/use-${key.slice("ai-editor:".length)}.ts`,
    ]);
  });

  it("五个 rail hook 都经 usePersistedRail 的 storageKey 传 key（不各自读 localStorage）", () => {
    for (const key of RAIL_KEYS.filter((k) => k !== "ai-editor:panels")) {
      const name = `hooks/use-${key.slice("ai-editor:".length)}.ts`;
      const file = files.find((f) => f.path === name);
      expect(file, `${name} 应存在`).toBeDefined();
      expect(file?.text).toContain("storageKey:");
      // 只有 use-persisted-rail 允许直接碰 localStorage
      expect(file?.text.includes("window.localStorage")).toBe(false);
    }
    // 双栏 hook 保留自己的拖拽机，只复用存储原语（同样不得直碰 localStorage）
    const panels = files.find((f) => f.path === "hooks/use-panels.ts");
    expect(panels?.text.includes("window.localStorage")).toBe(false);
    expect(panels?.text).toContain("readRailStorage(PANELS_STORAGE_KEY)");
  });

  it("四个 rail hook 之间不互相依赖（依赖只能向下：use-persisted-rail / use-panels 的 clamp 原语）", () => {
    // 自检：解析器必须能从无扩展名的相对 import 里取出依赖名（仓内 import 一律不带 `.js`）
    expect(
      railDeps('import { a } from "./use-panels";\nimport { b } from "./use-persisted-rail";'),
    ).toEqual(["use-panels", "use-persisted-rail"]);
    expect(railDeps('import { x } from "react";\nimport { y } from "@/lib/utils";')).toEqual([]);

    for (const path of [
      "hooks/use-panels.ts",
      "hooks/use-outline-rail.ts",
      "hooks/use-setting-rail.ts",
      "hooks/use-deduction-rail.ts",
      "hooks/use-writing-rail.ts",
    ]) {
      const self = path.replace("hooks/", "").replace(/\.ts$/, "");
      const text = files.find((f) => f.path === path)?.text ?? "";
      for (const dep of railDeps(text)) {
        // 兄弟 rail 之间不许互相引用（同构逻辑若被抄成依赖，收敛就白做了）
        expect(dep, `${path} 不得依赖兄弟 rail ${dep}`).not.toBe(
          ["use-outline-rail", "use-setting-rail", "use-deduction-rail", "use-writing-rail"]
            .filter((name) => name !== self)
            .find((name) => name === dep),
        );
      }
    }
  });
});
