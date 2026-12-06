// 主题的初始值判定（`hooks/use-theme.ts` 与 `index.html` 的 FOUC 脚本共用同一口径）
//
// 口径：有持久化值（`"light"` / `"dark"`）只认它；**没有**持久化值时才跟随系统
// `prefers-color-scheme`（首访深色用户不再先闪一帧白）。非法值按「没有」处理。
// index.html 无法 import 本模块，脚本里是同一判定的 3 行复刻——`theme.test.ts` 有源码断言。
export const THEME_KEY = "ai-editor:theme";

export type Theme = "light" | "dark";

/** 首访主题：持久化值优先；缺省 / 非法值 → 跟随系统 */
export function resolveInitialTheme(stored: string | null, prefersDark: boolean): Theme {
  if (stored === "dark" || stored === "light") return stored;
  return prefersDark ? "dark" : "light";
}
