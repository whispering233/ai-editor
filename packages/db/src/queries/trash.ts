import type { EntityType } from "@whispering233/ai-editor-shared";
import { eq, and, isNull, isNotNull, or, desc, inArray } from "drizzle-orm";
import { deltaRecords, entities, relationRecords } from "../tables.js";
import { nowIso } from "../storage/atomic.js";
import { withTransaction, type Db } from "../connection.js";
import { queryDb } from "../query-db.js";

export interface DeletedEntityInfo {
  id: string;
  type: EntityType;
  name: string;
  deletedAt: string;
}

export function listDeletedEntities(db: Db): DeletedEntityInfo[] {
  const q = queryDb(db);
  const rows = q
    .select({ id: entities.id, type: entities.type, name: entities.name, deletedAt: entities.deleted_at })
    .from(entities)
    .where(isNotNull(entities.deleted_at))
    .orderBy(desc(entities.deleted_at))
    .all();
  return rows.map((r) => ({ id: r.id, type: r.type as EntityType, name: r.name, deletedAt: r.deletedAt as string }));
}

export function restoreEntity(
  db: Db,
  type: EntityType,
  id: string,
): { restoredRelations: number; restoredDeltas: number } | null {
  return withTransaction(db, () => {
    const q = queryDb(db);
    const exists = q
      .select({ id: entities.id })
      .from(entities)
      .where(and(eq(entities.id, id), eq(entities.type, type), isNotNull(entities.deleted_at)))
      .get();
    if (exists === undefined) return null;
    const rel = q
      .update(relationRecords)
      .set({ deleted_at: null })
      .where(and(isNotNull(relationRecords.deleted_at), or(eq(relationRecords.source_id, id), eq(relationRecords.target_id, id))))
      .run();
    const delta = q
      .update(deltaRecords)
      .set({ deleted_at: null })
      .where(and(isNotNull(deltaRecords.deleted_at), eq(deltaRecords.target_id, id)))
      .run();
    q.update(entities)
      .set({ deleted_at: null, updated_at: nowIso() })
      .where(eq(entities.id, id))
      .run();
    return { restoredRelations: rel.changes, restoredDeltas: delta.changes };
  });
}

export function purgeEntity(db: Db, type: EntityType, id: string): true | null {
  return withTransaction(db, () => {
    const q = queryDb(db);
    const exists = q.select({ id: entities.id }).from(entities).where(and(eq(entities.id, id), eq(entities.type, type))).get();
    if (exists === undefined) return null;
    q.delete(relationRecords).where(or(eq(relationRecords.source_id, id), eq(relationRecords.target_id, id))).run();
    q.delete(deltaRecords).where(eq(deltaRecords.target_id, id)).run();
    q.delete(entities).where(eq(entities.id, id)).run();
    return true;
  });
}

export type EntityPurgeState = "missing" | "active" | "deleted";

export function getEntityPurgeState(db: Db, type: EntityType, id: string): EntityPurgeState {
  const row = queryDb(db)
    .select({ deletedAt: entities.deleted_at })
    .from(entities)
    .where(and(eq(entities.id, id), eq(entities.type, type)))
    .get();
  if (row === undefined) return "missing";
  return row.deletedAt === null ? "active" : "deleted";
}

export function cascadeRestore(db: Db, subtreeIds: string[]): { relations: number; deltas: number } {
  return withTransaction(db, () => {
    const q = queryDb(db);
    const rel = q
      .update(relationRecords)
      .set({ deleted_at: null })
      .where(and(isNotNull(relationRecords.deleted_at), or(inArray(relationRecords.source_id, subtreeIds), inArray(relationRecords.target_id, subtreeIds))))
      .run();
    const delta = q
      .update(deltaRecords)
      .set({ deleted_at: null })
      .where(and(isNotNull(deltaRecords.deleted_at), inArray(deltaRecords.node_id, subtreeIds)))
      .run();
    return { relations: rel.changes, deltas: delta.changes };
  });
}

export function cascadeSoftDeleteRelations(
  db: Db,
  subtreeIds: string[],
  deletedAt: string,
): { relations: number; deltas: number } {
  return withTransaction(db, () => {
    const q = queryDb(db);
    const rel = q
      .update(relationRecords)
      .set({ deleted_at: deletedAt })
      .where(
        and(
          isNull(relationRecords.deleted_at),
          or(
            inArray(relationRecords.source_id, subtreeIds),
            inArray(relationRecords.target_id, subtreeIds),
          ),
        ),
      )
      .run();
    const delta = q
      .update(deltaRecords)
      .set({ deleted_at: deletedAt })
      .where(and(isNull(deltaRecords.deleted_at), inArray(deltaRecords.node_id, subtreeIds)))
      .run();
    return { relations: rel.changes, deltas: delta.changes };
  });
}

export function cascadePurge(db: Db, subtreeIds: string[]): void {
  withTransaction(db, () => {
    const q = queryDb(db);
    q.delete(relationRecords)
      .where(or(inArray(relationRecords.source_id, subtreeIds), inArray(relationRecords.target_id, subtreeIds)))
      .run();
    q.delete(deltaRecords).where(inArray(deltaRecords.node_id, subtreeIds)).run();
  });
}