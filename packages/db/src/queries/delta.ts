import type { DeltaChange, DeltaRecord, DeltaRow, OutlineFileTree } from "@whispering233/ai-editor-shared";
import { generateId, mapRowToDelta } from "@whispering233/ai-editor-shared";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { deltaRecords } from "../tables.js";
import { nowIso } from "../storage/atomic.js";
import { withTransaction, type Db } from "../connection.js";
import { queryDb } from "../query-db.js";
import { parseJsonArrayColumn } from "./json-columns.js";
import { findOutlineNode, readOutlineFile } from "../storage/outline.js";
import { loadEntityEndpoints } from "./entity-endpoints.js";

const ENTITY_TARGET_TYPES = ["character", "setting", "location", "hook", "event"] as const;

function rowToDeltaRow(row: Record<string, unknown>): DeltaRow {
  return {
    id: row.id as string,
    node_id: row.node_id as string,
    target_type: row.target_type as string,
    target_id: row.target_id as string,
    changes: parseChanges(row.changes),
    description: row.description as string,
    order: row.order as number,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    deleted_at: (row.deleted_at as string | null) ?? null,
  };
}

export const parseChanges = (value: unknown): DeltaChange[] =>
  parseJsonArrayColumn<DeltaChange>(value);

export interface InsertDeltaInput {
  nodeId: string;
  targetType: string;
  targetId: string;
  changes: DeltaChange[];
  description: string;
}

export function insertDelta(db: Db, input: InsertDeltaInput): DeltaRow {
  return withTransaction(db, () => {
    const q = queryDb(db);
    const now = nowIso();
    const next = (
      q
        .select({ next: sql<number>`COALESCE(MAX(${deltaRecords.order}), 0) + 1` })
        .from(deltaRecords)
        .get() as { next: number }
    ).next;
    const row: DeltaRow = {
      id: generateId("delta-"),
      node_id: input.nodeId,
      target_type: input.targetType,
      target_id: input.targetId,
      changes: input.changes,
      description: input.description,
      order: next,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };
    q.insert(deltaRecords)
      .values({
        id: row.id,
        node_id: row.node_id,
        target_type: row.target_type,
        target_id: row.target_id,
        changes: JSON.stringify(row.changes),
        description: row.description,
        order: row.order,
        created_at: row.created_at,
        updated_at: row.updated_at,
      })
      .run();
    return row;
  });
}

function filterVisibleDeltas(db: Db, rows: Array<Record<string, unknown>>, tree: OutlineFileTree): DeltaRecord[] {
  const entityIds = [
    ...new Set(
      rows
        .filter((r) => (ENTITY_TARGET_TYPES as readonly string[]).includes(r.target_type as string))
        .map((r) => r.target_id as string),
    ),
  ];
  const entityEndpoints = loadEntityEndpoints(db, entityIds);

  const records: DeltaRecord[] = [];
  for (const raw of rows) {
    const row = rowToDeltaRow(raw);
    const trigger = findOutlineNode(tree, row.node_id);
    if (trigger === undefined || trigger.deleted === true) continue;
    let targetSoftDeleted: boolean;
    let targetName: string | undefined;
    if ((ENTITY_TARGET_TYPES as readonly string[]).includes(row.target_type)) {
      const endpoint = entityEndpoints.get(row.target_id);
      targetSoftDeleted = endpoint !== undefined && endpoint.deletedAt !== null;
      targetName = endpoint?.name;
    } else {
      const node = findOutlineNode(tree, row.target_id);
      targetSoftDeleted = node !== undefined && node.deleted === true;
      if (node !== undefined) targetName = node.title;
    }
    if (targetSoftDeleted) continue;
    const record = mapRowToDelta(row);
    if (targetName !== undefined) record.targetName = targetName;
    records.push(record);
  }
  return records;
}

export function getDeltaRow(db: Db, id: string): DeltaRow | null {
  const q = queryDb(db);
  const row = q
    .select()
    .from(deltaRecords)
    .where(and(eq(deltaRecords.id, id), isNull(deltaRecords.deleted_at)))
    .get();
  if (row === undefined) return null;
  return rowToDeltaRow(row);
}

export function listDeltasByNode(db: Db, nodeId: string, outlineDir: string): DeltaRecord[] {
  const q = queryDb(db);
  const rows = q
    .select()
    .from(deltaRecords)
    .where(and(eq(deltaRecords.node_id, nodeId), isNull(deltaRecords.deleted_at)))
    .orderBy(asc(deltaRecords.order))
    .all();
  if (rows.length === 0) return [];

  const tree = readOutlineFile(outlineDir);
  const trigger = findOutlineNode(tree, nodeId);
  if (trigger === undefined || trigger.deleted === true) return [];

  return filterVisibleDeltas(db, rows, tree);
}

export function listDeltasByNodes(db: Db, nodeIds: readonly string[], outlineDir: string): DeltaRecord[] {
  if (nodeIds.length === 0) return [];
  const q = queryDb(db);
  const rows = q
    .select()
    .from(deltaRecords)
    .where(and(inArray(deltaRecords.node_id, [...nodeIds]), isNull(deltaRecords.deleted_at)))
    .orderBy(asc(deltaRecords.order))
    .all();
  if (rows.length === 0) return [];

  const tree = readOutlineFile(outlineDir);
  const visibleRows = rows.filter((r) => {
    const trigger = findOutlineNode(tree, r.node_id as string);
    return trigger !== undefined && trigger.deleted !== true;
  });
  if (visibleRows.length === 0) return [];

  return filterVisibleDeltas(db, visibleRows, tree);
}

export function listDeltasByTarget(db: Db, targetId: string, outlineDir: string): DeltaRecord[] {
  const q = queryDb(db);
  const rows = q
    .select()
    .from(deltaRecords)
    .where(and(eq(deltaRecords.target_id, targetId), isNull(deltaRecords.deleted_at)))
    .orderBy(asc(deltaRecords.order))
    .all();
  if (rows.length === 0) return [];

  const tree = readOutlineFile(outlineDir);
  return filterVisibleDeltas(db, rows, tree);
}

export type DanglingDeltaReason = "trigger_missing" | "trigger_deleted" | "target_missing" | "target_deleted";

export interface DanglingDeltaInfo {
  id: string;
  nodeId: string;
  targetType: string;
  targetId: string;
  description: string;
  reason: DanglingDeltaReason;
}

export function listDanglingDeltas(db: Db, outlineDir: string): DanglingDeltaInfo[] {
  const q = queryDb(db);
  const rows = q
    .select()
    .from(deltaRecords)
    .where(isNull(deltaRecords.deleted_at))
    .orderBy(asc(deltaRecords.order))
    .all();
  if (rows.length === 0) return [];

  const tree = readOutlineFile(outlineDir);
  const entityIds = [
    ...new Set(
      rows
        .filter((r) => (ENTITY_TARGET_TYPES as readonly string[]).includes(r.target_type as string))
        .map((r) => r.target_id as string),
    ),
  ];
  const entityEndpoints = loadEntityEndpoints(db, entityIds);

  const out: DanglingDeltaInfo[] = [];
  for (const raw of rows) {
    const row = rowToDeltaRow(raw);
    const trigger = findOutlineNode(tree, row.node_id);
    if (trigger === undefined) {
      out.push({ id: row.id, nodeId: row.node_id, targetType: row.target_type, targetId: row.target_id, description: row.description, reason: "trigger_missing" });
      continue;
    }
    if (trigger.deleted === true) {
      out.push({ id: row.id, nodeId: row.node_id, targetType: row.target_type, targetId: row.target_id, description: row.description, reason: "trigger_deleted" });
      continue;
    }
    let targetState: "ok" | "missing" | "deleted";
    if ((ENTITY_TARGET_TYPES as readonly string[]).includes(row.target_type)) {
      const endpoint = entityEndpoints.get(row.target_id);
      targetState = endpoint === undefined ? "missing" : endpoint.deletedAt !== null ? "deleted" : "ok";
    } else {
      const node = findOutlineNode(tree, row.target_id);
      targetState = node === undefined ? "missing" : node.deleted === true ? "deleted" : "ok";
    }
    if (targetState !== "ok") {
      out.push({
        id: row.id,
        nodeId: row.node_id,
        targetType: row.target_type,
        targetId: row.target_id,
        description: row.description,
        reason: targetState === "missing" ? "target_missing" : "target_deleted",
      });
    }
  }
  return out;
}
