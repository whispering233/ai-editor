import { diffChars, diffLines } from "diff";

export const TEXT_DIFF_MAX_CHARS = 100_000;

export const TEXT_DIFF_MAX_ROWS = 3_000;

export interface DiffSegment {
  text: string;
  changed: boolean;
}

export type DiffRowType = "same" | "add" | "del";

export interface DiffRow {
  type: DiffRowType;
  text: string;
  segments: DiffSegment[];
}

export type DiffItem = { type: "row"; row: DiffRow } | { type: "gap"; count: number };

export interface DiffStats {
  added: number;
  removed: number;
  same: number;
}

function linesOf(value: string): string[] {
  const parts = value.split("\n");
  if (parts[parts.length - 1] === "") parts.pop();
  return parts;
}

function pairSegments(left: string, right: string): { left: DiffSegment[]; right: DiffSegment[] } {
  const leftSegments: DiffSegment[] = [];
  const rightSegments: DiffSegment[] = [];
  for (const change of diffChars(left, right)) {
    if (change.value === "") continue;
    if (change.removed) leftSegments.push({ text: change.value, changed: true });
    else if (change.added) rightSegments.push({ text: change.value, changed: true });
    else {
      leftSegments.push({ text: change.value, changed: false });
      rightSegments.push({ text: change.value, changed: false });
    }
  }
  return { left: leftSegments, right: rightSegments };
}

export function diffTextRows(oldText: string, newText: string): DiffRow[] {
  const changes = diffLines(oldText, newText, { ignoreNewlineAtEof: true });
  const rows: DiffRow[] = [];

  for (let index = 0; index < changes.length; index += 1) {
    const change = changes[index]!;
    const lines = linesOf(change.value);
    if (change.removed) {
      const next = changes[index + 1];
      const pairedLines = next !== undefined && next.added ? linesOf(next.value) : [];
      for (const [offset, text] of lines.entries()) {
        const counterpart = pairedLines[offset];
        rows.push({
          type: "del",
          text,
          segments: counterpart === undefined ? [] : pairSegments(text, counterpart).left,
        });
      }
      continue;
    }
    if (change.added) {
      const previous = changes[index - 1];
      const pairedLines = previous !== undefined && previous.removed ? linesOf(previous.value) : [];
      for (const [offset, text] of lines.entries()) {
        const counterpart = pairedLines[offset];
        rows.push({
          type: "add",
          text,
          segments: counterpart === undefined ? [] : pairSegments(counterpart, text).right,
        });
      }
      continue;
    }
    for (const text of lines) rows.push({ type: "same", text, segments: [] });
  }

  return rows;
}

export function diffStats(rows: readonly DiffRow[]): DiffStats {
  let added = 0;
  let removed = 0;
  let same = 0;
  for (const row of rows) {
    if (row.type === "add") added += 1;
    else if (row.type === "del") removed += 1;
    else same += 1;
  }
  return { added, removed, same };
}

export function collapseDiff(rows: readonly DiffRow[], context = 1): DiffItem[] {
  const items: DiffItem[] = [];
  let index = 0;
  while (index < rows.length) {
    const row = rows[index]!;
    if (row.type !== "same") {
      items.push({ type: "row", row });
      index += 1;
      continue;
    }
    let end = index;
    while (end < rows.length && rows[end]!.type === "same") end += 1;
    const runLength = end - index;
    if (runLength <= context * 2 + 1) {
      for (let cursor = index; cursor < end; cursor += 1) items.push({ type: "row", row: rows[cursor]! });
    } else {
      for (let cursor = index; cursor < index + context; cursor += 1) items.push({ type: "row", row: rows[cursor]! });
      items.push({ type: "gap", count: runLength - context * 2 });
      for (let cursor = end - context; cursor < end; cursor += 1) items.push({ type: "row", row: rows[cursor]! });
    }
    index = end;
  }
  return items;
}