export const PANEL_SHORTCUT_KEY = "b";

export type PanelShortcutPanel = "sidebar" | "chat";

const EDITABLE_TARGET_SELECTOR = "input, textarea, [contenteditable='true']";

type ShortcutTarget = { closest(selector: string): object | null };

export function isEditableShortcutTarget(target?: ShortcutTarget | null): boolean {
  return target?.closest(EDITABLE_TARGET_SELECTOR) != null;
}

export function panelShortcutFor(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  target?: ShortcutTarget | null;
}): PanelShortcutPanel | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  if (e.key.toLowerCase() !== PANEL_SHORTCUT_KEY) return null;
  if (isEditableShortcutTarget(e.target)) return null;
  return e.shiftKey ? "chat" : "sidebar";
}
