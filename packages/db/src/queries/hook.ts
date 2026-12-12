import { and, desc, eq, isNull } from "drizzle-orm";
import type { Db } from "../connection.js";
import { queryDb } from "../query-db.js";
import { deltaRecords, relationRecords } from "../tables.js";
import { parseChanges } from "./delta.js";

export function findExistingLifecycleRelation(
  db: Db,
  nodeId: string,
  hookId: string,
  relationType: string,
): string | null {
  const row = queryDb(db)
    .select({ id: relationRecords.id })
    .from(relationRecords)
    .where(
      and(
        eq(relationRecords.source_id, nodeId),
        eq(relationRecords.target_id, hookId),
        eq(relationRecords.relation_type, relationType),
        isNull(relationRecords.deleted_at),
      ),
    )
    .get();
  return row?.id ?? null;
}

export function findExistingStatusDeltaId(db: Db, hookId: string, toStatus: string): string | null {
  const rows = queryDb(db)
    .select({ id: deltaRecords.id, changes: deltaRecords.changes })
    .from(deltaRecords)
    .where(and(eq(deltaRecords.target_id, hookId), isNull(deltaRecords.deleted_at)))
    .orderBy(desc(deltaRecords.order))
    .all();
  for (const row of rows) {
    const hit = parseChanges(row.changes).some((change) => change.field === "status" && change.to === toStatus);
    if (hit) return row.id;
  }
  return null;
}
