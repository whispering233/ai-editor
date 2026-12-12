import type {
  AppliedDelta,
  AppliedDeltaSkippedChange,
  ComputeStateResult,
  DeltaChange,
  DeltaConflict,
  DeltaRecord,
  OutlineFileTree,
} from "@whispering233/ai-editor-shared";
import type { Db } from "../connection.js";
import { listDeltasByNodes } from "./delta.js";
import { getEntity } from "./entity.js";
import { readFieldPath, writeFieldPath } from "./field-path.js";
import { deriveChapterOrder, type ChapterOrderInfo } from "./outline-ops.js";
import { findOutlineNode, getOutlinePathIds, readOutlineFile } from "../storage/outline.js";

function applyChange(
  state: Record<string, unknown>,
  change: DeltaChange,
  index: number,
  deltaId: string,
  skipped: AppliedDeltaSkippedChange[],
  conflicts: DeltaConflict[],
): void {
  if (change === null || typeof change !== "object") return;
  const { field, op } = change;
  switch (op) {
    case "set":
      if (!writeFieldPath(state, field, change.to)) {
        skipped.push({ index, field, expected: change.from, actual: undefined });
        conflicts.push({ deltaId, field, expected: change.from, actual: undefined });
      }
      break;
    case "update": {
      const { found, value } = readFieldPath(state, field);
      if (found && value === change.from && writeFieldPath(state, field, change.to)) break;
      const actual = found ? value : undefined;
      skipped.push({ index, field, expected: change.from, actual });
      conflicts.push({ deltaId, field, expected: change.from, actual });
      break;
    }
    case "add":
      if (Array.isArray(state[field])) {
        (state[field] as unknown[]).push(change.value);
      }
      break;
    case "remove":
      if (Array.isArray(state[field])) {
        const arr = state[field] as unknown[];
        const idx = arr.findIndex((v) => v === change.value);
        if (idx !== -1) arr.splice(idx, 1);
      }
      break;
  }
}

function resolveProgressChapterNumber(
  tree: OutlineFileTree,
  path: readonly string[],
  order: readonly ChapterOrderInfo[],
  atNodeId: string,
): number {
  const node = findOutlineNode(tree, atNodeId);
  if (node === undefined) return 0;
  const numberOf = (chapterId: string): number =>
    order.find((c) => c.chapterId === chapterId)?.chapterNumber ?? 0;
  switch (node.type) {
    case "chapter":
      return numberOf(node.id);
    case "scene":
      for (let i = path.length - 2; i >= 0; i--) {
        const ancestor = path[i];
        if (findOutlineNode(tree, ancestor)?.type === "chapter") return numberOf(ancestor);
      }
      return 0;
    case "volume": {
      const chapters = (node.children ?? []).filter((c) => c.type === "chapter" && c.deleted !== true);
      const last = chapters[chapters.length - 1];
      return last === undefined ? 0 : numberOf(last.id);
    }
    default:
      return 0;
  }
}

function groupDeltasByNode(deltas: readonly DeltaRecord[]): Map<string, DeltaRecord[]> {
  const byNode = new Map<string, DeltaRecord[]>();
  for (const delta of deltas) {
    const list = byNode.get(delta.nodeId);
    if (list === undefined) byNode.set(delta.nodeId, [delta]);
    else list.push(delta);
  }
  return byNode;
}

export function computeState(
  db: Db,
  outlineDir: string,
  input: { targetType: string; targetId: string; atNodeId: string },
): ComputeStateResult | null {
  const entity = getEntity(db, input.targetId);
  if (entity === null) return null;

  const tree = readOutlineFile(outlineDir);
  const path = getOutlinePathIds(tree, input.atNodeId);

  const state: Record<string, unknown> = structuredClone(entity.data);

  const appliedDeltas: AppliedDelta[] = [];
  const conflicts: DeltaConflict[] = [];

  const chapterOrder = deriveChapterOrder(outlineDir);
  const progressChapter = resolveProgressChapterNumber(tree, path, chapterOrder, input.atNodeId);
  const prefixChapters = chapterOrder.filter((c) => c.chapterNumber <= progressChapter);
  const deltasByNode = groupDeltasByNode(
    listDeltasByNodes(db, prefixChapters.map((c) => c.chapterId), outlineDir),
  );
  for (const chapter of prefixChapters) {
    for (const delta of deltasByNode.get(chapter.chapterId) ?? []) {
      if (delta.targetId !== input.targetId) continue;
      const skipped: AppliedDeltaSkippedChange[] = [];
      const changes = delta.changes;
      for (let i = 0; i < changes.length; i++) {
        applyChange(state, changes[i], i, delta.id, skipped, conflicts);
      }
      const applied: AppliedDelta = {
        nodeId: delta.nodeId,
        description: delta.description,
        changes,
      };
      if (skipped.length > 0) applied.skipped = skipped;
      appliedDeltas.push(applied);
    }
  }

  return {
    targetType: input.targetType,
    targetId: input.targetId,
    atNodeId: input.atNodeId,
    state,
    appliedDeltas,
    conflicts,
  };
}
