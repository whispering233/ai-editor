// 首访主题判定的真值表 + FOUC 脚本同口径守卫
//
// 两处必须一致（否则首帧与挂载后不一致）：
// - `lib/theme.ts` 的 `resolveInitialTheme`（`useTheme` 用）
// - `index.html` 的内联脚本（import 不了 TS，只能是同一判定的复刻）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { THEME_KEY, readStoredTheme, resolveInitialTheme, writeStoredTheme } from "./theme";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("resolveInitialTheme：持久化值优先，首访跟随系统", () => {
  it("有持久化值时只认它（系统偏好不覆盖用户选择）", () => {
    expect(resolveInitialTheme("light", true)).toBe("light");
    expect(resolveInitialTheme("dark", false)).toBe("dark");
  });

  it("无持久化值时跟随系统", () => {
    expect(resolveInitialTheme(null, true)).toBe("dark");
    expect(resolveInitialTheme(null, false)).toBe("light");
  });

  it("非法 / 空串按「没有持久化值」处理（跟随系统）", () => {
    expect(resolveInitialTheme("", true)).toBe("dark");
    expect(resolveInitialTheme("sepia", false)).toBe("light");
  });
});

describe("index.html 的 FOUC 脚本与 lib/theme 同口径", () => {
  const html = readFileSync(join(fileURLToPath(new URL("../../", import.meta.url)), "index.html"), "utf8");

  it("读同一个 key，且缺省分支查 prefers-color-scheme", () => {
    expect(html).toContain(THEME_KEY);
    expect(html).toContain("prefers-color-scheme: dark");
    // 持久化值优先：脚本里 dark 的判定必须排除 "light"
    expect(html).toContain('stored !== "light"');
  });

  it("prefersDark 在 try 之前（存储失败时仍跟随系统）", () => {
    const script = html.slice(html.indexOf("<script>"), html.indexOf("</script>"));
    const prefersDarkAt = script.indexOf("prefersDark");
    const tryAt = script.indexOf("try {");
    expect(prefersDarkAt).toBeGreaterThan(-1);
    expect(tryAt).toBeGreaterThan(-1);
    expect(prefersDarkAt).toBeLessThan(tryAt);
    expect(script).toContain("var stored = null");
  });
});

describe("readStoredTheme / writeStoredTheme：存储不可用时退化", () => {
  it("window 缺失（SSR / node）时读返回 null、写静默", () => {
    expect(readStoredTheme()).toBeNull();
    expect(() => writeStoredTheme("dark")).not.toThrow();
  });

  it("getItem / setItem 抛错时读回 null、写静默（隐私模式 / 配额满）", () => {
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
    expect(readStoredTheme()).toBeNull();
    expect(() => writeStoredTheme("dark")).not.toThrow();
  });

  it("localStorage 属性访问本身抛错时同样退化", () => {
    vi.stubGlobal(
      "window",
      Object.defineProperty({}, "localStorage", {
        get() {
          throw new Error("blocked");
        },
      }),
    );
    expect(readStoredTheme()).toBeNull();
    expect(() => writeStoredTheme("dark")).not.toThrow();
  });

  it("正常路径读写同一个 key", () => {
    const setItem = vi.fn();
    vi.stubGlobal("window", { localStorage: { getItem: () => "dark", setItem } });
    expect(readStoredTheme()).toBe("dark");
    writeStoredTheme("light");
    expect(setItem).toHaveBeenCalledWith(THEME_KEY, "light");
  });
});
