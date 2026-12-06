// 主题切换 hook（双主题浅/深 + 手动切换，localStorage 持久化，无自动时间段切换）
// 实现：document.documentElement.classList.toggle("dark", ...)（无 ThemeProvider 需求，轻量 hook）
// 初始值判定单源 = `lib/theme.ts` 的 `resolveInitialTheme`：持久化值优先；**无持久化值时跟随系统**
// （首访深色用户不闪白）。`index.html` 的 FOUC 脚本是同一判定的复刻（见 theme.test.ts 的断言）。
import { useEffect, useState } from "react";
import { THEME_KEY, resolveInitialTheme, type Theme } from "../lib/theme";

export type { Theme } from "../lib/theme";

/**
 * 主题 hook：挂载时读 localStorage / 系统偏好应用主题；toggleTheme 写 localStorage + 切 .dark class。
 * 返回 { theme, toggleTheme }——theme 为当前主题（初始 light，挂载后为持久化值或系统偏好）。
 */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>("light");

  // 挂载时恢复持久化主题（SSR 不适用，纯 CSR 直接读 localStorage；无持久化值才看系统偏好）
  useEffect(() => {
    const stored = localStorage.getItem(THEME_KEY);
    const prefersDark = globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
    const initial = resolveInitialTheme(stored, prefersDark);
    setTheme(initial);
    document.documentElement.classList.toggle("dark", initial === "dark");
  }, []);

  /** 切换主题：写 localStorage + 切 html.dark class（状态驱动 DOM；副作用在 updater 外，保证 updater 纯函数） */
  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    localStorage.setItem(THEME_KEY, next);
    document.documentElement.classList.toggle("dark", next === "dark");
    setTheme(next);
  }

  return { theme, toggleTheme };
}
