import { useEffect, useRef } from "react";

export const SAVE_SHORTCUT_KEY = "s";

export function isSaveShortcut(e: {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  key: string;
}): boolean {
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === SAVE_SHORTCUT_KEY;
}

export type SaveHandler = () => void | boolean | Promise<void | boolean>;
const handlers: SaveHandler[] = [];

export function registerSaveHandler(handler: SaveHandler): () => void {
  handlers.push(handler);
  return () => {
    const i = handlers.lastIndexOf(handler);
    if (i >= 0) handlers.splice(i, 1);
  };
}

export function triggerSaveShortcut(): Promise<void | boolean> | null {
  const handler = handlers[handlers.length - 1];
  if (!handler) return null;
  return Promise.resolve(handler());
}

export function resolveSaveKeydown(
  e: Parameters<typeof isSaveShortcut>[0] & { repeat: boolean; preventDefault: () => void },
): boolean {
  if (!isSaveShortcut(e)) return false;
  e.preventDefault();
  return !e.repeat;
}

function handleKeyDown(e: KeyboardEvent): void {
  if (resolveSaveKeydown(e)) runSaveShortcut();
}

export function runSaveShortcut(): void {
  const save = triggerSaveShortcut();
  if (save === null) return;
  void save.then(undefined, (err: unknown) => {
    console.error("[save-shortcut] 保存动作失败", err);
  });
}

if (typeof window !== "undefined") {
  window.addEventListener("keydown", handleKeyDown);
  const hot = (import.meta as ImportMeta & { hot?: { dispose(cb: () => void): void } }).hot;
  hot?.dispose(() => window.removeEventListener("keydown", handleKeyDown));
}

export function useSaveShortcut(handler: () => void | boolean | Promise<void | boolean>, enabled = true): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!enabled) return;
    return registerSaveHandler(() => ref.current());
  }, [enabled]);
}
