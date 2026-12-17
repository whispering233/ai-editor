import { formatSavedAt } from "../../lib/manuscript";
import type { SaveState } from "../../lib/save-status";

export type { SaveState };

export interface SaveStatusProps {
  state: SaveState;
  savedAt?: Date | null;
}

const STATUS_CLASS = "text-xs text-muted-foreground";

export function SaveStatus({ state, savedAt }: SaveStatusProps) {
  if (state === "pending") return <span className={STATUS_CLASS}>编辑中…</span>;
  if (state === "saving") return <span className={STATUS_CLASS}>保存中…</span>;
  if (state === "saved" && savedAt != null) {
    return (
      <span className={`${STATUS_CLASS} tabular-nums`}>已保存 · {formatSavedAt(savedAt)}</span>
    );
  }
  return null;
}
