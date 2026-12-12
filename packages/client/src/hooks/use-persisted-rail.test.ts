import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readRailStorage, writeRailStorage } from "./use-persisted-rail";

const SRC = fileURLToPath(new URL("..", import.meta.url));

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
      expect(file?.text.includes("window.localStorage")).toBe(false);
    }
    const panels = files.find((f) => f.path === "hooks/use-panels.ts");
    expect(panels?.text.includes("window.localStorage")).toBe(false);
    expect(panels?.text).toContain("readRailStorage(PANELS_STORAGE_KEY)");
  });

  it("四个 rail hook 之间不互相依赖（依赖只能向下：use-persisted-rail / use-panels 的 clamp 原语）", () => {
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
        expect(dep, `${path} 不得依赖兄弟 rail ${dep}`).not.toBe(
          ["use-outline-rail", "use-setting-rail", "use-deduction-rail", "use-writing-rail"]
            .filter((name) => name !== self)
            .find((name) => name === dep),
        );
      }
    }
  });
});
