import { desktopBridge } from "./desktop";

const sources = new Set<string>();

export function setUnsavedChanges(source: string, dirty: boolean): void {
  if (dirty) sources.add(source);
  else sources.delete(source);
}

export function hasUnsavedChanges(): boolean {
  return sources.size > 0;
}

export function resetUnsavedChanges(): void {
  sources.clear();
}

export function shouldGuardBeforeUnload(): boolean {
  return typeof window !== "undefined" && desktopBridge() === null;
}

export function handleBeforeUnload(e: { preventDefault: () => void; returnValue: string }): void {
  if (!hasUnsavedChanges()) return;
  e.preventDefault();
  e.returnValue = "";
}

if (shouldGuardBeforeUnload()) {
  window.addEventListener("beforeunload", handleBeforeUnload);
  const hot = (import.meta as ImportMeta & { hot?: { dispose(cb: () => void): void } }).hot;
  hot?.dispose(() => window.removeEventListener("beforeunload", handleBeforeUnload));
}
