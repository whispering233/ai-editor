import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { HOOK_RELATION_TYPES } from "@whispering233/ai-editor-shared";
import type { Db } from "../connection.js";
import { queryDb } from "../query-db.js";
import { deltaRecords, relationRecords } from "../tables.js";

export interface OutlineNodeCounts {
  hookCount: number;
  charCount: number;
  deltaCount: number;
}

const ZERO_COUNTS: OutlineNodeCounts = { hookCount: 0, charCount: 0, deltaCount: 0 };

export function getOutlineNodeCounts(db: Db, nodeIds: readonly string[]): Map<string, OutlineNodeCounts> {
  const out = new Map<string, OutlineNodeCounts>();
  if (nodeIds.length === 0) return out;
  const ids = [...nodeIds];
  const q = queryDb(db);
  const bucket = (id: string): OutlineNodeCounts => {
    const existing = out.get(id);
    if (existing !== undefined) return existing;
    const fresh: OutlineNodeCounts = { ...ZERO_COUNTS };
    out.set(id, fresh);
    return fresh;
  };

  const hookRows = q
    .select({ id: relationRecords.source_id, c: count() })
    .from(relationRecords)
    .where(
      and(
        eq(relationRecords.source_type, "outline_node"),
        inArray(relationRecords.source_id, ids),
        inArray(relationRecords.relation_type, [...HOOK_RELATION_TYPES]),
        isNull(relationRecords.deleted_at),
      ),
    )
    .groupBy(relationRecords.source_id)
    .all();
  for (const row of hookRows) bucket(row.id).hookCount = row.c;

  const charRows = q
    .select({ id: relationRecords.target_id, c: count() })
    .from(relationRecords)
    .where(
      and(
        eq(relationRecords.target_type, "outline_node"),
        inArray(relationRecords.target_id, ids),
        eq(relationRecords.relation_type, "appears_in"),
        isNull(relationRecords.deleted_at),
      ),
    )
    .groupBy(relationRecords.target_id)
    .all();
  for (const row of charRows) bucket(row.id).charCount = row.c;

  const deltaRows = q
    .select({ id: deltaRecords.node_id, c: count() })
    .from(deltaRecords)
    .where(and(inArray(deltaRecords.node_id, ids), isNull(deltaRecords.deleted_at)))
    .groupBy(deltaRecords.node_id)
    .all();
  for (const row of deltaRows) bucket(row.id).deltaCount = row.c;

  return out;
}

export function countsOf(counts: ReadonlyMap<string, OutlineNodeCounts>, nodeId: string): OutlineNodeCounts {
  return counts.get(nodeId) ?? ZERO_COUNTS;
}
