import { useEffect, useState } from "react";
import { readStoredTheme, resolveInitialTheme, writeStoredTheme, type Theme } from "../lib/theme";

export type { Theme } from "../lib/theme";

export function useTheme() {
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    const stored = readStoredTheme();
    const prefersDark = globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
    const initial = resolveInitialTheme(stored, prefersDark);
    setTheme(initial);
    document.documentElement.classList.toggle("dark", initial === "dark");
  }, []);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    writeStoredTheme(next);
    document.documentElement.classList.toggle("dark", next === "dark");
    setTheme(next);
  }

  return { theme, toggleTheme };
}
