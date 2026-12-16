import { readLocalRaw, writeLocalRaw } from "./local-pref";

export const THEME_KEY = "ai-editor:theme";

export type Theme = "light" | "dark";

export function resolveInitialTheme(stored: string | null, prefersDark: boolean): Theme {
  if (stored === "dark" || stored === "light") return stored;
  return prefersDark ? "dark" : "light";
}

export function readStoredTheme(): string | null {
  return readLocalRaw(THEME_KEY);
}

export function writeStoredTheme(theme: Theme): void {
  writeLocalRaw(THEME_KEY, theme);
}
