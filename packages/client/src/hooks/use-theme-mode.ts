// 主题模式跟随 hook（供块编辑器等外部组件用）：`html.dark` class 是唯一事实源——各 `useTheme` 实例互不同步，
// 故用 MutationObserver 监听 documentElement class，切换即时生效（无 Provider 依赖）。
import { useEffect, useState } from "react";

export type ThemeMode = "light" | "dark";

/** 跟随 html.dark class 的主题模式（块编辑器等外部组件深/浅态适配用）
 * document 守卫：vitest node 环境无 DOM 时回落 light（仅测试路径；真实运行恒有 document） */
export function useThemeMode(): ThemeMode {
  const [mode, setMode] = useState<ThemeMode>(() =>
    typeof document === "undefined"
      ? "light"
      : document.documentElement.classList.contains("dark")
        ? "dark"
        : "light",
  );
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setMode(document.documentElement.classList.contains("dark") ? "dark" : "light");
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return mode;
}
