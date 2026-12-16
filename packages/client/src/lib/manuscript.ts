import type { OutlineTree } from "@whispering233/ai-editor-shared";
import { numberOutline, type OutlineChapterRow } from "./outline-tree";

export const AUTOSAVE_DELAY_MS = 1500;

export interface Autosave {
  schedule(content: string): void;
  flush(): Promise<void>;
  reset(): void;
}

export function createAutosave({
  delayMs,
  save,
}: {
  delayMs: number;
  save: (content: string) => Promise<void>;
}): Autosave {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: string | null = null;

  const stopTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  function flush(): Promise<void> {
    stopTimer();
    if (pending === null) return Promise.resolve();
    const content = pending;
    pending = null;
    return save(content);
  }

  return {
    schedule(content) {
      pending = content;
      stopTimer();
      timer = setTimeout(() => void flush(), delayMs);
    },
    flush,
    reset() {
      stopTimer();
      pending = null;
    },
  };
}

export function chapterNeighbors(
  tree: OutlineTree | null,
  chapterId: string,
): { prev: OutlineChapterRow | null; next: OutlineChapterRow | null } {
  const rows = numberOutline(tree).chapterRows;
  const index = rows.findIndex((row) => row.chapter.id === chapterId);
  if (index === -1) return { prev: null, next: null };
  return { prev: rows[index - 1] ?? null, next: rows[index + 1] ?? null };
}

export function formatTextLength(length: number): string | null {
  if (!Number.isFinite(length) || length <= 0) return null;
  const whole = Math.floor(length);
  if (whole < 1000) return `${whole} 字`;
  return `${(whole / 1000).toFixed(1).replace(/\.0$/, "")} 千字`;
}

export function formatSavedAt(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

const OVERLAY_SELECTOR =
  ".ant-popover, .ant-select-dropdown, .ant-dropdown, [role='dialog'], .bn-ak-popover, .bn-ak-menu";

export function hasVisibleOverlay(): boolean {
  for (const el of document.querySelectorAll<HTMLElement>(OVERLAY_SELECTOR)) {
    if (el.checkVisibility()) return true;
  }
  return false;
}

export type ManuscriptErrorAction = "conflict" | "missing" | "retry";

export function manuscriptErrorAction(code: string | null): ManuscriptErrorAction {
  if (code === "DOCUMENT_STALE") return "conflict";
  if (code === "OUTLINE_NODE_NOT_FOUND") return "missing";
  return "retry";
}

export function detachedSaveFailureMessage(input: {
  label: string | null;
  action: ManuscriptErrorAction;
}): string | null {
  if (input.action === "missing") return null;
  const name = input.label?.trim() || "本章";
  return input.action === "conflict"
    ? `${name}未保存：另一处已写入更新，这次改动可能已丢失`
    : `${name}未保存，这次改动可能已丢失`;
}
