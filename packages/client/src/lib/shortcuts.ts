import { COMMAND_PALETTE_KEY } from "./command-palette";
import { PANEL_SHORTCUT_KEY } from "./panel-shortcuts";
import { SAVE_SHORTCUT_KEY } from "./save-shortcut";

export function isApplePlatform(userAgent: string): boolean {
  return /Mac|iPhone|iPad|iPod/i.test(userAgent);
}

export function formatShortcutKey(key: string, apple: boolean, shift = false): string {
  return `${apple ? "⌘" : "Ctrl"} + ${shift ? "Shift + " : ""}${key.toUpperCase()}`;
}

export interface ShortcutEntry {
  id: string;
  key: string;
  shift?: boolean;
  desktopOnly?: boolean;
  description: string;
}

export const SHORTCUTS: readonly ShortcutEntry[] = [
  { id: "save", key: SAVE_SHORTCUT_KEY, description: "保存当前内容" },
  { id: "command-palette", key: COMMAND_PALETTE_KEY, description: "打开检索面板（章 / 正文 / 创作要素）" },
  { id: "toggle-sidebar", key: PANEL_SHORTCUT_KEY, description: "收起 / 展开左栏（桌面态）" },
  {
    id: "toggle-chat",
    key: PANEL_SHORTCUT_KEY,
    shift: true,
    description: "收起 / 展开右栏（桌面态）",
  },
  { id: "zoom-in", key: "=", desktopOnly: true, description: "放大界面" },
  { id: "zoom-out", key: "-", desktopOnly: true, description: "缩小界面" },
  { id: "zoom-reset", key: "0", desktopOnly: true, description: "界面缩放恢复 100%" },
];
